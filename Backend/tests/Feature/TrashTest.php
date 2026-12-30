<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\FocusSession;
use App\Models\RecurringTask;
use App\Models\Subtask;
use App\Models\Todo;
use App\Models\User;
use App\Services\RecurringTaskGenerator;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class TrashTest extends TestCase
{
    use RefreshDatabase;

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public function test_soft_delete_and_restore_preserves_id_fields_subtasks_and_history(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user);

        $todo = $user->todos()->create([
            'title' => 'Prepare Presentation',
            'description' => 'Slides for Q4 review',
            'priority' => 'high',
            'category' => 'work',
            'due_date' => '2026-12-25',
            'reminder_time' => '10:30',
            'is_completed' => true,
            'completed_at' => now(),
            'estimated_minutes' => 90,
        ]);

        $sub1 = $todo->subtasks()->create(['title' => 'Draft outline', 'is_completed' => true, 'sort_order' => 0]);
        $sub2 = $todo->subtasks()->create(['title' => 'Add charts', 'is_completed' => false, 'sort_order' => 1]);

        FocusSession::create([
            'user_id' => $user->id,
            'todo_id' => $todo->id,
            'session_type' => FocusSession::TYPE_FOCUS,
            'planned_duration_seconds' => 1500,
            'accumulated_seconds' => 1500,
            'actual_focused_seconds' => 1500,
            'started_at' => now()->subMinutes(30),
            'ended_at' => now()->subMinutes(5),
            'status' => FocusSession::STATUS_COMPLETED,
            'cycle_position' => 1,
        ]);

        // Soft delete via standard delete API
        $this->deleteJson("/api/todos/{$todo->id}")
            ->assertOk();

        // Still exists in DB with deleted_at set
        $this->assertSoftDeleted('todos', ['id' => $todo->id]);
        $this->assertDatabaseHas('subtasks', ['id' => $sub1->id, 'todo_id' => $todo->id]);
        $this->assertDatabaseHas('subtasks', ['id' => $sub2->id, 'todo_id' => $todo->id]);

        // Excluded from active todos & analytics & new focus start
        $this->getJson('/api/todos')->assertOk()->assertJsonCount(0);
        $this->getJson('/api/analytics')->assertOk()->assertJsonPath('summary.total_tasks', 0);
        $this->postJson('/api/focus/start', [
            'session_type' => 'focus',
            'todo_id' => $todo->id,
        ])->assertStatus(422);

        // Appears in Trash with subtasks count & retention days
        $trashRes = $this->getJson('/api/trash')->assertOk();
        $trashRes->assertJsonPath('trash_count', 1);
        $trashRes->assertJsonPath('data.0.id', $todo->id);
        $trashRes->assertJsonPath('data.0.subtasks_count', 2);
        $trashRes->assertJsonPath('data.0.days_until_purge', 30);

        $this->getJson('/api/trash/count')->assertOk()->assertJsonPath('trash_count', 1);

        // Restore preserves original ID, fields, completion state, subtasks, and focus history
        $restoreRes = $this->postJson("/api/trash/{$todo->id}/restore")
            ->assertOk();
        $restoreRes->assertJsonPath('todo.id', $todo->id);
        $restoreRes->assertJsonPath('todo.title', 'Prepare Presentation');
        $restoreRes->assertJsonPath('todo.description', 'Slides for Q4 review');
        $restoreRes->assertJsonPath('todo.priority', 'high');
        $restoreRes->assertJsonPath('todo.category', 'work');
        $restoreRes->assertJsonPath('todo.due_date', '2026-12-25');
        $restoreRes->assertJsonPath('todo.is_completed', true);
        $restoreRes->assertJsonPath('todo.subtasks_count', 2);
        $restoreRes->assertJsonPath('todo.focused_seconds', 1500);
        $restoreRes->assertJsonPath('trash_count', 0);

        $this->assertDatabaseHas('todos', ['id' => $todo->id, 'deleted_at' => null]);
        $this->getJson('/api/todos')->assertOk()->assertJsonCount(1);
        $this->getJson('/api/trash')->assertOk()->assertJsonPath('trash_count', 0);
    }

    public function test_permanent_delete_and_authorization_isolation(): void
    {
        $owner = User::factory()->create();
        $other = User::factory()->create();

        $todo = $owner->todos()->create(['title' => 'Owner Secret Task']);
        $sub = $todo->subtasks()->create(['title' => 'Child subtask']);
        $log = ActivityLog::create([
            'user_id' => $owner->id,
            'todo_id' => $todo->id,
            'activity_type' => 'task_created',
        ]);
        $session = FocusSession::create([
            'user_id' => $owner->id,
            'todo_id' => $todo->id,
            'session_type' => FocusSession::TYPE_FOCUS,
            'planned_duration_seconds' => 1500,
            'accumulated_seconds' => 1500,
            'actual_focused_seconds' => 1500,
            'started_at' => now()->subMinutes(30),
            'ended_at' => now(),
            'status' => FocusSession::STATUS_COMPLETED,
            'cycle_position' => 1,
        ]);

        $todo->delete();

        // Another user cannot view, restore, or forceDelete owner's trashed task
        $this->actingAs($other);
        $this->getJson('/api/trash')->assertOk()->assertJsonPath('trash_count', 0);
        $this->postJson("/api/trash/{$todo->id}/restore")->assertNotFound();
        $this->deleteJson("/api/trash/{$todo->id}")->assertNotFound();
        $this->postJson('/api/trash/bulk-restore', ['ids' => [$todo->id]])->assertNotFound();
        $this->postJson('/api/trash/bulk-force-delete', ['ids' => [$todo->id]])->assertNotFound();

        $this->assertSoftDeleted('todos', ['id' => $todo->id]);

        // Owner permanently deletes
        $this->actingAs($owner);
        $this->deleteJson("/api/trash/{$todo->id}")
            ->assertOk()
            ->assertJsonPath('trash_count', 0);

        $this->assertDatabaseMissing('todos', ['id' => $todo->id]);
        $this->assertDatabaseMissing('subtasks', ['id' => $sub->id]);

        // Activity log & focus history survive via nullOnDelete
        $this->assertDatabaseHas('activity_logs', ['id' => $log->id, 'todo_id' => null]);
        $this->assertDatabaseHas('focus_sessions', ['id' => $session->id, 'todo_id' => null]);
    }

    public function test_bulk_restore_bulk_force_delete_search_filter_sort_and_empty_trash(): void
    {
        Carbon::setTestNow(Carbon::create(2026, 12, 18, 12, 0, 0, 'Asia/Kolkata'));

        $user = User::factory()->create();
        $this->actingAs($user);

        $t1 = $user->todos()->create(['title' => 'Work Proposal', 'category' => 'work']);
        $t2 = $user->todos()->create(['title' => 'Buy Milk', 'category' => 'shopping']);
        $t3 = $user->todos()->create(['title' => 'Work Budget', 'category' => 'work']);

        $t1->delete();
        Carbon::setTestNow(now()->addMinutes(5));
        $t2->delete();
        Carbon::setTestNow(now()->addMinutes(5));
        $t3->delete();

        // Filter by category and search
        $this->getJson('/api/trash?category=work&search=budget')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $t3->id);

        // Sort oldest deleted first
        $this->getJson('/api/trash?sort=deleted_asc')
            ->assertOk()
            ->assertJsonPath('data.0.id', $t1->id);

        // Bulk restore two tasks
        $this->postJson('/api/trash/bulk-restore', [
            'ids' => [$t1->id, $t2->id],
        ])->assertOk()
            ->assertJsonPath('restored_count', 2)
            ->assertJsonPath('trash_count', 1);

        $this->assertDatabaseHas('todos', ['id' => $t1->id, 'deleted_at' => null]);
        $this->assertDatabaseHas('todos', ['id' => $t2->id, 'deleted_at' => null]);
        $this->assertSoftDeleted('todos', ['id' => $t3->id]);

        // Bulk force delete remaining + empty trash
        $t1->delete();
        $t2->delete();

        $this->postJson('/api/trash/bulk-force-delete', [
            'ids' => [$t1->id],
        ])->assertOk()
            ->assertJsonPath('deleted_count', 1)
            ->assertJsonPath('trash_count', 2);

        $this->assertDatabaseMissing('todos', ['id' => $t1->id]);

        $this->deleteJson('/api/trash/empty')
            ->assertOk()
            ->assertJsonPath('deleted_count', 2)
            ->assertJsonPath('trash_count', 0);

        $this->assertSame(0, Todo::withTrashed()->where('user_id', $user->id)->count());
    }

    public function test_recurring_occurrence_in_trash_does_not_duplicate_or_crash_generator(): void
    {
        Carbon::setTestNow(Carbon::create(2026, 12, 18, 9, 0, 0, 'Asia/Kolkata'));

        $user = User::factory()->create();
        $this->actingAs($user);

        // Create daily recurring schedule starting today
        $createRes = $this->postJson('/api/recurring-tasks', [
            'title' => 'Daily Standup',
            'frequency' => 'daily',
            'repeat_interval' => 1,
            'start_date' => '2026-12-18',
        ])->assertStatus(201);

        $scheduleId = $createRes->json('recurring_task.id');
        $occurrence = Todo::where('recurring_task_id', $scheduleId)->firstOrFail();

        // Soft delete today's occurrence
        $this->deleteJson("/api/todos/{$occurrence->id}")->assertOk();
        $this->assertSoftDeleted('todos', ['id' => $occurrence->id]);

        // Schedule remains active
        $schedule = RecurringTask::findOrFail($scheduleId);
        $this->assertTrue((bool) $schedule->is_active);

        // Reset next_occurrence_date back to today and run generator -> must skip trashed occurrence without SQL unique crash
        $schedule->update(['next_occurrence_date' => '2026-12-18']);
        $generator = app(RecurringTaskGenerator::class);
        $generated = $generator->generateDueForTask($schedule->id, Carbon::parse('2026-12-18'));
        $this->assertSame(0, $generated);

        // Calendar projections must not duplicate the trashed occurrence date
        $proj = $this->getJson('/api/recurring-tasks/projections?start=2026-12-18&end=2026-12-20')
            ->assertOk();
        $dates = collect($proj->json('projections'))->pluck('occurrence_date')->all();
        $this->assertNotContains('2026-12-18', $dates);
        $this->assertContains('2026-12-19', $dates);

        // Restore occurrence -> schedule link intact and no duplicate created
        $this->postJson("/api/trash/{$occurrence->id}/restore")
            ->assertOk()
            ->assertJsonPath('todo.recurring_task_id', $scheduleId);
        $this->assertSame(1, Todo::where('recurring_task_id', $scheduleId)->count());
    }

    public function test_thirty_day_retention_purge_command_and_invalid_option_guard(): void
    {
        Carbon::setTestNow(Carbon::create(2026, 12, 18, 12, 0, 0, 'Asia/Kolkata'));

        $user = User::factory()->create();

        $active = $user->todos()->create(['title' => 'Active Task']);
        $recentTrashed = $user->todos()->create(['title' => 'Deleted 10 Days Ago']);
        $expiredTrashed = $user->todos()->create(['title' => 'Deleted 35 Days Ago']);

        $recentTrashed->deleted_at = now()->subDays(10);
        $recentTrashed->save();

        $expiredTrashed->deleted_at = now()->subDays(35);
        $expiredTrashed->save();

        // Invalid --days parameter must fail cleanly without deleting anything
        $this->artisan('app:purge-expired-trash', ['--days' => 'abc'])
            ->assertExitCode(2);
        $this->assertSoftDeleted('todos', ['id' => $expiredTrashed->id]);

        // Run valid purge
        $this->artisan('app:purge-expired-trash')
            ->assertSuccessful();

        $this->assertDatabaseHas('todos', ['id' => $active->id, 'deleted_at' => null]);
        $this->assertSoftDeleted('todos', ['id' => $recentTrashed->id]);
        $this->assertDatabaseMissing('todos', ['id' => $expiredTrashed->id]);
    }
}
