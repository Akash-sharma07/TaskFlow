<?php

namespace App\Http\Controllers;

use App\Models\ActivityLog;
use App\Models\AdminAuditLog;
use App\Models\ContactMessage;
use App\Models\FocusSession;
use App\Models\RecurringTask;
use App\Models\Todo;
use App\Models\User;
use App\Services\AdminUserDeletionService;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class AdminUserController extends Controller
{
    public function __construct(
        private readonly AdminUserDeletionService $deletionService
    ) {}

    // GET: Registered user statistics directly from database
    public function statistics()
    {
        $summary = User::query()
            ->selectRaw("COUNT(*) as total")
            ->selectRaw("SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) as active", [User::STATUS_ACTIVE])
            ->selectRaw("SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) as suspended", [User::STATUS_SUSPENDED])
            ->selectRaw("SUM(CASE WHEN role IN (?, ?) THEN 1 ELSE 0 END) as admins", [
                User::ROLE_ADMIN,
                User::ROLE_SUPER_ADMIN,
            ])
            ->first();

        return response()->json([
            'total' => (int) ($summary->total ?? 0),
            'active' => (int) ($summary->active ?? 0),
            'suspended' => (int) ($summary->suspended ?? 0),
            'admins' => (int) ($summary->admins ?? 0),
        ]);
    }

    // GET: Paginated registered users directory with server-side search and filters
    public function index(Request $request)
    {
        $validated = $request->validate([
            'search' => 'nullable|string|max:120',
            'role' => [
                'nullable',
                Rule::in(array_merge(['all'], User::ROLES)),
            ],
            'status' => [
                'nullable',
                Rule::in(array_merge(['all'], User::STATUSES)),
            ],
            'per_page' => 'nullable|integer|min:1|max:50',
            'page' => 'nullable|integer|min:1',
        ]);

        $query = User::query();

        $search = trim((string) ($validated['search'] ?? ''));
        if ($search !== '') {
            $escaped = addcslashes(mb_strtolower($search), '\\%_');
            $pattern = '%' . $escaped . '%';

            $query->where(function ($subQuery) use ($pattern) {
                $subQuery
                    ->whereRaw("LOWER(name) LIKE ? ESCAPE '\\'", [$pattern])
                    ->orWhereRaw("LOWER(email) LIKE ? ESCAPE '\\'", [$pattern]);
            });
        }

        $role = $validated['role'] ?? 'all';
        if ($role !== 'all') {
            $query->where('role', $role);
        }

        $status = $validated['status'] ?? 'all';
        if ($status !== 'all') {
            $query->where('status', $status);
        }

        $perPage = (int) ($validated['per_page'] ?? 20);
        $paginator = $query
            ->orderByRaw("CASE WHEN role = ? THEN 0 WHEN role = ? THEN 1 ELSE 2 END", [
                User::ROLE_SUPER_ADMIN,
                User::ROLE_ADMIN,
            ])
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->paginate($perPage, [
                'id',
                'name',
                'email',
                'role',
                'status',
                'role_assigned_at',
                'suspended_at',
                'profile_image',
                'created_at',
            ]);

        $items = collect($paginator->items())->map(function (User $user) {
            return [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'role' => $user->role ?: User::ROLE_USER,
                'status' => $user->status ?: User::STATUS_ACTIVE,
                'is_protected' => $user->isSuperAdmin(),
                'role_assigned_at' => $user->role_assigned_at?->toIso8601String(),
                'suspended_at' => $user->suspended_at?->toIso8601String(),
                'profile_image_url' => $user->profile_image
                    ? asset('storage/' . $user->profile_image)
                    : null,
                'created_at' => $user->created_at?->toIso8601String(),
            ];
        })->values();

        return response()->json([
            'data' => $items,
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'last_page' => $paginator->lastPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
            ],
        ]);
    }

    // GET: Individual user details and non-sensitive aggregate usage statistics
    public function show(Request $request, User $user)
    {
        $actor = $request->user();
        $user->load('suspendedBy:id,name,email');

        $todoCounts = Todo::query()
            ->where('user_id', $user->id)
            ->selectRaw('COUNT(*) as total')
            ->selectRaw('SUM(CASE WHEN is_completed = true THEN 1 ELSE 0 END) as completed')
            ->selectRaw('SUM(CASE WHEN is_completed = false THEN 1 ELSE 0 END) as pending')
            ->first();

        $trashedTasks = Todo::onlyTrashed()
            ->where('user_id', $user->id)
            ->count();

        $focusSummary = FocusSession::query()
            ->where('user_id', $user->id)
            ->where('session_type', FocusSession::TYPE_FOCUS)
            ->whereIn('status', [
                FocusSession::STATUS_COMPLETED,
                FocusSession::STATUS_INTERRUPTED,
            ])
            ->selectRaw('COUNT(*) as total_sessions')
            ->selectRaw('COALESCE(SUM(actual_focused_seconds), 0) as total_seconds')
            ->first();

        $recurringCount = RecurringTask::query()
            ->where('user_id', $user->id)
            ->count();

        $contactCount = ContactMessage::query()
            ->where('user_id', $user->id)
            ->count();

        $activityCount = ActivityLog::query()
            ->where('user_id', $user->id)
            ->count();

        $auditLogs = AdminAuditLog::query()
            ->where('target_user_id', $user->id)
            ->with('actor:id,name,email')
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit(15)
            ->get();

        if (!$actor->isSuperAdmin()) {
            $auditLogs->transform(function (AdminAuditLog $log) {
                $metadata = is_array($log->metadata) ? $log->metadata : null;
                if ($metadata !== null) {
                    unset($metadata['target_ip'], $metadata['session_public_id']);
                    $log->setAttribute('metadata', $metadata);
                }

                return $log;
            });
        }

        $canManageTarget = !$user->isSuperAdmin()
            && $actor->id !== $user->id
            && ($actor->isSuperAdmin() || $user->role === User::ROLE_USER);

        return response()->json([
            'user' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'role' => $user->role ?: User::ROLE_USER,
                'status' => $user->status ?: User::STATUS_ACTIVE,
                'is_protected' => $user->isSuperAdmin(),
                'role_assigned_at' => $user->role_assigned_at?->toIso8601String(),
                'suspended_at' => $user->suspended_at?->toIso8601String(),
                'suspension_reason' => $user->suspension_reason,
                'suspended_by' => $user->suspendedBy ? [
                    'id' => $user->suspendedBy->id,
                    'name' => $user->suspendedBy->name,
                    'email' => $user->suspendedBy->email,
                ] : null,
                'restored_at' => $user->restored_at?->toIso8601String(),
                'profile_image_url' => $user->profile_image
                    ? asset('storage/' . $user->profile_image)
                    : null,
                'created_at' => $user->created_at?->toIso8601String(),
            ],
            'activity_summary' => [
                'total_tasks' => (int) ($todoCounts->total ?? 0),
                'completed_tasks' => (int) ($todoCounts->completed ?? 0),
                'pending_tasks' => (int) ($todoCounts->pending ?? 0),
                'trashed_tasks' => $trashedTasks,
                'total_focus_sessions' => (int) ($focusSummary->total_sessions ?? 0),
                'total_focused_seconds' => (int) ($focusSummary->total_seconds ?? 0),
                'total_recurring_tasks' => $recurringCount,
                'total_contact_submissions' => $contactCount,
                'total_logged_activities' => $activityCount,
            ],
            'permissions' => [
                'can_suspend' => $canManageTarget && !$user->isSuspended(),
                'can_restore' => $canManageTarget && $user->isSuspended(),
                'can_delete' => $actor->isSuperAdmin() && !$user->isSuperAdmin() && $actor->id !== $user->id,
            ],
            'audit_logs' => $auditLogs,
        ]);
    }

    // GET: Chronological real activity timeline for a user from activity_logs
    public function activities(Request $request, User $user)
    {
        $validated = $request->validate([
            'category' => [
                'nullable',
                Rule::in(['all', 'tasks', 'focus', 'visits']),
            ],
            'date_from' => 'nullable|date_format:Y-m-d',
            'date_to' => 'nullable|date_format:Y-m-d',
            'per_page' => 'nullable|integer|min:1|max:50',
            'page' => 'nullable|integer|min:1',
        ]);

        $query = ActivityLog::query()->where('user_id', $user->id);

        $category = $validated['category'] ?? 'all';
        if ($category === 'tasks') {
            $query->whereIn('activity_type', [
                'task_created',
                'task_updated',
                'task_completed',
                'task_deleted',
            ]);
        } elseif ($category === 'focus') {
            $query->whereIn('activity_type', [
                'focus_started',
                'focus_completed',
                'focus_interrupted',
            ]);
        } elseif ($category === 'visits') {
            $query->where('activity_type', 'app_visit');
        }

        if (!empty($validated['date_from'])) {
            $from = Carbon::createFromFormat('Y-m-d', $validated['date_from'], config('app.timezone'))
                ->startOfDay();
            $query->where('created_at', '>=', $from);
        }

        if (!empty($validated['date_to'])) {
            $to = Carbon::createFromFormat('Y-m-d', $validated['date_to'], config('app.timezone'))
                ->endOfDay();
            $query->where('created_at', '<=', $to);
        }

        $perPage = (int) ($validated['per_page'] ?? 20);
        $paginator = $query
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->paginate($perPage, [
                'id',
                'user_id',
                'todo_id',
                'activity_type',
                'created_at',
            ]);

        $items = collect($paginator->items())->map(function (ActivityLog $entry) {
            return $this->serializeActivityEntry($entry);
        })->values();

        return response()->json([
            'user' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'role' => $user->role ?: User::ROLE_USER,
                'status' => $user->status ?: User::STATUS_ACTIVE,
                'is_protected' => $user->isSuperAdmin(),
            ],
            'data' => $items,
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'last_page' => $paginator->lastPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
            ],
        ]);
    }

    // POST: Suspend a user account (normal users for Admin/Super Admin; Admins for Super Admin only)
    public function suspend(Request $request, User $user)
    {
        $actor = $request->user();

        $validated = $request->validate([
            'reason' => 'required|string|min:5|max:500',
        ]);

        $reason = trim($validated['reason']);

        $result = DB::transaction(function () use ($actor, $user, $reason) {
            $target = User::query()->lockForUpdate()->findOrFail($user->id);

            if ($target->isSuperAdmin()) {
                return [
                    'error' => 'The Super Admin account is permanently protected and cannot be suspended.',
                    'status' => 403,
                ];
            }

            if ($target->id === $actor->id) {
                return [
                    'error' => 'You cannot suspend your own account.',
                    'status' => 403,
                ];
            }

            if (!$actor->isSuperAdmin() && $target->role === User::ROLE_ADMIN) {
                return [
                    'error' => 'Only the Super Admin can suspend another administrator.',
                    'status' => 403,
                ];
            }

            if ($target->isSuspended()) {
                return [
                    'error' => 'This account is already suspended.',
                    'status' => 422,
                ];
            }

            $target->status = User::STATUS_SUSPENDED;
            $target->suspended_at = now();
            $target->suspended_by = $actor->id;
            $target->suspension_reason = $reason;
            $target->restored_at = null;
            $target->save();

            // Terminate all active sessions and tokens immediately.
            DB::table('sessions')->where('user_id', $target->id)->delete();
            DB::table('personal_access_tokens')
                ->where('tokenable_type', User::class)
                ->where('tokenable_id', $target->id)
                ->delete();

            AdminAuditLog::create([
                'actor_user_id' => $actor->id,
                'target_user_id' => $target->id,
                'action' => AdminAuditLog::ACTION_USER_SUSPENDED,
                'metadata' => [
                    'target_name' => $target->name,
                    'target_email' => $target->email,
                    'target_role' => $target->role ?: User::ROLE_USER,
                    'reason' => $reason,
                ],
            ]);

            return [
                'user' => [
                    'id' => $target->id,
                    'name' => $target->name,
                    'status' => $target->status,
                    'suspended_at' => $target->suspended_at?->toIso8601String(),
                    'suspension_reason' => $target->suspension_reason,
                ],
            ];
        });

        if (isset($result['error'])) {
            return response()->json(['message' => $result['error']], $result['status']);
        }

        return response()->json([
            'message' => "{$result['user']['name']}'s account has been suspended.",
            'user' => $result['user'],
        ]);
    }

    // POST: Restore a suspended user account
    public function restore(Request $request, User $user)
    {
        $actor = $request->user();

        $result = DB::transaction(function () use ($actor, $user) {
            $target = User::query()->lockForUpdate()->findOrFail($user->id);

            if ($target->isSuperAdmin()) {
                return [
                    'error' => 'The Super Admin account cannot be modified through suspension controls.',
                    'status' => 403,
                ];
            }

            if ($target->id === $actor->id) {
                return [
                    'error' => 'You cannot restore your own account.',
                    'status' => 403,
                ];
            }

            if (!$actor->isSuperAdmin() && $target->role === User::ROLE_ADMIN) {
                return [
                    'error' => 'Only the Super Admin can restore another administrator.',
                    'status' => 403,
                ];
            }

            if (!$target->isSuspended()) {
                return [
                    'error' => 'This account is already active.',
                    'status' => 422,
                ];
            }

            $previousReason = $target->suspension_reason;

            $target->status = User::STATUS_ACTIVE;
            $target->restored_at = now();
            $target->suspended_at = null;
            $target->suspended_by = null;
            $target->suspension_reason = null;
            $target->save();

            AdminAuditLog::create([
                'actor_user_id' => $actor->id,
                'target_user_id' => $target->id,
                'action' => AdminAuditLog::ACTION_USER_RESTORED,
                'metadata' => [
                    'target_name' => $target->name,
                    'target_email' => $target->email,
                    'target_role' => $target->role ?: User::ROLE_USER,
                    'previous_reason' => $previousReason,
                ],
            ]);

            return [
                'user' => [
                    'id' => $target->id,
                    'name' => $target->name,
                    'status' => $target->status,
                    'restored_at' => $target->restored_at?->toIso8601String(),
                ],
            ];
        });

        if (isset($result['error'])) {
            return response()->json(['message' => $result['error']], $result['status']);
        }

        return response()->json([
            'message' => "{$result['user']['name']}'s account has been restored.",
            'user' => $result['user'],
        ]);
    }

    // DELETE: Permanently delete a user and all associated data (Super Admin only)
    public function destroy(Request $request, User $user)
    {
        $validated = $request->validate([
            'confirm_email' => 'required|email',
        ]);

        $summary = $this->deletionService->deleteUserPermanently(
            $request->user(),
            $user->id,
            (string) $validated['confirm_email']
        );

        return response()->json([
            'message' => "{$summary['account_label']} and all associated data have been permanently deleted.",
            'deleted' => $summary,
        ]);
    }

    private function serializeActivityEntry(ActivityLog $entry): array
    {
        $type = (string) $entry->activity_type;

        $meta = match ($type) {
            'task_created' => [
                'category' => 'tasks',
                'category_label' => 'Tasks',
                'label' => 'Task Created',
                'description' => $entry->todo_id
                    ? "Created task #{$entry->todo_id}"
                    : 'Created a task',
            ],
            'task_updated' => [
                'category' => 'tasks',
                'category_label' => 'Tasks',
                'label' => 'Task Updated',
                'description' => $entry->todo_id
                    ? "Updated task #{$entry->todo_id}"
                    : 'Updated a task',
            ],
            'task_completed' => [
                'category' => 'tasks',
                'category_label' => 'Tasks',
                'label' => 'Task Completed',
                'description' => $entry->todo_id
                    ? "Completed task #{$entry->todo_id}"
                    : 'Completed a task',
            ],
            'task_deleted' => [
                'category' => 'tasks',
                'category_label' => 'Tasks',
                'label' => 'Task Deleted',
                'description' => $entry->todo_id
                    ? "Moved task #{$entry->todo_id} to Trash"
                    : 'Deleted a task',
            ],
            'focus_started' => [
                'category' => 'focus',
                'category_label' => 'Focus',
                'label' => 'Focus Session Started',
                'description' => $entry->todo_id
                    ? "Started a focus session for task #{$entry->todo_id}"
                    : 'Started a general focus session',
            ],
            'focus_completed' => [
                'category' => 'focus',
                'category_label' => 'Focus',
                'label' => 'Focus Session Completed',
                'description' => $entry->todo_id
                    ? "Completed a focus session for task #{$entry->todo_id}"
                    : 'Completed a focus session',
            ],
            'focus_interrupted' => [
                'category' => 'focus',
                'category_label' => 'Focus',
                'label' => 'Focus Session Interrupted',
                'description' => $entry->todo_id
                    ? "Ended focus session early for task #{$entry->todo_id}"
                    : 'Ended a focus session early',
            ],
            'app_visit' => [
                'category' => 'visits',
                'category_label' => 'Visits',
                'label' => 'Application Visit',
                'description' => 'Visited the TaskFlow workspace',
            ],
            default => [
                'category' => 'other',
                'category_label' => 'Activity',
                'label' => ucwords(str_replace('_', ' ', $type)),
                'description' => 'Recorded workspace activity',
            ],
        };

        return [
            'id' => $entry->id,
            'activity_type' => $type,
            'category' => $meta['category'],
            'category_label' => $meta['category_label'],
            'label' => $meta['label'],
            'description' => $meta['description'],
            'todo_id' => $entry->todo_id,
            'created_at' => $entry->created_at?->toIso8601String(),
        ];
    }
}
