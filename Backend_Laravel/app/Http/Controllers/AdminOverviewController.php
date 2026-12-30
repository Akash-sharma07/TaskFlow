<?php

namespace App\Http\Controllers;

use App\Models\ActivityLog;
use App\Models\AdminAuditLog;
use App\Models\ContactMessage;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class AdminOverviewController extends Controller
{
    public const TRACKED_EVENT_TYPES = [
        'app_visit',
        'task_created',
        'task_updated',
        'task_completed',
        'task_deleted',
        'focus_started',
        'focus_completed',
        'focus_interrupted',
    ];

    // GET: Aggregated Admin Overview dashboard payload
    public function index(Request $request)
    {
        $validated = $request->validate([
            'range' => ['nullable', Rule::in(['7d', '30d', 'all'])],
            'chart_range' => ['nullable', Rule::in(['7d', '30d'])],
        ]);

        $range = $validated['range'] ?? '7d';
        $chartRange = $validated['chart_range'] ?? ($range === '7d' ? '7d' : '30d');

        $timezone = config('app.timezone', 'Asia/Kolkata');
        $now = Carbon::now($timezone);
        $today = $now->copy()->startOfDay();
        $rangeEnd = $now->copy()->endOfDay();

        $rangeStart = match ($range) {
            '7d' => $today->copy()->subDays(6)->startOfDay(),
            '30d' => $today->copy()->subDays(29)->startOfDay(),
            default => null,
        };

        // 1. Lifetime & current-state user counts (single aggregate query)
        $userCounts = User::query()
            ->selectRaw("SUM(CASE WHEN role = ? THEN 1 ELSE 0 END) as total_users", [User::ROLE_USER])
            ->selectRaw("SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) as suspended_users", [User::STATUS_SUSPENDED])
            ->selectRaw("SUM(CASE WHEN role IN (?, ?) THEN 1 ELSE 0 END) as total_admins", [
                User::ROLE_ADMIN,
                User::ROLE_SUPER_ADMIN,
            ])
            ->first();

        // 2. Active normal users within the selected range (administrators excluded)
        $activeUsersCount = (int) ActivityLog::query()
            ->join('users', 'users.id', '=', 'activity_logs.user_id')
            ->where('users.role', User::ROLE_USER)
            ->when($rangeStart, fn ($query) => $query->where('activity_logs.created_at', '>=', $rangeStart))
            ->where('activity_logs.created_at', '<=', $rangeEnd)
            ->selectRaw('COUNT(DISTINCT activity_logs.user_id) as aggregate')
            ->value('aggregate');

        // 3. Feedback statistics within the selected range (single aggregate query)
        $feedbackCounts = ContactMessage::query()
            ->when($rangeStart, fn ($query) => $query->where('created_at', '>=', $rangeStart))
            ->where('created_at', '<=', $rangeEnd)
            ->selectRaw('COUNT(*) as total')
            ->selectRaw("SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) as new_count", [ContactMessage::STATUS_NEW])
            ->selectRaw("SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) as in_progress_count", [ContactMessage::STATUS_IN_PROGRESS])
            ->selectRaw("SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) as resolved_count", [ContactMessage::STATUS_RESOLVED])
            ->first();

        // 4. Daily activity chart aggregated in DB for 7 or 30 calendar days
        $chartDays = $chartRange === '30d' ? 30 : 7;
        $chartStart = $today->copy()->subDays($chartDays - 1)->startOfDay();

        $groupedRows = ActivityLog::query()
            ->whereBetween('created_at', [$chartStart, $rangeEnd])
            ->whereIn('activity_type', self::TRACKED_EVENT_TYPES)
            ->selectRaw('DATE(created_at) as activity_date, activity_type, COUNT(*) as total')
            ->groupByRaw('DATE(created_at), activity_type')
            ->orderBy('activity_date')
            ->get();

        $byDate = [];
        foreach ($groupedRows as $row) {
            $dateKey = Carbon::parse($row->activity_date, $timezone)->toDateString();
            $type = (string) $row->activity_type;
            $byDate[$dateKey][$type] = (int) $row->total;
        }

        $series = [];
        $totalsByType = array_fill_keys(self::TRACKED_EVENT_TYPES, 0);
        $categoryTotals = ['tasks' => 0, 'focus' => 0, 'visits' => 0];
        $chartTotalEvents = 0;

        for ($offset = $chartDays - 1; $offset >= 0; $offset--) {
            $day = $today->copy()->subDays($offset);
            $dateString = $day->toDateString();
            $dayCounts = $byDate[$dateString] ?? [];

            $breakdown = [];
            $dayTotal = 0;
            foreach (self::TRACKED_EVENT_TYPES as $eventType) {
                $count = (int) ($dayCounts[$eventType] ?? 0);
                $breakdown[$eventType] = $count;
                $dayTotal += $count;
                $totalsByType[$eventType] += $count;
            }

            $tasksCount =
                $breakdown['task_created'] +
                $breakdown['task_updated'] +
                $breakdown['task_completed'] +
                $breakdown['task_deleted'];
            $focusCount =
                $breakdown['focus_started'] +
                $breakdown['focus_completed'] +
                $breakdown['focus_interrupted'];
            $visitsCount = $breakdown['app_visit'];

            $categoryTotals['tasks'] += $tasksCount;
            $categoryTotals['focus'] += $focusCount;
            $categoryTotals['visits'] += $visitsCount;
            $chartTotalEvents += $dayTotal;

            $series[] = [
                'date' => $dateString,
                'label' => $day->format('j M'),
                'short_label' => $chartDays <= 7 ? $day->format('D') : $day->format('j/n'),
                'total' => $dayTotal,
                'tasks' => $tasksCount,
                'focus' => $focusCount,
                'visits' => $visitsCount,
                'breakdown' => $breakdown,
            ];
        }

        // 5. Recent 5 user registrations
        $recentRegistrations = User::query()
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit(5)
            ->get([
                'id',
                'name',
                'email',
                'role',
                'status',
                'profile_image',
                'created_at',
            ])
            ->map(fn (User $user) => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'role' => $user->role ?: User::ROLE_USER,
                'status' => $user->status ?: User::STATUS_ACTIVE,
                'is_protected' => $user->isSuperAdmin(),
                'profile_image_url' => $user->profile_image
                    ? asset('storage/' . $user->profile_image)
                    : null,
                'created_at' => $user->created_at?->toIso8601String(),
            ])
            ->values();

        // 6. Recent 5 Contact & Feedback submissions (private admin notes excluded)
        $recentFeedback = ContactMessage::query()
            ->with('user:id,name')
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit(5)
            ->get(['id', 'user_id', 'category', 'subject', 'status', 'created_at'])
            ->map(fn (ContactMessage $item) => [
                'id' => $item->id,
                'category' => $item->category,
                'subject' => $item->subject,
                'status' => $item->status,
                'submitter_name' => $item->user?->name ?: 'Deleted User',
                'created_at' => $item->created_at?->toIso8601String(),
            ])
            ->values();

        // 7. Recent 10 meaningful recorded user activities (no private task contents)
        $recentActivities = ActivityLog::query()
            ->with('user:id,name,role')
            ->whereIn('activity_type', self::TRACKED_EVENT_TYPES)
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit(10)
            ->get(['id', 'user_id', 'activity_type', 'created_at'])
            ->map(fn (ActivityLog $entry) => $this->serializeActivity($entry))
            ->values();

        // 8. Recent administrator audit events (only safe non-sensitive summaries)
        $recentAdminActions = AdminAuditLog::query()
            ->with(['actor:id,name', 'target:id,name'])
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit(6)
            ->get()
            ->map(fn (AdminAuditLog $log) => $this->serializeAdminAudit($log))
            ->values();

        return response()->json([
            'range' => $range,
            'timezone' => $timezone,
            'stats' => [
                'total_users' => (int) ($userCounts->total_users ?? 0),
                'active_users' => $activeUsersCount,
                'new_feedback' => (int) ($feedbackCounts->new_count ?? 0),
                'suspended_users' => (int) ($userCounts->suspended_users ?? 0),
                'total_admins' => (int) ($userCounts->total_admins ?? 0),
                'feedback_breakdown' => [
                    'total' => (int) ($feedbackCounts->total ?? 0),
                    'new' => (int) ($feedbackCounts->new_count ?? 0),
                    'in_progress' => (int) ($feedbackCounts->in_progress_count ?? 0),
                    'resolved' => (int) ($feedbackCounts->resolved_count ?? 0),
                ],
            ],
            'activity_chart' => [
                'range' => $chartRange,
                'days_count' => $chartDays,
                'total_events' => $chartTotalEvents,
                'category_totals' => $categoryTotals,
                'event_totals' => $totalsByType,
                'tracked_event_types' => self::TRACKED_EVENT_TYPES,
                'series' => $series,
            ],
            'recent_registrations' => $recentRegistrations,
            'recent_feedback' => $recentFeedback,
            'recent_activities' => $recentActivities,
            'recent_admin_actions' => $recentAdminActions,
        ]);
    }

    private function serializeActivity(ActivityLog $entry): array
    {
        $type = (string) $entry->activity_type;

        $meta = match ($type) {
            'app_visit' => [
                'category' => 'visits',
                'label' => 'App Visit',
                'description' => 'Opened the TaskFlow workspace',
            ],
            'task_created' => [
                'category' => 'tasks',
                'label' => 'Task Created',
                'description' => 'Created a new task',
            ],
            'task_updated' => [
                'category' => 'tasks',
                'label' => 'Task Updated',
                'description' => 'Updated task details',
            ],
            'task_completed' => [
                'category' => 'tasks',
                'label' => 'Task Completed',
                'description' => 'Completed a task',
            ],
            'task_deleted' => [
                'category' => 'tasks',
                'label' => 'Task Deleted',
                'description' => 'Moved a task to Trash',
            ],
            'focus_started' => [
                'category' => 'focus',
                'label' => 'Focus Started',
                'description' => 'Started a focus session',
            ],
            'focus_completed' => [
                'category' => 'focus',
                'label' => 'Focus Completed',
                'description' => 'Completed a focus session',
            ],
            'focus_interrupted' => [
                'category' => 'focus',
                'label' => 'Focus Interrupted',
                'description' => 'Ended a focus session early',
            ],
            default => [
                'category' => 'other',
                'label' => ucwords(str_replace('_', ' ', $type)),
                'description' => 'Recorded workspace activity',
            ],
        };

        return [
            'id' => $entry->id,
            'user_id' => $entry->user_id,
            'user_name' => $entry->user?->name ?: 'Unknown User',
            'user_role' => $entry->user?->role ?: User::ROLE_USER,
            'activity_type' => $type,
            'category' => $meta['category'],
            'label' => $meta['label'],
            'description' => $meta['description'],
            'created_at' => $entry->created_at?->toIso8601String(),
        ];
    }

    private function serializeAdminAudit(AdminAuditLog $log): array
    {
        $actionLabel = match ($log->action) {
            AdminAuditLog::ACTION_ADMIN_GRANTED => 'Admin Promoted',
            AdminAuditLog::ACTION_ADMIN_REVOKED => 'Admin Access Revoked',
            AdminAuditLog::ACTION_USER_SUSPENDED => 'User Suspended',
            AdminAuditLog::ACTION_USER_RESTORED => 'User Restored',
            AdminAuditLog::ACTION_USER_PERMANENTLY_DELETED => 'User Permanently Deleted',
            AdminAuditLog::ACTION_SESSION_REVOKED => 'Session Revoked',
            AdminAuditLog::ACTION_HEALTH_DIAGNOSTICS_VIEWED => 'System Health Diagnostics Viewed',
            default => ucwords(str_replace('_', ' ', (string) $log->action)),
        };

        if ($log->action === AdminAuditLog::ACTION_USER_PERMANENTLY_DELETED) {
            $targetLabel = (string) ($log->metadata['account_label'] ?? 'Deleted Account');
        } elseif ($log->action === AdminAuditLog::ACTION_HEALTH_DIAGNOSTICS_VIEWED) {
            $targetLabel = 'System Health Diagnostics';
        } else {
            $targetLabel = $log->target?->name
                ?? ($log->metadata['target_name'] ?? 'User Account');
        }

        return [
            'id' => $log->id,
            'action' => $log->action,
            'action_label' => $actionLabel,
            'actor_name' => $log->actor?->name ?: 'System Admin',
            'target_user_id' => $log->target_user_id,
            'target_label' => $targetLabel,
            'created_at' => $log->created_at?->toIso8601String(),
        ];
    }
}
