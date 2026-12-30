<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\AdminAuditLog;
use App\Models\ContactMessageNote;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class AdminOverviewTest extends TestCase
{
    use RefreshDatabase;

    private function createSuperAdmin(string $email = 'super@taskflow.test'): User
    {
        $user = User::factory()->create([
            'name' => 'Super Owner',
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
            'name' => 'Regular Admin',
            'email' => $email,
        ]);
        $user->role = User::ROLE_ADMIN;
        $user->role_assigned_at = now();
        $user->save();

        return $user;
    }

    private function insertActivityAt(User $user, string $type, Carbon $timestamp, ?int $todoId = null): ActivityLog
    {
        $log = new ActivityLog([
            'user_id' => $user->id,
            'todo_id' => $todoId,
            'activity_type' => $type,
        ]);
        $log->created_at = $timestamp->copy();
        $log->updated_at = $timestamp->copy();
        $log->save();

        return $log;
    }

    public function test_overview_endpoint_requires_admin_or_super_admin_role(): void
    {
        $normalUser = User::factory()->create();
        $admin = $this->createAdmin();
        $superAdmin = $this->createSuperAdmin();

        $this->getJson('/api/admin/overview')->assertUnauthorized();

        $this->actingAs($normalUser)
            ->getJson('/api/admin/overview')
            ->assertForbidden();

        $this->actingAs($admin)
            ->getJson('/api/admin/overview')
            ->assertOk();

        $this->actingAs($superAdmin)
            ->getJson('/api/admin/overview')
            ->assertOk();
    }

    public function test_overview_calculates_real_stats_active_users_chart_and_date_ranges(): void
    {
        Carbon::setTestNow(Carbon::create(2026, 12, 22, 15, 0, 0, 'Asia/Kolkata'));

        try {
            $superAdmin = $this->createSuperAdmin();
            $admin = $this->createAdmin();

            $recentActiveUser = User::factory()->create(['name' => 'Recent Active', 'email' => 'u1@example.com']);
            $monthActiveUser = User::factory()->create(['name' => 'Month Active', 'email' => 'u2@example.com']);
            $olderActiveUser = User::factory()->create(['name' => 'Older Active', 'email' => 'u3@example.com']);
            $suspendedUser = User::factory()->create(['name' => 'Suspended Member', 'email' => 'u4@example.com']);
            $suspendedUser->status = User::STATUS_SUSPENDED;
            $suspendedUser->suspended_at = now();
            $suspendedUser->suspension_reason = 'Review';
            $suspendedUser->save();

            // Admin activity must NOT count toward active normal users
            $this->insertActivityAt($admin, 'app_visit', now()->subHours(2));
            $this->insertActivityAt($superAdmin, 'task_created', now()->subDays(1));

            // Normal user activities in 7d, 30d, and >30d windows
            $this->insertActivityAt($recentActiveUser, 'app_visit', now()->subDays(2));
            $this->insertActivityAt($recentActiveUser, 'task_completed', now());
            $this->insertActivityAt($monthActiveUser, 'focus_completed', now()->subDays(15));
            $this->insertActivityAt($olderActiveUser, 'task_created', now()->subDays(45));

            // Contact & Feedback across ranges + statuses
            $fNew7d = $recentActiveUser->contactMessages()->create([
                'category' => 'bug',
                'subject' => 'Recent New Bug',
                'message' => 'Description inside recent feedback.',
                'status' => 'new',
            ]);
            ContactMessageNote::unguard();
            $note = new ContactMessageNote(['note' => 'TOP SECRET ADMIN INTERNAL NOTE']);
            $note->contact_message_id = $fNew7d->id;
            $note->admin_user_id = $admin->id;
            $note->save();
            ContactMessageNote::reguard();

            $fNew20d = $monthActiveUser->contactMessages()->create([
                'category' => 'feature',
                'subject' => 'Twenty Days Ago Idea',
                'message' => 'Feature idea submitted 20 days ago.',
                'status' => 'new',
            ]);
            $fNew20d->timestamps = false;
            $fNew20d->created_at = now()->subDays(20);
            $fNew20d->updated_at = now()->subDays(20);
            $fNew20d->save();

            $fOld = $olderActiveUser->contactMessages()->create([
                'category' => 'general',
                'subject' => 'Old Feedback',
                'message' => 'Feedback from 45 days ago.',
                'status' => 'new',
            ]);
            $fOld->timestamps = false;
            $fOld->created_at = now()->subDays(45);
            $fOld->updated_at = now()->subDays(45);
            $fOld->save();

            $fResolved = $recentActiveUser->contactMessages()->create([
                'category' => 'feedback',
                'subject' => 'Resolved Note',
                'message' => 'Already handled item.',
            ]);
            $fResolved->status = 'resolved';
            $fResolved->save();

            // Range: 7d (default)
            $res7d = $this->actingAs($admin)
                ->getJson('/api/admin/overview?range=7d')
                ->assertOk();

            $res7d->assertJsonPath('stats.total_users', 4);
            $res7d->assertJsonPath('stats.active_users', 1); // only recentActiveUser (admins excluded)
            $res7d->assertJsonPath('stats.new_feedback', 1); // only fNew7d
            $res7d->assertJsonPath('stats.suspended_users', 1);
            $res7d->assertJsonPath('stats.total_admins', 2);
            $res7d->assertJsonPath('activity_chart.days_count', 7);
            $this->assertCount(7, $res7d->json('activity_chart.series'));

            // Zero-activity days included properly in 7d series
            $todayPoint = collect($res7d->json('activity_chart.series'))->firstWhere('date', '2026-12-22');
            $emptyPoint = collect($res7d->json('activity_chart.series'))->firstWhere('date', '2026-12-18');
            $this->assertSame(2, $todayPoint['total']);
            $this->assertSame(1, $todayPoint['tasks']);
            $this->assertSame(1, $todayPoint['visits']);
            $this->assertSame(0, $emptyPoint['total']);

            // Range: 30d
            $res30d = $this->actingAs($admin)
                ->getJson('/api/admin/overview?range=30d&chart_range=30d')
                ->assertOk();
            $res30d->assertJsonPath('stats.total_users', 4);
            $res30d->assertJsonPath('stats.active_users', 2); // recentActiveUser + monthActiveUser
            $res30d->assertJsonPath('stats.new_feedback', 2); // fNew7d + fNew20d
            $res30d->assertJsonPath('stats.suspended_users', 1);
            $res30d->assertJsonPath('activity_chart.days_count', 30);
            $this->assertCount(30, $res30d->json('activity_chart.series'));

            // Range: all
            $resAll = $this->actingAs($admin)
                ->getJson('/api/admin/overview?range=all')
                ->assertOk();
            $resAll->assertJsonPath('stats.total_users', 4);
            $resAll->assertJsonPath('stats.active_users', 3); // recent + month + older
            $resAll->assertJsonPath('stats.new_feedback', 3);
            $resAll->assertJsonPath('stats.suspended_users', 1);

            // Private internal admin notes must never leak in recent feedback summary
            $this->assertStringNotContainsString('TOP SECRET ADMIN INTERNAL NOTE', $res7d->getContent());
        } finally {
            Carbon::setTestNow();
        }
    }

    public function test_recent_lists_audit_privacy_and_query_efficiency(): void
    {
        $superAdmin = $this->createSuperAdmin();
        $users = User::factory()->count(6)->create();
        $victim = $users[0];

        $privateTodo = $users[1]->todos()->create([
            'title' => 'CONFIDENTIAL_PRIVATE_TODO_TITLE',
            'description' => 'CONFIDENTIAL_PRIVATE_DESCRIPTION',
            'priority' => 'high',
            'category' => 'work',
        ]);

        ActivityLog::create([
            'user_id' => $users[1]->id,
            'todo_id' => $privateTodo->id,
            'activity_type' => 'task_created',
        ]);

        // Add 6 feedback submissions -> overview should return latest 5
        for ($i = 1; $i <= 6; $i++) {
            $users[2]->contactMessages()->create([
                'category' => 'feedback',
                'subject' => "Subject {$i}",
                'message' => "Message body {$i}.",
                'status' => 'new',
            ]);
        }

        // Empty audit logs case first
        $emptyAuditRes = $this->actingAs($superAdmin)
            ->getJson('/api/admin/overview')
            ->assertOk();
        $this->assertCount(5, $emptyAuditRes->json('recent_registrations'));
        $this->assertCount(5, $emptyAuditRes->json('recent_feedback'));
        $this->assertCount(0, $emptyAuditRes->json('recent_admin_actions'));

        // Passwords and private todo title/description must never appear
        $payloadText = $emptyAuditRes->getContent();
        $this->assertStringNotContainsString('CONFIDENTIAL_PRIVATE_TODO_TITLE', $payloadText);
        $this->assertStringNotContainsString('CONFIDENTIAL_PRIVATE_DESCRIPTION', $payloadText);
        $this->assertArrayNotHasKey('password', $emptyAuditRes->json('recent_registrations.0'));

        // Add admin audit entries (including permanent deletion with sensitive metadata in DB)
        AdminAuditLog::create([
            'actor_user_id' => $superAdmin->id,
            'target_user_id' => null,
            'action' => AdminAuditLog::ACTION_USER_PERMANENTLY_DELETED,
            'metadata' => [
                'deleted_user_id' => $victim->id,
                'deleted_role' => 'user',
                'account_label' => 'User #' . $victim->id,
                'email_hash' => 'sensitive_hash_should_not_be_exposed',
            ],
        ]);

        DB::flushQueryLog();
        DB::enableQueryLog();

        $withAuditRes = $this->actingAs($superAdmin)
            ->getJson('/api/admin/overview')
            ->assertOk();

        $queryCount = count(DB::getQueryLog());
        DB::disableQueryLog();

        $this->assertLessThanOrEqual(20, $queryCount);
        $this->assertCount(1, $withAuditRes->json('recent_admin_actions'));
        $this->assertSame('User Permanently Deleted', $withAuditRes->json('recent_admin_actions.0.action_label'));
        $this->assertSame('User #' . $victim->id, $withAuditRes->json('recent_admin_actions.0.target_label'));
        $this->assertStringNotContainsString('sensitive_hash_should_not_be_exposed', $withAuditRes->getContent());
    }
}
