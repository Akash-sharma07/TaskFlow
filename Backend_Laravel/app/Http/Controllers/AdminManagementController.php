<?php

namespace App\Http\Controllers;

use App\Models\AdminAuditLog;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class AdminManagementController extends Controller
{
    // GET: Super Admin + Admins list + recent administrator audit entries
    public function index(Request $request)
    {
        abort_unless($request->user()->isSuperAdmin(), 403, 'Only the Super Admin can manage administrators.');

        $superAdmin = User::query()
            ->where('role', User::ROLE_SUPER_ADMIN)
            ->first(['id', 'name', 'email', 'role', 'role_assigned_at', 'created_at']);

        $admins = User::query()
            ->where('role', User::ROLE_ADMIN)
            ->orderByDesc('role_assigned_at')
            ->orderByDesc('id')
            ->get(['id', 'name', 'email', 'role', 'role_assigned_at', 'created_at']);

        $auditLogs = AdminAuditLog::query()
            ->whereIn('action', [
                AdminAuditLog::ACTION_ADMIN_GRANTED,
                AdminAuditLog::ACTION_ADMIN_REVOKED,
            ])
            ->with([
                'actor:id,name,email',
                'target:id,name,email',
            ])
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit(25)
            ->get();

        return response()->json([
            'super_admin' => $superAdmin,
            'super_admin_missing' => $superAdmin === null,
            'admins' => $admins,
            'audit_logs' => $auditLogs,
        ]);
    }

    // GET: Search registered normal users eligible for admin promotion
    public function eligibleUsers(Request $request)
    {
        abort_unless($request->user()->isSuperAdmin(), 403, 'Only the Super Admin can search eligible users.');

        $validated = $request->validate([
            'search' => 'nullable|string|max:120',
        ]);

        $query = User::query()
            ->where('role', User::ROLE_USER)
            ->where('status', User::STATUS_ACTIVE);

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

        $users = $query
            ->orderBy('name')
            ->orderBy('id')
            ->limit(20)
            ->get(['id', 'name', 'email', 'created_at']);

        return response()->json([
            'users' => $users,
        ]);
    }

    // POST: Promote an existing normal user to the 'admin' role
    public function store(Request $request)
    {
        $actor = $request->user();
        abort_unless($actor->isSuperAdmin(), 403, 'Only the Super Admin can promote users to Admin.');

        $validated = $request->validate([
            'user_id' => 'required|integer|min:1|exists:users,id',
        ]);

        $targetId = (int) $validated['user_id'];

        $result = DB::transaction(function () use ($actor, $targetId) {
            $target = User::query()->lockForUpdate()->findOrFail($targetId);

            if ($target->isSuperAdmin()) {
                return ['error' => 'The Super Admin role cannot be modified.', 'status' => 403];
            }

            if ($target->id === $actor->id) {
                return ['error' => 'You cannot modify your own Super Admin role.', 'status' => 403];
            }

            if ($target->role === User::ROLE_ADMIN) {
                return ['error' => 'This user already has administrator access.', 'status' => 422];
            }

            if ($target->isSuspended()) {
                return ['error' => 'Suspended users must be restored before being granted Admin access.', 'status' => 422];
            }

            $previousRole = $target->role ?: User::ROLE_USER;
            $target->role = User::ROLE_ADMIN;
            $target->role_assigned_at = now();
            $target->save();

            AdminAuditLog::create([
                'actor_user_id' => $actor->id,
                'target_user_id' => $target->id,
                'action' => AdminAuditLog::ACTION_ADMIN_GRANTED,
                'metadata' => [
                    'target_name' => $target->name,
                    'target_email' => $target->email,
                    'previous_role' => $previousRole,
                    'new_role' => User::ROLE_ADMIN,
                ],
            ]);

            return [
                'admin' => $target->only(['id', 'name', 'email', 'role', 'role_assigned_at', 'created_at']),
            ];
        });

        if (isset($result['error'])) {
            return response()->json([
                'message' => $result['error'],
            ], $result['status']);
        }

        return response()->json([
            'message' => "{$result['admin']['name']} has been granted Admin access.",
            'admin' => $result['admin'],
        ], 201);
    }

    // DELETE: Revoke Admin access (returns user to normal 'user' role; preserves all account data)
    public function destroy(Request $request, User $user)
    {
        $actor = $request->user();
        abort_unless($actor->isSuperAdmin(), 403, 'Only the Super Admin can revoke Admin access.');

        $result = DB::transaction(function () use ($actor, $user) {
            $target = User::query()->lockForUpdate()->findOrFail($user->id);

            if ($target->isSuperAdmin()) {
                return [
                    'error' => 'The Super Admin account is permanently protected and cannot be demoted or removed.',
                    'status' => 403,
                ];
            }

            if ($target->id === $actor->id) {
                return [
                    'error' => 'You cannot revoke your own Super Admin role.',
                    'status' => 403,
                ];
            }

            if ($target->role !== User::ROLE_ADMIN) {
                return [
                    'error' => 'This user does not have regular Admin access to revoke.',
                    'status' => 422,
                ];
            }

            $target->role = User::ROLE_USER;
            $target->role_assigned_at = null;
            $target->save();

            AdminAuditLog::create([
                'actor_user_id' => $actor->id,
                'target_user_id' => $target->id,
                'action' => AdminAuditLog::ACTION_ADMIN_REVOKED,
                'metadata' => [
                    'target_name' => $target->name,
                    'target_email' => $target->email,
                    'previous_role' => User::ROLE_ADMIN,
                    'new_role' => User::ROLE_USER,
                ],
            ]);

            return [
                'revoked_user' => $target->only(['id', 'name', 'email', 'role']),
            ];
        });

        if (isset($result['error'])) {
            return response()->json([
                'message' => $result['error'],
            ], $result['status']);
        }

        return response()->json([
            'message' => "Admin access removed for {$result['revoked_user']['name']}. Their TaskFlow account and data remain intact.",
            'user' => $result['revoked_user'],
        ]);
    }
}
