<?php

namespace Tests\Feature;

use App\Models\AdminAuditLog;
use App\Models\ContactMessage;
use App\Models\ContactMessageNote;
use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use Tests\TestCase;

class AdminRoleAndFeedbackTest extends TestCase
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

    public function test_provisioning_command_requires_existing_user_confirmation_and_allows_only_one_super_admin(): void
    {
        // Unknown user rejected without creating an account
        $this->artisan('app:make-super-admin missing@example.com')
            ->assertFailed();
        $this->assertDatabaseMissing('users', ['email' => 'missing@example.com']);

        // Existing user promoted after explicit confirmation
        $user = User::factory()->create(['email' => 'founder@taskflow.test']);
        $this->artisan('app:make-super-admin founder@taskflow.test')
            ->expectsConfirmation(
                "Assign permanent Super Admin privileges to {$user->name} (founder@taskflow.test)?",
                'yes'
            )
            ->assertSuccessful();

        $user->refresh();
        $this->assertSame(User::ROLE_SUPER_ADMIN, $user->role);
        $this->assertNotNull($user->role_assigned_at);

        // Second Super Admin rejected
        $second = User::factory()->create(['email' => 'second@taskflow.test']);
        $this->artisan('app:make-super-admin second@taskflow.test')
            ->assertFailed();

        $second->refresh();
        $this->assertSame(User::ROLE_USER, $second->role);
    }

    public function test_database_constraint_and_model_guards_enforce_permanent_single_super_admin(): void
    {
        $superAdmin = $this->createSuperAdmin();
        $secondUser = User::factory()->create(['email' => 'intruder@taskflow.test']);

        // Partial unique index rejects a second super_admin even via raw DB query
        $this->expectException(QueryException::class);
        DB::table('users')
            ->where('id', $secondUser->id)
            ->update(['role' => User::ROLE_SUPER_ADMIN]);
    }

    public function test_super_admin_model_cannot_be_downgraded_or_deleted(): void
    {
        $superAdmin = $this->createSuperAdmin();

        $downgradeBlocked = false;
        try {
            $superAdmin->role = User::ROLE_USER;
            $superAdmin->save();
        } catch (RuntimeException) {
            $downgradeBlocked = true;
        }
        $this->assertTrue($downgradeBlocked);

        $deleteBlocked = false;
        try {
            $superAdmin->delete();
        } catch (RuntimeException) {
            $deleteBlocked = true;
        }
        $this->assertTrue($deleteBlocked);

        $fresh = User::findOrFail($superAdmin->id);
        $this->assertSame(User::ROLE_SUPER_ADMIN, $fresh->role);
    }

    public function test_role_based_access_prevents_normal_users_and_regular_admins_from_privilege_escalation(): void
    {
        $superAdmin = $this->createSuperAdmin();
        $admin = $this->createAdmin();
        $normalUser = User::factory()->create(['email' => 'normal@taskflow.test']);

        // Normal user cannot register with role=super_admin or role=admin (mass-assignment protection)
        $regRes = $this->postJson('/api/register', [
            'name' => 'Self Promoter',
            'email' => 'selfpromote@taskflow.test',
            'password' => 'Password123!',
            'password_confirmation' => 'Password123!',
            'role' => 'super_admin',
        ])->assertCreated();

        $selfPromoter = User::where('email', 'selfpromote@taskflow.test')->firstOrFail();
        $this->assertSame(User::ROLE_USER, $selfPromoter->role);

        // Normal user blocked from Feedback Inbox and Admin Management
        $this->actingAs($normalUser)->getJson('/api/admin/feedback')->assertForbidden();
        $this->actingAs($normalUser)->getJson('/api/admin/feedback/statistics')->assertForbidden();
        $this->actingAs($normalUser)->getJson('/api/admin/administrators')->assertForbidden();
        $this->actingAs($normalUser)->postJson('/api/admin/administrators', [
            'user_id' => $normalUser->id,
        ])->assertForbidden();

        // Regular Admin can access Feedback Inbox, but is blocked from Admin Management
        $this->actingAs($admin)->getJson('/api/admin/feedback')->assertOk();
        $this->actingAs($admin)->getJson('/api/admin/administrators')->assertForbidden();
        $this->actingAs($admin)->getJson('/api/admin/administrators/eligible-users')->assertForbidden();
        $this->actingAs($admin)->postJson('/api/admin/administrators', [
            'user_id' => $normalUser->id,
        ])->assertForbidden();
        $this->actingAs($admin)->deleteJson("/api/admin/administrators/{$superAdmin->id}")->assertForbidden();
        $this->actingAs($admin)->deleteJson("/api/admin/administrators/{$admin->id}")->assertForbidden();

        // Super Admin cannot delete or demote themselves via API
        $this->actingAs($superAdmin)->deleteJson("/api/admin/administrators/{$superAdmin->id}")->assertForbidden();
        $superAdmin->refresh();
        $this->assertSame(User::ROLE_SUPER_ADMIN, $superAdmin->role);
    }

    public function test_super_admin_admin_lifecycle_preserves_user_data_and_records_audit_logs(): void
    {
        $superAdmin = $this->createSuperAdmin();
        $candidate = User::factory()->create([
            'name' => 'Eligible Member',
            'email' => 'eligible@taskflow.test',
        ]);

        // Give the user a task & contact submission to prove revocation keeps user data intact
        $todo = $candidate->todos()->create([
            'title' => 'Important User Task',
            'priority' => 'high',
        ]);
        $msg = new ContactMessage([
            'category' => 'feedback',
            'subject' => 'Preserved Feedback',
            'message' => 'This feedback must survive admin promotion and revocation.',
        ]);
        $msg->user_id = $candidate->id;
        $msg->status = ContactMessage::STATUS_NEW;
        $msg->save();

        // Search eligible users excludes Super Admin and existing Admins
        $eligibleRes = $this->actingAs($superAdmin)
            ->getJson('/api/admin/administrators/eligible-users')
            ->assertOk();
        $eligibleIds = collect($eligibleRes->json('users'))->pluck('id')->all();
        $this->assertContains($candidate->id, $eligibleIds);
        $this->assertNotContains($superAdmin->id, $eligibleIds);

        // Promote to Admin
        $this->actingAs($superAdmin)
            ->postJson('/api/admin/administrators', ['user_id' => $candidate->id])
            ->assertCreated()
            ->assertJsonPath('admin.role', User::ROLE_ADMIN);

        $candidate->refresh();
        $this->assertSame(User::ROLE_ADMIN, $candidate->role);

        // Duplicate promotion is rejected safely
        $this->actingAs($superAdmin)
            ->postJson('/api/admin/administrators', ['user_id' => $candidate->id])
            ->assertStatus(422);

        // Audit entry recorded for admin_granted
        $this->assertDatabaseHas('admin_audit_logs', [
            'actor_user_id' => $superAdmin->id,
            'target_user_id' => $candidate->id,
            'action' => AdminAuditLog::ACTION_ADMIN_GRANTED,
        ]);

        // Promoted user can access Feedback Inbox
        $this->actingAs($candidate)->getJson('/api/admin/feedback')->assertOk();

        // Super Admin revokes Admin access -> role returns to user, account & data preserved
        $this->actingAs($superAdmin)
            ->deleteJson("/api/admin/administrators/{$candidate->id}")
            ->assertOk()
            ->assertJsonPath('user.role', User::ROLE_USER);

        $candidate->refresh();
        $this->assertSame(User::ROLE_USER, $candidate->role);
        $this->assertNull($candidate->role_assigned_at);
        $this->assertDatabaseHas('todos', ['id' => $todo->id, 'user_id' => $candidate->id]);
        $this->assertDatabaseHas('contact_messages', ['id' => $msg->id, 'user_id' => $candidate->id]);
        $this->assertDatabaseHas('admin_audit_logs', [
            'actor_user_id' => $superAdmin->id,
            'target_user_id' => $candidate->id,
            'action' => AdminAuditLog::ACTION_ADMIN_REVOKED,
        ]);

        // Demoted user immediately loses access to administrative APIs (403)
        $this->actingAs($candidate)->getJson('/api/admin/feedback')->assertForbidden();
        $this->actingAs($candidate)->getJson('/api/user')->assertOk()->assertJsonPath('user.role', User::ROLE_USER);
    }

    public function test_feedback_inbox_search_filters_pagination_status_and_private_notes(): void
    {
        $superAdmin = $this->createSuperAdmin();
        $admin = $this->createAdmin();
        $submitter1 = User::factory()->create(['name' => 'Alice Tester', 'email' => 'alice@taskflow.test']);
        $submitter2 = User::factory()->create(['name' => 'Bob Writer', 'email' => 'bob@taskflow.test']);

        for ($i = 1; $i <= 21; $i++) {
            $m = new ContactMessage([
                'category' => 'general',
                'subject' => "General Inquiry #{$i}",
                'message' => "General message content number {$i}.",
            ]);
            $m->user_id = $submitter1->id;
            $m->status = ContactMessage::STATUS_NEW;
            $m->save();
        }

        $bugMsg = new ContactMessage([
            'category' => 'bug',
            'subject' => 'Calendar Crash on Safari',
            'message' => 'Opening the overflow modal shows an alignment issue.',
        ]);
        $bugMsg->user_id = $submitter2->id;
        $bugMsg->status = ContactMessage::STATUS_NEW;
        $bugMsg->save();

        // Stats match PostgreSQL counts
        $this->actingAs($admin)
            ->getJson('/api/admin/feedback/statistics')
            ->assertOk()
            ->assertJsonPath('total', 22)
            ->assertJsonPath('new', 22)
            ->assertJsonPath('in_progress', 0)
            ->assertJsonPath('resolved', 0);

        // Server-side pagination returns 20 per page
        $this->actingAs($admin)
            ->getJson('/api/admin/feedback?per_page=20&page=1')
            ->assertOk()
            ->assertJsonCount(20, 'data')
            ->assertJsonPath('meta.total', 22)
            ->assertJsonPath('meta.last_page', 2);

        // Search by submitter name / subject & category filter
        $this->actingAs($superAdmin)
            ->getJson('/api/admin/feedback?search=Bob&category=bug')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $bugMsg->id)
            ->assertJsonPath('data.0.user.email', 'bob@taskflow.test');

        // Admin updates status and adds private note
        $this->actingAs($admin)
            ->patchJson("/api/admin/feedback/{$bugMsg->id}/status", ['status' => 'in_progress'])
            ->assertOk()
            ->assertJsonPath('submission.status', 'in_progress');

        $this->actingAs($admin)
            ->postJson("/api/admin/feedback/{$bugMsg->id}/notes", [
                'note' => 'Reproduced internally, assigning to frontend backlog.',
            ])
            ->assertCreated()
            ->assertJsonPath('note.admin_user.id', $admin->id);

        // Normal user (even the submitter) cannot access details or private notes
        $this->actingAs($submitter2)->getJson("/api/admin/feedback/{$bugMsg->id}")->assertForbidden();
        $this->actingAs($submitter2)->getJson("/api/admin/feedback/{$bugMsg->id}/notes")->assertForbidden();
        $this->actingAs($submitter2)->postJson("/api/admin/feedback/{$bugMsg->id}/notes", [
            'note' => 'Trying to inject a note.',
        ])->assertForbidden();

        // Status change preserves notes
        $this->actingAs($superAdmin)
            ->patchJson("/api/admin/feedback/{$bugMsg->id}/status", ['status' => 'resolved'])
            ->assertOk()
            ->assertJsonCount(1, 'submission.notes');

        $this->assertDatabaseHas('contact_message_notes', [
            'contact_message_id' => $bugMsg->id,
            'admin_user_id' => $admin->id,
        ]);
    }
}
