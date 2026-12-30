<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\AdminAuditLog;
use App\Models\ContactMessage;
use App\Models\ContactMessageNote;
use App\Models\FocusPreference;
use App\Models\FocusSession;
use App\Models\RecurringTask;
use App\Models\Subtask;
use App\Models\TaskAttachment;
use App\Models\Todo;
use App\Models\User;
use App\Models\UserNotification;
use App\Services\TaskAttachmentService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Tests\TestCase;

class AdminUserManagementTest extends TestCase
{
    use RefreshDatabase;

    private function createSuperAdmin(string $email = 'super@taskflow.test'): User
    {
        $user = User::factory()->create([
            'name' => 'TaskFlow Super Admin',
            'email' => $email,
        ]);
        $user->role = User::ROLE_SUPER_ADMIN;
        $user->role_assigned_at = now();
        $user->save();

        return $user;
    }

    private function createAdmin(string $email = 'admin@taskflow.test'): User
    {
        $user = User::factory()->create([
            'name' => 'TaskFlow Admin',
            'email' => $email,
        ]);
        $user->role = User::ROLE_ADMIN;
        $user->role_assigned_at = now();
        $user->save();

        return $user;
    }

    public function test_directory_and_statistics_respect_role_access_and_filters(): void
    {
        $superAdmin = $this->createSuperAdmin();
        $admin = $this->createAdmin();
        $activeUser = User::factory()->create([
            'name' => 'Alice Active',
            'email' => 'alice@example.com',
        ]);
        $suspendedUser = User::factory()->create([
            'name' => 'Bob Suspended',
            'email' => 'bob@example.com',
        ]);
        $suspendedUser->status = User::STATUS_SUSPENDED;
        $suspendedUser->suspended_at = now();
        $suspendedUser->suspension_reason = 'Policy violation test';
        $suspendedUser->save();

        // Normal user blocked
        $this->actingAs($activeUser)
            ->getJson('/api/admin/users/statistics')
            ->assertForbidden();
        $this->actingAs($activeUser)
            ->getJson('/api/admin/users')
            ->assertForbidden();

        // Admin allowed & accurate counts
        $this->actingAs($admin)
            ->getJson('/api/admin/users/statistics')
            ->assertOk()
            ->assertJson([
                'total' => 4,
                'active' => 3,
                'suspended' => 1,
                'admins' => 2,
            ]);

        // Filter by suspended status
        $suspendedRes = $this->actingAs($admin)
            ->getJson('/api/admin/users?status=suspended')
            ->assertOk();
        $this->assertCount(1, $suspendedRes->json('data'));
        $this->assertSame('bob@example.com', $suspendedRes->json('data.0.email'));
        $this->assertArrayNotHasKey('password', $suspendedRes->json('data.0'));
        $this->assertArrayNotHasKey('remember_token', $suspendedRes->json('data.0'));

        // Search by name & verify Super Admin protected flag
        $searchRes = $this->actingAs($superAdmin)
            ->getJson('/api/admin/users?search=Super')
            ->assertOk();
        $this->assertCount(1, $searchRes->json('data'));
        $this->assertTrue($searchRes->json('data.0.is_protected'));
    }

    public function test_user_details_and_activity_timeline_show_real_counts_and_filter_events(): void
    {
        $admin = $this->createAdmin();
        $target = User::factory()->create(['name' => 'Priya Sharma', 'email' => 'priya@example.com']);

        $completedTodo = $target->todos()->create([
            'title' => 'Private Secret Task Title',
            'description' => 'Sensitive details should not appear in admin detail',
            'priority' => 'high',
            'category' => 'work',
            'is_completed' => true,
            'completed_at' => now(),
        ]);

        $pendingTodo = $target->todos()->create([
            'title' => 'Pending Task',
            'priority' => 'medium',
            'category' => 'personal',
            'is_completed' => false,
        ]);

        $trashedTodo = $target->todos()->create([
            'title' => 'Deleted Task',
            'priority' => 'low',
            'category' => 'study',
            'is_completed' => false,
        ]);
        $trashedTodo->delete();

        RecurringTask::create([
            'user_id' => $target->id,
            'title' => 'Weekly Sync',
            'priority' => 'medium',
            'category' => 'work',
            'frequency' => 'weekly',
            'repeat_interval' => 1,
            'days_of_week' => [1, 3],
            'start_date' => now()->toDateString(),
            'status' => 'active',
        ]);

        FocusSession::create([
            'user_id' => $target->id,
            'todo_id' => $completedTodo->id,
            'session_type' => FocusSession::TYPE_FOCUS,
            'planned_duration_seconds' => 1500,
            'accumulated_seconds' => 1500,
            'actual_focused_seconds' => 1500,
            'started_at' => now()->subMinutes(25),
            'ended_at' => now(),
            'status' => FocusSession::STATUS_COMPLETED,
            'cycle_position' => 1,
        ]);

        $target->contactMessages()->create([
            'category' => 'feedback',
            'subject' => 'Great app',
            'message' => 'Really enjoying focus timer!',
            'status' => 'new',
        ]);

        ActivityLog::create([
            'user_id' => $target->id,
            'todo_id' => $completedTodo->id,
            'activity_type' => 'task_completed',
        ]);
        ActivityLog::create([
            'user_id' => $target->id,
            'todo_id' => $completedTodo->id,
            'activity_type' => 'focus_completed',
        ]);
        ActivityLog::create([
            'user_id' => $target->id,
            'todo_id' => null,
            'activity_type' => 'app_visit',
        ]);

        $detailRes = $this->actingAs($admin)
            ->getJson("/api/admin/users/{$target->id}")
            ->assertOk();

        $detailRes->assertJsonPath('activity_summary.total_tasks', 2);
        $detailRes->assertJsonPath('activity_summary.completed_tasks', 1);
        $detailRes->assertJsonPath('activity_summary.pending_tasks', 1);
        $detailRes->assertJsonPath('activity_summary.trashed_tasks', 1);
        $detailRes->assertJsonPath('activity_summary.total_focus_sessions', 1);
        $detailRes->assertJsonPath('activity_summary.total_focused_seconds', 1500);
        $detailRes->assertJsonPath('activity_summary.total_recurring_tasks', 1);
        $detailRes->assertJsonPath('activity_summary.total_contact_submissions', 1);

        // Private task content must not appear in detail payload
        $this->assertStringNotContainsString('Private Secret Task Title', $detailRes->getContent());

        // Activities filterable by category
        $allActivities = $this->actingAs($admin)
            ->getJson("/api/admin/users/{$target->id}/activities")
            ->assertOk();
        $this->assertCount(3, $allActivities->json('data'));
        $this->assertStringNotContainsString('Private Secret Task Title', $allActivities->getContent());

        $focusOnly = $this->actingAs($admin)
            ->getJson("/api/admin/users/{$target->id}/activities?category=focus")
            ->assertOk();
        $this->assertCount(1, $focusOnly->json('data'));
        $this->assertSame('focus_completed', $focusOnly->json('data.0.activity_type'));
    }

    public function test_suspension_and_restoration_enforce_hierarchy_sessions_and_login_blocking(): void
    {
        $superAdmin = $this->createSuperAdmin();
        $admin = $this->createAdmin('admin1@taskflow.test');
        $otherAdmin = $this->createAdmin('admin2@taskflow.test');
        $normalUser = User::factory()->create([
            'email' => 'member@taskflow.test',
            'password' => Hash::make('Password123!'),
        ]);

        // Add fake session & token for normalUser to ensure suspension wipes them
        DB::table('sessions')->insert([
            'id' => 'sess_member_1',
            'user_id' => $normalUser->id,
            'ip_address' => '127.0.0.1',
            'user_agent' => 'PHPUnit',
            'payload' => 'test',
            'last_activity' => time(),
        ]);

        // Regular admin cannot suspend another admin or Super Admin
        $this->actingAs($admin)
            ->postJson("/api/admin/users/{$otherAdmin->id}/suspend", ['reason' => 'Not allowed'])
            ->assertForbidden();
        $this->actingAs($admin)
            ->postJson("/api/admin/users/{$superAdmin->id}/suspend", ['reason' => 'Not allowed'])
            ->assertForbidden();

        // Model guard also protects Super Admin against direct suspension
        $modelBlocked = false;
        try {
            $superAdmin->status = User::STATUS_SUSPENDED;
            $superAdmin->save();
        } catch (RuntimeException) {
            $modelBlocked = true;
        }
        $superAdmin->refresh();
        $this->assertTrue($modelBlocked);

        // Regular admin suspends normal user
        $this->actingAs($admin)
            ->postJson("/api/admin/users/{$normalUser->id}/suspend", [
                'reason' => 'Repeated spam submissions',
            ])
            ->assertOk();

        $normalUser->refresh();
        $this->assertSame(User::STATUS_SUSPENDED, $normalUser->status);
        $this->assertSame('Repeated spam submissions', $normalUser->suspension_reason);
        $this->assertDatabaseMissing('sessions', ['user_id' => $normalUser->id]);
        $this->assertDatabaseHas('admin_audit_logs', [
            'actor_user_id' => $admin->id,
            'target_user_id' => $normalUser->id,
            'action' => AdminAuditLog::ACTION_USER_SUSPENDED,
        ]);

        // Suspended user with valid credentials cannot log in
        $this->withHeaders(['Referer' => 'http://localhost:5173'])
            ->postJson('/api/login', [
                'email' => 'member@taskflow.test',
                'password' => 'Password123!',
            ])
            ->assertForbidden()
            ->assertJsonPath('code', 'account_suspended');

        // Existing authenticated session/request is blocked immediately by active middleware
        $this->actingAs($normalUser)
            ->getJson('/api/user')
            ->assertForbidden()
            ->assertJsonPath('code', 'account_suspended');

        $this->actingAs($normalUser)
            ->getJson('/api/todos')
            ->assertForbidden()
            ->assertJsonPath('code', 'account_suspended');

        // Super Admin can suspend and restore a regular Admin
        $this->actingAs($superAdmin)
            ->postJson("/api/admin/users/{$otherAdmin->id}/suspend", [
                'reason' => 'Temporary admin review',
            ])
            ->assertOk();

        // Regular admin cannot restore another admin
        $this->actingAs($admin)
            ->postJson("/api/admin/users/{$otherAdmin->id}/restore")
            ->assertForbidden();

        // Super Admin restores otherAdmin, Admin restores normalUser
        $this->actingAs($superAdmin)
            ->postJson("/api/admin/users/{$otherAdmin->id}/restore")
            ->assertOk();

        $this->actingAs($admin)
            ->postJson("/api/admin/users/{$normalUser->id}/restore")
            ->assertOk();

        $normalUser->refresh();
        $this->assertSame(User::STATUS_ACTIVE, $normalUser->status);
        $this->assertNotNull($normalUser->restored_at);
        $this->assertDatabaseHas('admin_audit_logs', [
            'actor_user_id' => $admin->id,
            'target_user_id' => $normalUser->id,
            'action' => AdminAuditLog::ACTION_USER_RESTORED,
        ]);

        // Restored user can log in normally
        $this->withHeaders(['Referer' => 'http://localhost:5173'])
            ->postJson('/api/login', [
                'email' => 'member@taskflow.test',
                'password' => 'Password123!',
            ])->assertOk();
    }

    public function test_permanent_user_deletion_is_super_admin_only_and_cleans_db_and_files_safely(): void
    {
        Storage::fake(TaskAttachmentService::DISK);
        Storage::fake('public');

        $superAdmin = $this->createSuperAdmin();
        $admin = $this->createAdmin();
        $victim = User::factory()->create([
            'name' => 'Delete Victim',
            'email' => 'victim@example.com',
            'profile_image' => 'profile-images/victim-avatar.png',
        ]);
        $bystander = User::factory()->create([
            'name' => 'Safe Bystander',
            'email' => 'bystander@example.com',
            'profile_image' => 'profile-images/bystander-avatar.png',
        ]);

        // Set profile_image explicitly since it's not in $fillable
        $victim->profile_image = "profile-images/{$victim->id}/avatar.png";
        $victim->save();
        $bystander->profile_image = "profile-images/{$bystander->id}/avatar.png";
        $bystander->save();

        Storage::disk('public')->put($victim->profile_image, 'victim-img');
        Storage::disk('public')->put($bystander->profile_image, 'bystander-img');

        $victimTodo = $victim->todos()->create([
            'title' => 'Victim Task',
            'priority' => 'medium',
            'category' => 'work',
        ]);
        $victimTrashedTodo = $victim->todos()->create([
            'title' => 'Victim Trashed Task',
            'priority' => 'low',
            'category' => 'personal',
        ]);
        $victimTrashedTodo->delete();

        $victimTodo->subtasks()->create([
            'title' => 'Victim Subtask',
            'is_completed' => false,
        ]);

        $victimAttachmentPath = "task-attachments/{$victim->id}/{$victimTrashedTodo->id}/file.txt";
        Storage::disk(TaskAttachmentService::DISK)->put($victimAttachmentPath, 'secret attachment');
        TaskAttachment::create([
            'todo_id' => $victimTrashedTodo->id,
            'user_id' => $victim->id,
            'original_name' => 'file.txt',
            'stored_name' => 'file.txt',
            'disk' => TaskAttachmentService::DISK,
            'file_path' => $victimAttachmentPath,
            'mime_type' => 'text/plain',
            'extension' => 'txt',
            'size_bytes' => 17,
        ]);

        $bystanderTodo = $bystander->todos()->create([
            'title' => 'Bystander Task',
            'priority' => 'high',
            'category' => 'work',
        ]);
        $bystanderAttachmentPath = "task-attachments/{$bystander->id}/{$bystanderTodo->id}/keep.txt";
        Storage::disk(TaskAttachmentService::DISK)->put($bystanderAttachmentPath, 'keep me');
        TaskAttachment::create([
            'todo_id' => $bystanderTodo->id,
            'user_id' => $bystander->id,
            'original_name' => 'keep.txt',
            'stored_name' => 'keep.txt',
            'disk' => TaskAttachmentService::DISK,
            'file_path' => $bystanderAttachmentPath,
            'mime_type' => 'text/plain',
            'extension' => 'txt',
            'size_bytes' => 7,
        ]);

        FocusPreference::create(['user_id' => $victim->id]);
        FocusSession::create([
            'user_id' => $victim->id,
            'todo_id' => $victimTodo->id,
            'session_type' => FocusSession::TYPE_FOCUS,
            'planned_duration_seconds' => 1500,
            'accumulated_seconds' => 300,
            'actual_focused_seconds' => 300,
            'started_at' => now()->subMinutes(5),
            'ended_at' => now(),
            'status' => FocusSession::STATUS_INTERRUPTED,
            'cycle_position' => 1,
        ]);
        UserNotification::create([
            'user_id' => $victim->id,
            'type' => 'task_update',
            'title' => 'Notice',
            'message' => 'Test notice',
        ]);
        ActivityLog::create([
            'user_id' => $victim->id,
            'todo_id' => $victimTodo->id,
            'activity_type' => 'task_created',
        ]);
        $victimContact = $victim->contactMessages()->create([
            'category' => 'bug',
            'subject' => 'Bug',
            'message' => 'Details about bug report.',
            'status' => 'new',
        ]);
        $victimNote = new ContactMessageNote(['note' => 'Reviewed note']);
        $victimNote->contact_message_id = $victimContact->id;
        $victimNote->admin_user_id = $admin->id;
        $victimNote->save();
        DB::table('sessions')->insert([
            'id' => 'sess_victim_1',
            'user_id' => $victim->id,
            'ip_address' => '127.0.0.1',
            'user_agent' => 'PHPUnit',
            'payload' => 'test',
            'last_activity' => time(),
        ]);

        // Regular admin cannot permanently delete any user
        $this->actingAs($admin)
            ->deleteJson("/api/admin/users/{$victim->id}", [
                'confirm_email' => $victim->email,
            ])
            ->assertForbidden();

        // Super Admin cannot delete self / super_admin
        $this->actingAs($superAdmin)
            ->deleteJson("/api/admin/users/{$superAdmin->id}", [
                'confirm_email' => $superAdmin->email,
            ])
            ->assertForbidden();

        // Wrong confirmation email rejected
        $this->actingAs($superAdmin)
            ->deleteJson("/api/admin/users/{$victim->id}", [
                'confirm_email' => 'wrong@example.com',
            ])
            ->assertStatus(422);

        $victimId = $victim->id;
        $victimTodoId = $victimTodo->id;

        // Super Admin executes permanent deletion
        $this->actingAs($superAdmin)
            ->deleteJson("/api/admin/users/{$victimId}", [
                'confirm_email' => 'VICTIM@EXAMPLE.COM',
            ])
            ->assertOk();

        // Target DB records removed
        $this->assertDatabaseMissing('users', ['id' => $victimId]);
        $this->assertDatabaseMissing('todos', ['user_id' => $victimId]);
        $this->assertDatabaseMissing('subtasks', ['todo_id' => $victimTodoId]);
        $this->assertDatabaseMissing('task_attachments', ['user_id' => $victimId]);
        $this->assertDatabaseMissing('focus_sessions', ['user_id' => $victimId]);
        $this->assertDatabaseMissing('focus_preferences', ['user_id' => $victimId]);
        $this->assertDatabaseMissing('notifications', ['user_id' => $victimId]);
        $this->assertDatabaseMissing('activity_logs', ['user_id' => $victimId]);
        $this->assertDatabaseMissing('contact_messages', ['user_id' => $victimId]);
        $this->assertDatabaseMissing('sessions', ['user_id' => $victimId]);

        // Target physical files removed
        Storage::disk(TaskAttachmentService::DISK)->assertMissing($victimAttachmentPath);
        Storage::disk('public')->assertMissing("profile-images/{$victimId}/avatar.png");

        // Bystander DB records and physical files remain untouched
        $this->assertDatabaseHas('users', ['id' => $bystander->id]);
        $this->assertDatabaseHas('todos', ['id' => $bystanderTodo->id]);
        $this->assertDatabaseHas('task_attachments', ['user_id' => $bystander->id]);
        Storage::disk(TaskAttachmentService::DISK)->assertExists($bystanderAttachmentPath);
        Storage::disk('public')->assertExists("profile-images/{$bystander->id}/avatar.png");

        // Audit record stored with minimal non-sensitive metadata
        $audit = AdminAuditLog::query()
            ->where('action', AdminAuditLog::ACTION_USER_PERMANENTLY_DELETED)
            ->first();
        $this->assertNotNull($audit);
        $this->assertSame($superAdmin->id, $audit->actor_user_id);
        $this->assertNull($audit->target_user_id);
        $this->assertSame($victimId, $audit->metadata['deleted_user_id'] ?? null);
    }

    public function test_regular_admin_user_details_strips_sensitive_session_revocation_metadata(): void
    {
        $superAdmin = $this->createSuperAdmin();
        $admin = $this->createAdmin();
        $target = User::factory()->create(['email' => 'audited@example.com']);

        AdminAuditLog::create([
            'actor_user_id' => $superAdmin->id,
            'target_user_id' => $target->id,
            'action' => AdminAuditLog::ACTION_SESSION_REVOKED,
            'metadata' => [
                'session_public_id' => '11111111-1111-4111-8111-111111111111',
                'target_ip' => '203.0.113.55',
                'reason' => 'Suspicious session',
            ],
        ]);

        // Regular admin must not receive target_ip or session_public_id
        $adminRes = $this->actingAs($admin)
            ->getJson("/api/admin/users/{$target->id}")
            ->assertOk();

        $adminMeta = $adminRes->json('audit_logs.0.metadata');
        $this->assertArrayNotHasKey('target_ip', $adminMeta);
        $this->assertArrayNotHasKey('session_public_id', $adminMeta);
        $this->assertSame('Suspicious session', $adminMeta['reason'] ?? null);

        // Super Admin retains full audit metadata
        $superRes = $this->actingAs($superAdmin)
            ->getJson("/api/admin/users/{$target->id}")
            ->assertOk();

        $superMeta = $superRes->json('audit_logs.0.metadata');
        $this->assertSame('203.0.113.55', $superMeta['target_ip'] ?? null);
        $this->assertSame('11111111-1111-4111-8111-111111111111', $superMeta['session_public_id'] ?? null);
    }

    public function test_make_super_admin_command_rejects_suspended_user(): void
    {
        $suspended = User::factory()->create(['email' => 'blocked@example.com']);
        $suspended->status = User::STATUS_SUSPENDED;
        $suspended->save();

        $this->artisan('app:make-super-admin', ['email' => 'blocked@example.com'])
            ->assertFailed();

        $this->assertSame(User::ROLE_USER, $suspended->fresh()->role);
    }

    public function test_reset_password_link_uses_configured_frontend_url(): void
    {
        config(['app.frontend_url' => 'https://app.taskflow.test/']);
        $user = User::factory()->create(['email' => 'reset@example.com']);

        $url = call_user_func(
            \Illuminate\Auth\Notifications\ResetPassword::$createUrlCallback,
            $user,
            'sample-token-123'
        );

        $this->assertStringStartsWith('https://app.taskflow.test/reset-password?token=sample-token-123', $url);
        $this->assertStringNotContainsString('localhost:5173', $url);
    }

    public function test_admin_user_activities_date_filter_respects_application_timezone_without_utc_shift(): void
    {
        $admin = $this->createAdmin('tz-admin@taskflow.test');
        $target = User::factory()->create(['email' => 'tz-user@example.com']);

        $log = new ActivityLog([
            'user_id' => $target->id,
            'activity_type' => 'task_created',
        ]);
        $log->created_at = '2026-12-24 20:00:00';
        $log->updated_at = '2026-12-24 20:00:00';
        $log->save();

        $res = $this->actingAs($admin)
            ->getJson("/api/admin/users/{$target->id}/activities?date_from=2026-12-24&date_to=2026-12-24")
            ->assertOk();

        $this->assertCount(1, $res->json('data'));
    }

    public function test_case_insensitive_email_auth_subtask_bounds_and_activity_visit_dedup(): void
    {
        $this->postJson('/api/register', [
            'name' => 'Case Test',
            'email' => 'MixedCase@Example.com',
            'password' => 'Password123!',
            'password_confirmation' => 'Password123!',
        ])->assertCreated();

        // Duplicate mixed-case registration must fail cleanly with 422, not 500
        $this->postJson('/api/register', [
            'name' => 'Case Dup',
            'email' => 'mixedcase@example.com',
            'password' => 'Password123!',
            'password_confirmation' => 'Password123!',
        ])->assertStatus(422);

        $user = User::where('email', 'mixedcase@example.com')->firstOrFail();

        // Subtask sort_order above PostgreSQL int4 max returns 422 validation error
        $todoRes = $this->actingAs($user)
            ->postJson('/api/todos', ['title' => 'Bounds Check', 'priority' => 'medium'])
            ->assertCreated();

        $todoRes->assertJsonPath('todo.subtasks_count', 0);
        $todoId = $todoRes->json('todo.id');

        $this->actingAs($user)
            ->postJson("/api/todos/{$todoId}/subtasks", [
                'title' => 'Overflow Subtask',
                'sort_order' => 3000000000,
            ])
            ->assertStatus(422);

        // Rapid app_visit pings within 15 minutes deduplicate to 1 row
        $this->actingAs($user)->postJson('/api/activity/visit')->assertOk();
        $this->actingAs($user)->postJson('/api/activity/visit')->assertOk();
        $this->assertSame(
            1,
            ActivityLog::where('user_id', $user->id)->where('activity_type', 'app_visit')->count()
        );
    }
}
