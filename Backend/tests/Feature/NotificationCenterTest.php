<?php

namespace Tests\Feature;

use App\Mail\TodoReminderMail;
use App\Models\FocusSession;
use App\Models\User;
use App\Models\UserNotification;
use App\Services\NotificationService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class NotificationCenterTest extends TestCase
{
    use RefreshDatabase;

    public function test_unauthenticated_users_cannot_access_notification_endpoints(): void
    {
        $this->getJson('/api/notifications')->assertUnauthorized();
        $this->getJson('/api/notifications/unread-count')->assertUnauthorized();
        $this->postJson('/api/notifications/mark-all-seen')->assertUnauthorized();
        $this->postJson('/api/notifications/mark-all-read')->assertUnauthorized();
        $this->deleteJson('/api/notifications/clear-read')->assertUnauthorized();
        $this->patchJson('/api/notifications/1/read')->assertUnauthorized();
        $this->patchJson('/api/notifications/1/unread')->assertUnauthorized();
        $this->deleteJson('/api/notifications/1')->assertUnauthorized();
    }

    public function test_notifications_crud_filters_pagination_and_isolation(): void
    {
        $owner = User::factory()->create(['email' => 'notify-owner@example.com']);
        $other = User::factory()->create(['email' => 'notify-other@example.com']);

        $service = app(NotificationService::class);

        // Create 25 notifications for owner across categories
        for ($i = 1; $i <= 22; $i++) {
            $service->createOnce(
                $owner->id,
                UserNotification::TYPE_REMINDER,
                "Reminder {$i}",
                "Reminder message {$i}",
                ['todo_id' => $i, 'route' => "/tasks/{$i}"],
                "test:reminder:{$i}"
            );
        }

        $service->createOnce(
            $owner->id,
            UserNotification::TYPE_OVERDUE,
            'Overdue Item',
            'Overdue message',
            ['route' => '/tasks/99'],
            'test:overdue:99'
        );

        $service->createOnce(
            $owner->id,
            UserNotification::TYPE_FOCUS,
            'Focus Done',
            'Focus completed',
            ['route' => '/focus'],
            'test:focus:1'
        );

        $service->createOnce(
            $other->id,
            UserNotification::TYPE_SYSTEM,
            'Other User Notification',
            'Must stay isolated',
            [],
            'test:other:1'
        );

        // Unread count
        $this->actingAs($owner)
            ->getJson('/api/notifications/unread-count')
            ->assertOk()
            ->assertJsonPath('unread_count', 24);

        // Server-side pagination (20 per page)
        $page1 = $this->actingAs($owner)->getJson('/api/notifications?per_page=20&page=1');
        $page1->assertOk()
            ->assertJsonCount(20, 'data')
            ->assertJsonPath('meta.total', 24)
            ->assertJsonPath('meta.last_page', 2)
            ->assertJsonPath('unread_count', 24);

        $page2 = $this->actingAs($owner)->getJson('/api/notifications?per_page=20&page=2');
        $page2->assertOk()
            ->assertJsonCount(4, 'data');

        // Category filter
        $this->actingAs($owner)
            ->getJson('/api/notifications?type=focus')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.title', 'Focus Done');

        // Mark single notification as read & unread
        $focusNotification = UserNotification::where('user_id', $owner->id)
            ->where('type', UserNotification::TYPE_FOCUS)
            ->firstOrFail();

        $this->actingAs($owner)
            ->patchJson("/api/notifications/{$focusNotification->id}/read")
            ->assertOk()
            ->assertJsonPath('unread_count', 23)
            ->assertJsonPath('notification.is_read', true);

        // Read filter shows only 1
        $this->actingAs($owner)
            ->getJson('/api/notifications?status=read')
            ->assertOk()
            ->assertJsonCount(1, 'data');

        // Unread filter shows 23 total
        $this->actingAs($owner)
            ->getJson('/api/notifications?status=unread')
            ->assertOk()
            ->assertJsonPath('meta.total', 23);

        // Mark unread again
        $this->actingAs($owner)
            ->patchJson("/api/notifications/{$focusNotification->id}/unread")
            ->assertOk()
            ->assertJsonPath('unread_count', 24)
            ->assertJsonPath('notification.is_read', false);

        // Mark single as read and clear read
        $this->actingAs($owner)
            ->patchJson("/api/notifications/{$focusNotification->id}/read")
            ->assertOk();

        $this->actingAs($owner)
            ->deleteJson('/api/notifications/clear-read')
            ->assertOk()
            ->assertJsonPath('deleted_count', 1)
            ->assertJsonPath('unread_count', 23);

        $this->assertDatabaseMissing('notifications', ['id' => $focusNotification->id]);

        // Mark all as read
        $this->actingAs($owner)
            ->postJson('/api/notifications/mark-all-read')
            ->assertOk()
            ->assertJsonPath('unread_count', 0);

        // Other user isolation
        $otherNotification = UserNotification::where('user_id', $other->id)->firstOrFail();
        $this->actingAs($owner)->patchJson("/api/notifications/{$otherNotification->id}/read")->assertNotFound();
        $this->actingAs($owner)->deleteJson("/api/notifications/{$otherNotification->id}")->assertNotFound();

        // Owner can delete their own notification
        $ownId = UserNotification::where('user_id', $owner->id)->firstOrFail()->id;
        $this->actingAs($owner)
            ->deleteJson("/api/notifications/{$ownId}")
            ->assertOk()
            ->assertJsonPath('deleted_id', $ownId);
    }

    public function test_reminder_command_creates_idempotent_notification_and_preserves_email_and_soft_deletes(): void
    {
        Mail::fake();
        $user = User::factory()->create(['email' => 'remind-user@example.com']);

        $activeTodo = $user->todos()->create([
            'title' => 'Send Proposal',
            'due_date' => today()->toDateString(),
            'reminder_time' => '00:01',
            'is_completed' => false,
        ]);

        $trashedTodo = $user->todos()->create([
            'title' => 'Deleted Reminder Task',
            'due_date' => today()->toDateString(),
            'reminder_time' => '00:01',
            'is_completed' => false,
        ]);
        $trashedTodo->delete();

        $this->artisan('app:send-todo-reminders')->assertSuccessful();
        $this->artisan('app:send-todo-reminders')->assertSuccessful();

        Mail::assertSent(TodoReminderMail::class, 1);

        $this->assertDatabaseCount('notifications', 1);
        $notification = UserNotification::firstOrFail();
        $this->assertSame($activeTodo->id, $notification->data['todo_id']);
        $this->assertSame(UserNotification::TYPE_REMINDER, $notification->type);
        $this->assertSame("/tasks/{$activeTodo->id}", $notification->data['route']);
    }

    public function test_deadline_command_creates_overdue_and_upcoming_once_and_skips_completed_and_trashed(): void
    {
        $user = User::factory()->create(['email' => 'deadline-user@example.com']);

        $overdueTodo = $user->todos()->create([
            'title' => 'Past Due Task',
            'due_date' => today('Asia/Kolkata')->subDays(2)->toDateString(),
            'is_completed' => false,
        ]);

        $dueTodayTodo = $user->todos()->create([
            'title' => 'Today Task',
            'due_date' => today('Asia/Kolkata')->toDateString(),
            'is_completed' => false,
        ]);

        $upcomingTodo = $user->todos()->create([
            'title' => 'Tomorrow Task',
            'due_date' => today('Asia/Kolkata')->addDay()->toDateString(),
            'is_completed' => false,
        ]);

        $user->todos()->create([
            'title' => 'Completed Overdue',
            'due_date' => today('Asia/Kolkata')->subDay()->toDateString(),
            'is_completed' => true,
            'completed_at' => now(),
        ]);

        $trashedOverdue = $user->todos()->create([
            'title' => 'Trashed Overdue',
            'due_date' => today('Asia/Kolkata')->subDay()->toDateString(),
            'is_completed' => false,
        ]);
        $trashedOverdue->delete();

        // Execute twice — must remain strictly idempotent
        $this->artisan('app:check-task-deadlines')->assertSuccessful();
        $this->artisan('app:check-task-deadlines')->assertSuccessful();

        $this->assertDatabaseCount('notifications', 3);

        $this->assertDatabaseHas('notifications', [
            'user_id' => $user->id,
            'type' => UserNotification::TYPE_OVERDUE,
            'title' => 'Task Overdue',
            'event_key' => "overdue:{$overdueTodo->id}:" . today('Asia/Kolkata')->subDays(2)->toDateString(),
        ]);

        $this->assertDatabaseHas('notifications', [
            'user_id' => $user->id,
            'type' => UserNotification::TYPE_UPCOMING,
            'title' => 'Task Due Today',
            'event_key' => "due_today:{$dueTodayTodo->id}:" . today('Asia/Kolkata')->toDateString(),
        ]);

        $this->assertDatabaseHas('notifications', [
            'user_id' => $user->id,
            'type' => UserNotification::TYPE_UPCOMING,
            'title' => 'Upcoming Deadline',
            'event_key' => "upcoming:{$upcomingTodo->id}:" . today('Asia/Kolkata')->addDay()->toDateString(),
        ]);
    }

    public function test_task_completion_trash_restore_and_focus_events_generate_notifications(): void
    {
        $user = User::factory()->create(['email' => 'events-user@example.com']);
        $todo = $user->todos()->create([
            'title' => 'Finish Report',
            'priority' => 'high',
            'is_completed' => false,
        ]);

        // Routine edit (title only) must NOT create a task_update notification
        $this->actingAs($user)
            ->putJson("/api/todos/{$todo->id}", [
                'title' => 'Finish Quarterly Report',
            ])
            ->assertOk();

        $this->assertDatabaseCount('notifications', 0);

        // Start a 1-min focus session and end it early after 20s -> interrupted notification
        $startRes = $this->actingAs($user)
            ->postJson('/api/focus/start', [
                'session_type' => FocusSession::TYPE_FOCUS,
                'duration_minutes' => 25,
                'todo_id' => $todo->id,
            ])
            ->assertCreated();

        $sessionId = $startRes->json('session.id');
        FocusSession::whereKey($sessionId)->update([
            'started_at' => now()->subSeconds(20),
            'last_resumed_at' => now()->subSeconds(20),
        ]);

        $this->actingAs($user)
            ->patchJson("/api/focus/{$sessionId}/end")
            ->assertOk();

        $this->assertDatabaseHas('notifications', [
            'user_id' => $user->id,
            'type' => UserNotification::TYPE_FOCUS,
            'title' => 'Focus Session Interrupted',
        ]);

        // Start a focus session and let it expire -> completed notification on reconcile
        $startRes2 = $this->actingAs($user)
            ->postJson('/api/focus/start', [
                'session_type' => FocusSession::TYPE_FOCUS,
                'duration_minutes' => 1,
                'todo_id' => $todo->id,
            ])
            ->assertCreated();

        $sessionId2 = $startRes2->json('session.id');
        FocusSession::whereKey($sessionId2)->update([
            'started_at' => now()->subSeconds(120),
            'last_resumed_at' => now()->subSeconds(120),
        ]);

        $this->actingAs($user)->getJson('/api/focus/active')->assertOk();

        $this->assertDatabaseHas('notifications', [
            'user_id' => $user->id,
            'type' => UserNotification::TYPE_FOCUS,
            'title' => 'Focus Session Completed',
        ]);

        // Complete task -> notification created
        $this->actingAs($user)
            ->putJson("/api/todos/{$todo->id}", [
                'title' => 'Finish Quarterly Report',
                'is_completed' => true,
            ])
            ->assertOk();

        $this->assertDatabaseHas('notifications', [
            'user_id' => $user->id,
            'type' => UserNotification::TYPE_TASK_UPDATE,
            'title' => 'Task Completed',
        ]);

        // Soft delete keeps notification history & reports related_task_status = 'trashed'
        $this->actingAs($user)->deleteJson("/api/todos/{$todo->id}")->assertOk();

        $listWhileTrashed = $this->actingAs($user)->getJson('/api/notifications?type=task_update');
        $listWhileTrashed->assertOk()
            ->assertJsonPath('data.0.related_task_status', 'trashed');

        // Restore creates a Task Restored notification and sets related_task_status back to active
        $this->actingAs($user)->postJson("/api/trash/{$todo->id}/restore")->assertOk();

        $this->assertDatabaseHas('notifications', [
            'user_id' => $user->id,
            'type' => UserNotification::TYPE_TASK_UPDATE,
            'title' => 'Task Restored',
        ]);

        $listAfterRestore = $this->actingAs($user)->getJson('/api/notifications?type=task_update');
        $listAfterRestore->assertOk()
            ->assertJsonPath('data.0.related_task_status', 'active');
    }

    public function test_immediate_deadline_notifications_on_task_creation_and_scheduler_deduplication(): void
    {
        $user = User::factory()->create(['email' => 'create-deadline@example.com']);
        $yesterday = today('Asia/Kolkata')->subDay()->toDateString();
        $fiveDaysAgo = today('Asia/Kolkata')->subDays(5)->toDateString();
        $today = today('Asia/Kolkata')->toDateString();
        $tomorrow = today('Asia/Kolkata')->addDay()->toDateString();
        $nextWeek = today('Asia/Kolkata')->addDays(7)->toDateString();

        // 1. Yesterday -> Overdue
        $resYesterday = $this->actingAs($user)->postJson('/api/todos', [
            'title' => 'Yesterday Task',
            'due_date' => $yesterday,
        ])->assertCreated();
        $idYesterday = $resYesterday->json('todo.id');

        // 2. Past date several days ago -> Overdue
        $resPast = $this->actingAs($user)->postJson('/api/todos', [
            'title' => 'Older Overdue Task',
            'due_date' => $fiveDaysAgo,
        ])->assertCreated();
        $idPast = $resPast->json('todo.id');

        // 3. Today -> Task Due Today (upcoming)
        $resToday = $this->actingAs($user)->postJson('/api/todos', [
            'title' => 'Submit Tax Form',
            'due_date' => $today,
        ])->assertCreated();
        $idToday = $resToday->json('todo.id');

        // 4. Tomorrow -> Upcoming Deadline (upcoming)
        $resTomorrow = $this->actingAs($user)->postJson('/api/todos', [
            'title' => 'Prepare Slides',
            'due_date' => $tomorrow,
        ])->assertCreated();
        $idTomorrow = $resTomorrow->json('todo.id');

        // 5. Future beyond tomorrow -> No immediate deadline notification
        $this->actingAs($user)->postJson('/api/todos', [
            'title' => 'Next Week Task',
            'due_date' => $nextWeek,
        ])->assertCreated();

        // 6. No due date -> No deadline notification
        $this->actingAs($user)->postJson('/api/todos', [
            'title' => 'Undated Task',
        ])->assertCreated();

        $this->assertDatabaseCount('notifications', 4);

        $this->assertDatabaseHas('notifications', [
            'user_id' => $user->id,
            'type' => UserNotification::TYPE_OVERDUE,
            'title' => 'Task Overdue',
            'message' => 'Yesterday Task is overdue. Please review and complete it.',
            'event_key' => "overdue:{$idYesterday}:{$yesterday}",
            'seen_at' => null,
            'read_at' => null,
        ]);

        $this->assertDatabaseHas('notifications', [
            'user_id' => $user->id,
            'type' => UserNotification::TYPE_OVERDUE,
            'event_key' => "overdue:{$idPast}:{$fiveDaysAgo}",
        ]);

        $this->assertDatabaseHas('notifications', [
            'user_id' => $user->id,
            'type' => UserNotification::TYPE_UPCOMING,
            'title' => 'Task Due Today',
            'message' => "Submit Tax Form is scheduled for today. Don't forget to complete it!",
            'event_key' => "due_today:{$idToday}:{$today}",
            'seen_at' => null,
            'read_at' => null,
        ]);

        $this->assertDatabaseHas('notifications', [
            'user_id' => $user->id,
            'type' => UserNotification::TYPE_UPCOMING,
            'title' => 'Upcoming Deadline',
            'message' => 'Prepare Slides is due tomorrow. Make sure you are prepared!',
            'event_key' => "upcoming:{$idTomorrow}:{$tomorrow}",
            'seen_at' => null,
            'read_at' => null,
        ]);

        // Scheduler backup runs -> zero duplicates created
        $this->artisan('app:check-task-deadlines')->assertSuccessful();
        $this->artisan('app:check-task-deadlines')->assertSuccessful();
        $this->assertDatabaseCount('notifications', 4);
    }

    public function test_immediate_deadline_notifications_on_due_date_updates_and_non_duplication(): void
    {
        $user = User::factory()->create(['email' => 'update-deadline@example.com']);
        $yesterday = today('Asia/Kolkata')->subDay()->toDateString();
        $twoDaysAgo = today('Asia/Kolkata')->subDays(2)->toDateString();
        $today = today('Asia/Kolkata')->toDateString();
        $tomorrow = today('Asia/Kolkata')->addDay()->toDateString();
        $future = today('Asia/Kolkata')->addDays(5)->toDateString();

        // Start with a future date (> tomorrow) so zero initial notifications exist
        $createRes = $this->actingAs($user)->postJson('/api/todos', [
            'title' => 'Transition Task',
            'due_date' => $future,
        ])->assertCreated();
        $todoId = $createRes->json('todo.id');
        $this->assertDatabaseCount('notifications', 0);

        // Future -> Tomorrow => Upcoming Deadline
        $this->actingAs($user)->putJson("/api/todos/{$todoId}", [
            'title' => 'Transition Task',
            'due_date' => $tomorrow,
        ])->assertOk();
        $this->assertDatabaseCount('notifications', 1);
        $this->assertDatabaseHas('notifications', [
            'event_key' => "upcoming:{$todoId}:{$tomorrow}",
        ]);

        // Tomorrow -> Yesterday => Task Overdue
        $this->actingAs($user)->putJson("/api/todos/{$todoId}", [
            'title' => 'Transition Task',
            'due_date' => $yesterday,
        ])->assertOk();
        $this->assertDatabaseCount('notifications', 2);
        $this->assertDatabaseHas('notifications', [
            'event_key' => "overdue:{$todoId}:{$yesterday}",
        ]);

        // Yesterday -> Today => Task Due Today
        $this->actingAs($user)->putJson("/api/todos/{$todoId}", [
            'title' => 'Transition Task',
            'due_date' => $today,
        ])->assertOk();
        $this->assertDatabaseCount('notifications', 3);
        $this->assertDatabaseHas('notifications', [
            'event_key' => "due_today:{$todoId}:{$today}",
        ]);

        // Today -> Another past date => Overdue
        $this->actingAs($user)->putJson("/api/todos/{$todoId}", [
            'title' => 'Transition Task',
            'due_date' => $twoDaysAgo,
        ])->assertOk();
        $this->assertDatabaseCount('notifications', 4);
        $this->assertDatabaseHas('notifications', [
            'event_key' => "overdue:{$todoId}:{$twoDaysAgo}",
        ]);

        // Past -> Tomorrow => Upcoming Deadline
        $this->actingAs($user)->putJson("/api/todos/{$todoId}", [
            'title' => 'Transition Task',
            'due_date' => $tomorrow,
        ])->assertOk();
        $this->assertDatabaseCount('notifications', 4); // already had upcoming:{$todoId}:{$tomorrow} from step 1 — zero duplicate!

        // Editing title, description, priority without changing due_date => NO new notification
        $this->actingAs($user)->putJson("/api/todos/{$todoId}", [
            'title' => 'Updated Title',
            'description' => 'Updated description',
            'priority' => 'high',
            'due_date' => $tomorrow,
        ])->assertOk();
        $this->assertDatabaseCount('notifications', 4);

        // Future task -> another future date (> tomorrow) => NO deadline notification
        $futureRes = $this->actingAs($user)->postJson('/api/todos', [
            'title' => 'Far Task',
            'due_date' => $future,
        ])->assertCreated();
        $farId = $futureRes->json('todo.id');

        $this->actingAs($user)->putJson("/api/todos/{$farId}", [
            'title' => 'Far Task',
            'due_date' => today('Asia/Kolkata')->addDays(9)->toDateString(),
        ])->assertOk();
        $this->assertDatabaseCount('notifications', 4);

        // Completed task edited to yesterday => NO deadline notification
        $completedTodo = $user->todos()->create([
            'title' => 'Done Task',
            'due_date' => $future,
            'is_completed' => true,
            'completed_at' => now(),
        ]);
        $this->actingAs($user)->putJson("/api/todos/{$completedTodo->id}", [
            'title' => 'Done Task',
            'due_date' => $yesterday,
        ])->assertOk();
        $this->assertDatabaseCount('notifications', 4);
    }

    public function test_seen_at_lifecycle_clears_bell_badge_without_marking_notifications_read(): void
    {
        $user = User::factory()->create(['email' => 'seen-lifecycle@example.com']);
        $today = today('Asia/Kolkata')->toDateString();

        $this->actingAs($user)->postJson('/api/todos', [
            'title' => 'Seen Check Task',
            'due_date' => $today,
        ])->assertCreated();

        $notification = UserNotification::where('user_id', $user->id)->firstOrFail();
        $this->assertNull($notification->seen_at);
        $this->assertNull($notification->read_at);

        // Before opening bell: both unseen_count and unread_count are 1
        $this->actingAs($user)
            ->getJson('/api/notifications/unread-count')
            ->assertOk()
            ->assertJsonPath('unseen_count', 1)
            ->assertJsonPath('unread_count', 1);

        // Opening bell marks all seen, NOT read
        $this->actingAs($user)
            ->postJson('/api/notifications/mark-all-seen')
            ->assertOk()
            ->assertJsonPath('unseen_count', 0)
            ->assertJsonPath('unread_count', 1);

        $notification->refresh();
        $this->assertNotNull($notification->seen_at);
        $this->assertNull($notification->read_at);

        // Unread filter still returns seen-but-unread notification
        $this->actingAs($user)
            ->getJson('/api/notifications?status=unread')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('unseen_count', 0)
            ->assertJsonPath('unread_count', 1);

        // Mark as read -> sets read_at
        $this->actingAs($user)
            ->patchJson("/api/notifications/{$notification->id}/read")
            ->assertOk()
            ->assertJsonPath('unread_count', 0)
            ->assertJsonPath('unseen_count', 0);

        // Mark as unread -> clears read_at, preserves seen_at
        $this->actingAs($user)
            ->patchJson("/api/notifications/{$notification->id}/unread")
            ->assertOk()
            ->assertJsonPath('unread_count', 1)
            ->assertJsonPath('unseen_count', 0);

        $notification->refresh();
        $this->assertNotNull($notification->seen_at);
        $this->assertNull($notification->read_at);
    }
}
