<?php

namespace App\Http\Controllers;

use App\Models\AdminAuditLog;
use App\Models\SecurityLog;
use App\Models\User;
use App\Services\SecurityLogService;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class AdminSecurityLogController extends Controller
{
    private const AUDIT_HIGH_ACTIONS = [
        AdminAuditLog::ACTION_USER_PERMANENTLY_DELETED,
    ];

    private const AUDIT_MEDIUM_ACTIONS = [
        AdminAuditLog::ACTION_ADMIN_GRANTED,
        AdminAuditLog::ACTION_ADMIN_REVOKED,
        AdminAuditLog::ACTION_USER_SUSPENDED,
        AdminAuditLog::ACTION_SESSION_REVOKED,
    ];

    private const AUDIT_LOW_ACTIONS = [
        AdminAuditLog::ACTION_USER_RESTORED,
        AdminAuditLog::ACTION_HEALTH_DIAGNOSTICS_VIEWED,
    ];

    public function __construct(
        private readonly SecurityLogService $securityLogs
    ) {}

    // GET: Security & Access Overview Statistics
    public function statistics(Request $request)
    {
        $validated = $request->validate([
            'date_from' => 'nullable|date_format:Y-m-d',
            'date_to' => 'nullable|date_format:Y-m-d',
        ]);

        $timezone = config('app.timezone', 'Asia/Kolkata');
        $from = !empty($validated['date_from'])
            ? Carbon::createFromFormat('Y-m-d', $validated['date_from'], $timezone)->startOfDay()
            : null;
        $to = !empty($validated['date_to'])
            ? Carbon::createFromFormat('Y-m-d', $validated['date_to'], $timezone)->endOfDay()
            : null;

        $securitySummary = SecurityLog::query()
            ->when($from, fn ($q) => $q->where('created_at', '>=', $from))
            ->when($to, fn ($q) => $q->where('created_at', '<=', $to))
            ->selectRaw("SUM(CASE WHEN event_type = ? THEN 1 ELSE 0 END) as successful_logins", [
                SecurityLog::EVENT_LOGIN_SUCCESS,
            ])
            ->selectRaw("SUM(CASE WHEN event_type IN (?, ?) THEN 1 ELSE 0 END) as failed_logins", [
                SecurityLog::EVENT_LOGIN_FAILED,
                SecurityLog::EVENT_SUSPENDED_LOGIN_ATTEMPT,
            ])
            ->selectRaw("SUM(CASE WHEN category = ? THEN 1 ELSE 0 END) as suspicious_events", [
                SecurityLog::CATEGORY_SUSPICIOUS,
            ])
            ->first();

        $adminActionsCount = AdminAuditLog::query()
            ->when($from, fn ($q) => $q->where('created_at', '>=', $from))
            ->when($to, fn ($q) => $q->where('created_at', '<=', $to))
            ->count();

        return response()->json([
            'successful_logins' => (int) ($securitySummary->successful_logins ?? 0),
            'failed_logins' => (int) ($securitySummary->failed_logins ?? 0),
            'suspicious_events' => (int) ($securitySummary->suspicious_events ?? 0),
            'admin_actions' => (int) $adminActionsCount,
        ]);
    }

    // GET: Paginated Security & Access Logs feed with server-side filters
    public function index(Request $request)
    {
        $validated = $request->validate([
            'filter' => [
                'nullable',
                Rule::in(['all', 'login_success', 'login_failed', 'suspicious', 'admin_actions']),
            ],
            'severity' => [
                'nullable',
                Rule::in(array_merge(['all'], SecurityLog::SEVERITIES)),
            ],
            'search' => 'nullable|string|max:120',
            'date_from' => 'nullable|date_format:Y-m-d',
            'date_to' => 'nullable|date_format:Y-m-d',
            'per_page' => 'nullable|integer|min:1|max:50',
            'page' => 'nullable|integer|min:1',
        ]);

        $filter = $validated['filter'] ?? 'all';
        $severity = $validated['severity'] ?? 'all';
        $search = trim((string) ($validated['search'] ?? ''));
        $perPage = (int) ($validated['per_page'] ?? 20);

        $timezone = config('app.timezone', 'Asia/Kolkata');
        $from = !empty($validated['date_from'])
            ? Carbon::createFromFormat('Y-m-d', $validated['date_from'], $timezone)->startOfDay()
            : null;
        $to = !empty($validated['date_to'])
            ? Carbon::createFromFormat('Y-m-d', $validated['date_to'], $timezone)->endOfDay()
            : null;

        $isSuperAdmin = (bool) $request->user()?->isSuperAdmin();

        if ($filter === 'admin_actions') {
            $query = $this->buildAuditBaseQuery($severity, $search, $from, $to)
                ->with(['actor:id,name,email,role', 'target:id,name,email,role'])
                ->orderByDesc('created_at')
                ->orderByDesc('id');

            $paginator = $query->paginate($perPage);
            $items = collect($paginator->items())
                ->map(fn (AdminAuditLog $log) => $this->serializeAuditLog($log, $isSuperAdmin))
                ->values();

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

        if ($filter !== 'all') {
            $query = $this->buildSecurityBaseQuery($filter, $severity, $search, $from, $to)
                ->with('user:id,name,email,role')
                ->orderByDesc('created_at')
                ->orderByDesc('id');

            $paginator = $query->paginate($perPage);
            $items = collect($paginator->items())
                ->map(fn (SecurityLog $log) => $this->serializeSecurityLog($log))
                ->values();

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

        // Unified paginated UNION ALL query across security_logs and admin_audit_logs (no N+1)
        $secIndexQuery = $this->buildSecurityBaseQuery('all', $severity, $search, $from, $to)
            ->toBase()
            ->selectRaw("'security' as source, id as record_id, created_at as sort_at");

        $auditIndexQuery = $this->buildAuditBaseQuery($severity, $search, $from, $to)
            ->toBase()
            ->selectRaw("'audit' as source, id as record_id, created_at as sort_at");

        $unionQuery = $secIndexQuery->unionAll($auditIndexQuery);

        $paginator = DB::query()
            ->fromSub($unionQuery, 'combined_security_events')
            ->orderByDesc('sort_at')
            ->orderByDesc('record_id')
            ->paginate($perPage);

        $rawRows = collect($paginator->items());
        $secIds = $rawRows->where('source', 'security')->pluck('record_id')->all();
        $auditIds = $rawRows->where('source', 'audit')->pluck('record_id')->all();

        $secModels = !empty($secIds)
            ? SecurityLog::query()
                ->with('user:id,name,email,role')
                ->whereIn('id', $secIds)
                ->get()
                ->keyBy('id')
            : collect();

        $auditModels = !empty($auditIds)
            ? AdminAuditLog::query()
                ->with(['actor:id,name,email,role', 'target:id,name,email,role'])
                ->whereIn('id', $auditIds)
                ->get()
                ->keyBy('id')
            : collect();

        $items = $rawRows->map(function ($row) use ($secModels, $auditModels, $isSuperAdmin) {
            if ($row->source === 'security') {
                $model = $secModels->get((int) $row->record_id);
                return $model ? $this->serializeSecurityLog($model) : null;
            }
            $model = $auditModels->get((int) $row->record_id);
            return $model ? $this->serializeAuditLog($model, $isSuperAdmin) : null;
        })->filter()->values();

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

    // GET: Super Admin only - list active database sessions cleanly without exposing raw IDs/tokens
    public function sessions(Request $request)
    {
        abort_unless(
            $request->user()->isSuperAdmin(),
            403,
            'Only the Super Admin can view active session management.'
        );

        if (config('session.driver') !== 'database') {
            return response()->json([
                'supported' => false,
                'reason' => 'Active server-side session listing requires the database session driver.',
                'data' => [],
            ]);
        }

        $validated = $request->validate([
            'search' => 'nullable|string|max:120',
        ]);
        $search = trim((string) ($validated['search'] ?? ''));

        $lifetimeSeconds = max(60, (int) config('session.lifetime', 120) * 60);
        $cutoff = now()->timestamp - $lifetimeSeconds;
        $currentSessionId = $request->hasSession() ? $request->session()->getId() : null;
        $timezone = config('app.timezone', 'Asia/Kolkata');

        $query = DB::table('sessions')
            ->join('users', 'users.id', '=', 'sessions.user_id')
            ->whereNotNull('sessions.user_id')
            ->where('sessions.last_activity', '>=', $cutoff);

        if ($search !== '') {
            $escaped = addcslashes(mb_strtolower($search), '\\%_');
            $pattern = '%' . $escaped . '%';
            $query->where(function ($subQuery) use ($pattern) {
                $subQuery
                    ->whereRaw("LOWER(users.name) LIKE ? ESCAPE '\\'", [$pattern])
                    ->orWhereRaw("LOWER(users.email) LIKE ? ESCAPE '\\'", [$pattern])
                    ->orWhereRaw("LOWER(COALESCE(sessions.ip_address, '')) LIKE ? ESCAPE '\\'", [$pattern]);
            });
        }

        $rows = $query
            ->orderByDesc('sessions.last_activity')
            ->limit(100)
            ->get([
                'sessions.id as internal_session_id',
                'sessions.public_id',
                'sessions.ip_address',
                'sessions.user_agent',
                'sessions.created_at as session_created_at',
                'sessions.last_activity',
                'users.id as user_id',
                'users.name as user_name',
                'users.email as user_email',
                'users.role as user_role',
            ]);

        $sessions = $rows->map(function ($row) use ($currentSessionId, $timezone) {
            $publicId = $row->public_id;
            if (!$publicId) {
                $publicId = (string) Str::uuid();
                DB::table('sessions')
                    ->where('id', $row->internal_session_id)
                    ->update(['public_id' => $publicId]);
            }

            $isCurrent = $currentSessionId !== null
                && hash_equals($currentSessionId, (string) $row->internal_session_id);

            $createdAt = $row->session_created_at
                ? Carbon::parse($row->session_created_at, $timezone)->toIso8601String()
                : null;

            $lastActivity = Carbon::createFromTimestamp((int) $row->last_activity, $timezone)
                ->toIso8601String();

            return [
                'public_id' => $publicId,
                'user' => [
                    'id' => (int) $row->user_id,
                    'name' => $row->user_name,
                    'email' => $row->user_email,
                    'role' => $row->user_role ?: User::ROLE_USER,
                ],
                'ip_address' => $row->ip_address ?: 'Unknown',
                'device_info' => $this->securityLogs->parseDeviceInfo($row->user_agent),
                'user_agent' => $row->user_agent ? mb_substr((string) $row->user_agent, 0, 200) : null,
                'created_at' => $createdAt,
                'last_activity_at' => $lastActivity,
                'is_current' => $isCurrent,
            ];
        })->values();

        return response()->json([
            'supported' => true,
            'session_lifetime_minutes' => (int) config('session.lifetime', 120),
            'data' => $sessions,
        ]);
    }

    // DELETE: Super Admin only - revoke an active database session by opaque public_id
    public function revokeSession(Request $request, string $publicId)
    {
        $actor = $request->user();
        abort_unless(
            $actor->isSuperAdmin(),
            403,
            'Only the Super Admin can revoke user sessions.'
        );

        if (config('session.driver') !== 'database') {
            return response()->json([
                'message' => 'Session revocation requires the database session driver.',
            ], 422);
        }

        if (!Str::isUuid($publicId)) {
            return response()->json(['message' => 'Session not found.'], 404);
        }

        $row = DB::table('sessions')
            ->where('public_id', $publicId)
            ->first(['id', 'user_id', 'ip_address', 'public_id']);

        if (!$row) {
            return response()->json(['message' => 'Session not found or already expired.'], 404);
        }

        $currentSessionId = $request->hasSession() ? $request->session()->getId() : null;
        if ($currentSessionId !== null && hash_equals($currentSessionId, (string) $row->id)) {
            return response()->json([
                'message' => 'You cannot revoke your current active session. Use Logout instead.',
            ], 422);
        }

        $targetUser = $row->user_id ? User::query()->find($row->user_id) : null;

        DB::table('sessions')->where('id', $row->id)->delete();

        $this->securityLogs->recordSessionRevoked(
            $request,
            $actor,
            $targetUser,
            (string) $row->public_id,
            $row->ip_address
        );

        return response()->json([
            'message' => $targetUser
                ? "Active session revoked for {$targetUser->name}."
                : 'Active session revoked.',
        ]);
    }

    private function buildSecurityBaseQuery(
        string $filter,
        string $severity,
        string $search,
        ?Carbon $from,
        ?Carbon $to
    ) {
        $query = SecurityLog::query();

        if ($filter === 'login_success') {
            $query->where('event_type', SecurityLog::EVENT_LOGIN_SUCCESS);
        } elseif ($filter === 'login_failed') {
            $query->whereIn('event_type', [
                SecurityLog::EVENT_LOGIN_FAILED,
                SecurityLog::EVENT_SUSPENDED_LOGIN_ATTEMPT,
            ]);
        } elseif ($filter === 'suspicious') {
            $query->where('category', SecurityLog::CATEGORY_SUSPICIOUS);
        }

        if ($severity !== 'all') {
            $query->where('severity', $severity);
        }

        if ($from) {
            $query->where('created_at', '>=', $from);
        }

        if ($to) {
            $query->where('created_at', '<=', $to);
        }

        if ($search !== '') {
            $escaped = addcslashes(mb_strtolower($search), '\\%_');
            $pattern = '%' . $escaped . '%';
            $query->where(function ($subQuery) use ($pattern) {
                $subQuery
                    ->whereRaw("LOWER(COALESCE(email, '')) LIKE ? ESCAPE '\\'", [$pattern])
                    ->orWhereRaw("LOWER(COALESCE(ip_address, '')) LIKE ? ESCAPE '\\'", [$pattern])
                    ->orWhereHas('user', function ($userQuery) use ($pattern) {
                        $userQuery
                            ->whereRaw("LOWER(name) LIKE ? ESCAPE '\\'", [$pattern])
                            ->orWhereRaw("LOWER(email) LIKE ? ESCAPE '\\'", [$pattern]);
                    });
            });
        }

        return $query;
    }

    private function buildAuditBaseQuery(
        string $severity,
        string $search,
        ?Carbon $from,
        ?Carbon $to
    ) {
        $query = AdminAuditLog::query();

        if ($severity === SecurityLog::SEVERITY_HIGH) {
            $query->whereIn('action', self::AUDIT_HIGH_ACTIONS);
        } elseif ($severity === SecurityLog::SEVERITY_MEDIUM) {
            $query->whereIn('action', self::AUDIT_MEDIUM_ACTIONS);
        } elseif ($severity === SecurityLog::SEVERITY_LOW) {
            $query->whereIn('action', self::AUDIT_LOW_ACTIONS);
        }

        if ($from) {
            $query->where('created_at', '>=', $from);
        }

        if ($to) {
            $query->where('created_at', '<=', $to);
        }

        if ($search !== '') {
            $escaped = addcslashes(mb_strtolower($search), '\\%_');
            $pattern = '%' . $escaped . '%';
            $query->where(function ($subQuery) use ($pattern) {
                $subQuery
                    ->whereHas('actor', function ($actorQuery) use ($pattern) {
                        $actorQuery
                            ->whereRaw("LOWER(name) LIKE ? ESCAPE '\\'", [$pattern])
                            ->orWhereRaw("LOWER(email) LIKE ? ESCAPE '\\'", [$pattern]);
                    })
                    ->orWhereHas('target', function ($targetQuery) use ($pattern) {
                        $targetQuery
                            ->whereRaw("LOWER(name) LIKE ? ESCAPE '\\'", [$pattern])
                            ->orWhereRaw("LOWER(email) LIKE ? ESCAPE '\\'", [$pattern]);
                    });
            });
        }

        return $query;
    }

    private function serializeSecurityLog(SecurityLog $log): array
    {
        $eventLabel = match ($log->event_type) {
            SecurityLog::EVENT_LOGIN_SUCCESS => 'Successful Login',
            SecurityLog::EVENT_LOGIN_FAILED => 'Failed Login Attempt',
            SecurityLog::EVENT_LOGOUT => 'User Logout',
            SecurityLog::EVENT_SUSPENDED_LOGIN_ATTEMPT => 'Suspended Login Attempt',
            SecurityLog::EVENT_UNAUTHORIZED_ACCESS => 'Unauthorized Access Blocked',
            SecurityLog::EVENT_SESSION_REVOKED => 'Session Revoked',
            SecurityLog::EVENT_SUSPICIOUS_FAILED_LOGINS => 'Multiple Failed Logins',
            SecurityLog::EVENT_SUSPICIOUS_IP_FAILURES => 'Repeated IP Auth Failures',
            SecurityLog::EVENT_SUSPICIOUS_SUSPENDED_ATTEMPTS => 'Repeated Suspended Attempts',
            SecurityLog::EVENT_SUSPICIOUS_UNAUTHORIZED_ACCESS => 'Repeated Unauthorized Attempts',
            default => ucwords(str_replace('_', ' ', (string) $log->event_type)),
        };

        $categoryLabel = match ($log->category) {
            SecurityLog::CATEGORY_SUSPICIOUS => 'Suspicious Activity',
            SecurityLog::CATEGORY_SESSION => 'Session Control',
            default => 'Authentication',
        };

        return [
            'uid' => 'sec-' . $log->id,
            'source' => 'security',
            'id' => $log->id,
            'event_type' => $log->event_type,
            'event_label' => $eventLabel,
            'category' => $log->category,
            'category_label' => $categoryLabel,
            'is_suspicious' => $log->category === SecurityLog::CATEGORY_SUSPICIOUS,
            'status' => $log->status,
            'severity' => $log->severity ?: SecurityLog::SEVERITY_LOW,
            'user_id' => $log->user_id,
            'user_name' => $log->user?->name,
            'email' => $log->email ?: $log->user?->email,
            'ip_address' => $log->ip_address ?: '—',
            'device_info' => $log->device_info ?: 'Unknown Device',
            'user_agent' => $log->user_agent,
            'metadata' => $log->metadata ?: [],
            'created_at' => $log->created_at?->toIso8601String(),
        ];
    }

    private function serializeAuditLog(AdminAuditLog $log, bool $isSuperAdmin = false): array
    {
        $actionLabel = match ($log->action) {
            AdminAuditLog::ACTION_ADMIN_GRANTED => 'Admin Added',
            AdminAuditLog::ACTION_ADMIN_REVOKED => 'Admin Privileges Revoked',
            AdminAuditLog::ACTION_USER_SUSPENDED => 'User Suspended',
            AdminAuditLog::ACTION_USER_RESTORED => 'User Restored',
            AdminAuditLog::ACTION_USER_PERMANENTLY_DELETED => 'User Permanently Deleted',
            AdminAuditLog::ACTION_SESSION_REVOKED => 'Session Revoked',
            AdminAuditLog::ACTION_HEALTH_DIAGNOSTICS_VIEWED => 'System Health Diagnostics Viewed',
            default => ucwords(str_replace('_', ' ', (string) $log->action)),
        };

        $severity = in_array($log->action, self::AUDIT_HIGH_ACTIONS, true)
            ? SecurityLog::SEVERITY_HIGH
            : (in_array($log->action, self::AUDIT_MEDIUM_ACTIONS, true)
                ? SecurityLog::SEVERITY_MEDIUM
                : SecurityLog::SEVERITY_LOW);

        $actorName = $log->actor?->name ?: 'System Admin';
        $actorEmail = $log->actor?->email;

        if ($log->action === AdminAuditLog::ACTION_USER_PERMANENTLY_DELETED) {
            $targetSummary = (string) ($log->metadata['account_label'] ?? 'Deleted Account');
        } elseif ($log->action === AdminAuditLog::ACTION_HEALTH_DIAGNOSTICS_VIEWED) {
            $targetSummary = 'System Health Diagnostics';
        } else {
            $targetSummary = $log->target?->name
                ?? ($log->metadata['target_name'] ?? 'User Account');
        }

        // Strip sensitive deletion fields and Super-Admin-only metadata before returning to client
        $hiddenKeys = $isSuperAdmin
            ? ['email_hash', 'target_email']
            : ['email_hash', 'target_email', 'target_ip', 'session_public_id'];

        $safeMetadata = [];
        if (is_array($log->metadata)) {
            foreach ($log->metadata as $key => $value) {
                if (in_array((string) $key, $hiddenKeys, true)) {
                    continue;
                }
                $safeMetadata[$key] = $value;
            }
        }
        $safeMetadata['actor_name'] = $actorName;
        $safeMetadata['target_summary'] = $targetSummary;

        return [
            'uid' => 'audit-' . $log->id,
            'source' => 'audit',
            'id' => $log->id,
            'event_type' => $log->action,
            'event_label' => $actionLabel,
            'category' => 'admin_action',
            'category_label' => 'Admin Action',
            'is_suspicious' => false,
            'status' => 'recorded',
            'severity' => $severity,
            'user_id' => $log->actor_user_id,
            'user_name' => "{$actorName} → {$targetSummary}",
            'email' => $actorEmail,
            'ip_address' => $isSuperAdmin
                ? (string) ($log->metadata['target_ip'] ?? '—')
                : '—',
            'device_info' => 'Admin Console',
            'user_agent' => null,
            'metadata' => $safeMetadata,
            'created_at' => $log->created_at?->toIso8601String(),
        ];
    }
}
