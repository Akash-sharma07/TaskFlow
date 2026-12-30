<?php

namespace Tests\Feature;

use App\Mail\TodoReminderMail;
use App\Models\RecurringTask;
use App\Models\Todo;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class RecurringTaskTest extends TestCase
{
    use RefreshDatabase;

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public function test_user_can_create_daily_recurring_schedule_and_generate_occurrences(): void
    {
        Carbon::setTestNow(Carbon::create(2026, 12, 17, 10, 0, 0, 'Asia/Kolkata'));

        $user = User::factory()->create();
        $this->actingAs($user);

        $response = $this->postJson('/api/recurring-tasks', [
            'title' => 'Drink Water',
            'description' => 'Stay hydrated',
            'priority' => 'medium',
            'category' => 'health',
            'reminder_time' => '09:30',
            'frequency' => 'daily',
            'repeat_interval' => 2,
            'start_date' => '2026-12-17',
            'end_date' => '2026-12-21',
        ]);

        $response->assertStatus(201)
            ->assertJsonPath('recurring_task.title', 'Drink Water')
            ->assertJsonPath('recurring_task.next_occurrence_date', '2026-12-19')
            ->assertJsonPath('recurring_task.is_active', true)
            ->assertJsonPath('generated_count', 1);

        $this->assertDatabaseHas('todos', [
            'user_id' => $user->id,
            'title' => 'Drink Water',
            'due_date' => '2026-12-17',
            'occurrence_date' => '2026-12-17',
            'priority' => 'medium',
            'category' => 'health',
            'is_completed' => false,
        ]);

        // Off-day (Dec 18) should not generate an occurrence.
        Carbon::setTestNow(Carbon::create(2026, 12, 18, 10, 0, 0, 'Asia/Kolkata'));
        $this->artisan('app:generate-recurring-tasks')->assertExitCode(0);
        $this->assertSame(1, $user->todos()->count());

        // Dec 19 should generate the second occurrence.
        Carbon::setTestNow(Carbon::create(2026, 12, 19, 10, 0, 0, 'Asia/Kolkata'));
        $this->artisan('app:generate-recurring-tasks')->assertExitCode(0);
        $this->assertSame(2, $user->todos()->count());
        $this->assertDatabaseHas('todos', [
            'user_id' => $user->id,
            'occurrence_date' => '2026-12-19',
        ]);

        // Dec 21 is the final date within end_date; after generating it, schedule becomes inactive.
        Carbon::setTestNow(Carbon::create(2026, 12, 21, 10, 0, 0, 'Asia/Kolkata'));
        $this->artisan('app:generate-recurring-tasks')->assertExitCode(0);
        $this->assertSame(3, $user->todos()->count());

        $schedule = RecurringTask::first();
        $this->assertFalse($schedule->is_active);
        $this->assertNull($schedule->next_occurrence_date);
    }

    public function test_weekly_schedule_with_multiple_weekdays_generates_independent_todos(): void
    {
        // Dec 17, 2026 is Thursday (dayOfWeek = 4)
        Carbon::setTestNow(Carbon::create(2026, 12, 17, 8, 0, 0, 'Asia/Kolkata'));

        $user = User::factory()->create();
        $this->actingAs($user);

        // Mon (1), Wed (3), Fri (5)
        $response = $this->postJson('/api/recurring-tasks', [
            'title' => 'Go to Gym',
            'description' => 'Regular workout',
            'priority' => 'medium',
            'category' => 'personal',
            'frequency' => 'weekly',
            'repeat_interval' => 1,
            'days_of_week' => [1, 3, 5],
            'start_date' => '2026-12-17',
        ]);

        $response->assertStatus(201)
            ->assertJsonPath('generated_count', 0)
            ->assertJsonPath('recurring_task.next_occurrence_date', '2026-12-18'); // Friday

        // Friday Dec 18
        Carbon::setTestNow(Carbon::create(2026, 12, 18, 8, 0, 0, 'Asia/Kolkata'));
        $this->artisan('app:generate-recurring-tasks')->assertExitCode(0);

        // Running again on the same day must NOT duplicate.
        $this->artisan('app:generate-recurring-tasks')->assertExitCode(0);
        $this->assertSame(1, $user->todos()->count());

        // Monday Dec 21
        Carbon::setTestNow(Carbon::create(2026, 12, 21, 8, 0, 0, 'Asia/Kolkata'));
        $this->artisan('app:generate-recurring-tasks')->assertExitCode(0);

        // Wednesday Dec 23
        Carbon::setTestNow(Carbon::create(2026, 12, 23, 8, 0, 0, 'Asia/Kolkata'));
        $this->artisan('app:generate-recurring-tasks')->assertExitCode(0);

        $todos = $user->todos()->orderBy('due_date')->get();
        $this->assertCount(3, $todos);
        $this->assertSame(
            ['2026-12-18', '2026-12-21', '2026-12-23'],
            $todos->pluck('due_date')->map(fn ($d) => $d->format('Y-m-d'))->all()
        );

        // Complete Monday's occurrence only; Friday & Wednesday must stay pending.
        $mondayTodo = $todos[1];
        $this->putJson("/api/todos/{$mondayTodo->id}", [
            'title' => $mondayTodo->title,
            'is_completed' => true,
        ])->assertOk();

        $todos->each->refresh();
        $this->assertFalse($todos[0]->is_completed);
        $this->assertTrue($todos[1]->is_completed);
        $this->assertNotNull($todos[1]->completed_at);
        $this->assertFalse($todos[2]->is_completed);
    }

    public function test_monthly_schedule_anchored_on_31st_handles_shorter_months(): void
    {
        Carbon::setTestNow(Carbon::create(2026, 1, 31, 9, 0, 0, 'Asia/Kolkata'));

        $user = User::factory()->create();
        $this->actingAs($user);

        $response = $this->postJson('/api/recurring-tasks', [
            'title' => 'Month End Review',
            'frequency' => 'monthly',
            'repeat_interval' => 1,
            'start_date' => '2026-01-31',
        ]);

        $response->assertStatus(201)
            ->assertJsonPath('generated_count', 1)
            ->assertJsonPath('recurring_task.next_occurrence_date', '2026-02-28');

        Carbon::setTestNow(Carbon::create(2026, 2, 28, 9, 0, 0, 'Asia/Kolkata'));
        $this->artisan('app:generate-recurring-tasks')->assertExitCode(0);

        $schedule = RecurringTask::first();
        $this->assertSame('2026-03-31', $schedule->next_occurrence_date->format('Y-m-d'));

        Carbon::setTestNow(Carbon::create(2026, 3, 31, 9, 0, 0, 'Asia/Kolkata'));
        $this->artisan('app:generate-recurring-tasks')->assertExitCode(0);

        $schedule->refresh();
        $this->assertSame('2026-04-30', $schedule->next_occurrence_date->format('Y-m-d'));
    }

    public function test_pausing_prevents_generation_and_resuming_skips_missed_backlog(): void
    {
        Carbon::setTestNow(Carbon::create(2026, 12, 17, 9, 0, 0, 'Asia/Kolkata'));

        $user = User::factory()->create();
        $this->actingAs($user);

        $createRes = $this->postJson('/api/recurring-tasks', [
            'title' => 'Daily Journal',
            'frequency' => 'daily',
            'repeat_interval' => 1,
            'start_date' => '2026-12-17',
        ])->assertStatus(201);

        $scheduleId = $createRes->json('recurring_task.id');
        $this->assertSame(1, $user->todos()->count());

        // Pause the schedule on Dec 17.
        $this->patchJson("/api/recurring-tasks/{$scheduleId}/status", [
            'is_active' => false,
        ])->assertOk()
            ->assertJsonPath('recurring_task.is_active', false);

        // Resuming same day later must NOT duplicate Dec 17 todo.
        $this->patchJson("/api/recurring-tasks/{$scheduleId}/status", [
            'is_active' => true,
        ])->assertOk()
            ->assertJsonPath('recurring_task.next_occurrence_date', '2026-12-18')
            ->assertJsonPath('generated_count', 0);
        $this->assertSame(1, $user->todos()->count());

        // Pause again, advance 5 days to Dec 22, scheduler must NOT generate Dec 18..22.
        $this->patchJson("/api/recurring-tasks/{$scheduleId}/status", [
            'is_active' => false,
        ])->assertOk();

        Carbon::setTestNow(Carbon::create(2026, 12, 22, 9, 0, 0, 'Asia/Kolkata'));
        $this->artisan('app:generate-recurring-tasks')->assertExitCode(0);
        $this->assertSame(1, $user->todos()->count());

        // Resume on Dec 22: generates Dec 22 only (not Dec 18..21 backlog) and sets next to Dec 23.
        $this->patchJson("/api/recurring-tasks/{$scheduleId}/status", [
            'is_active' => true,
        ])->assertOk()
            ->assertJsonPath('recurring_task.is_active', true)
            ->assertJsonPath('recurring_task.next_occurrence_date', '2026-12-23')
            ->assertJsonPath('generated_count', 1);

        $dates = $user->todos()->orderBy('due_date')->pluck('due_date')
            ->map(fn ($d) => $d->format('Y-m-d'))->all();
        $this->assertSame(['2026-12-17', '2026-12-22'], $dates);
    }

    public function test_deleting_schedule_preserves_generated_todos_and_unrelated_tasks(): void
    {
        Carbon::setTestNow(Carbon::create(2026, 12, 17, 9, 0, 0, 'Asia/Kolkata'));

        $user = User::factory()->create();
        $this->actingAs($user);

        $unrelatedTodo = $user->todos()->create([
            'title' => 'One-off Task',
            'priority' => 'low',
        ]);

        $createRes = $this->postJson('/api/recurring-tasks', [
            'title' => 'Morning Walk',
            'frequency' => 'daily',
            'start_date' => '2026-12-17',
        ])->assertStatus(201);

        $scheduleId = $createRes->json('recurring_task.id');

        $generatedTodo = $user->todos()->where('recurring_task_id', $scheduleId)->firstOrFail();

        $this->deleteJson("/api/recurring-tasks/{$scheduleId}")
            ->assertOk();

        $this->assertDatabaseMissing('recurring_tasks', ['id' => $scheduleId]);
        $this->assertDatabaseHas('todos', [
            'id' => $generatedTodo->id,
            'title' => 'Morning Walk',
            'recurring_task_id' => null,
        ]);
        $this->assertDatabaseHas('todos', [
            'id' => $unrelatedTodo->id,
            'title' => 'One-off Task',
        ]);
    }

    public function test_users_cannot_access_or_modify_other_users_recurring_schedules(): void
    {
        Carbon::setTestNow(Carbon::create(2026, 12, 17, 9, 0, 0, 'Asia/Kolkata'));

        $owner = User::factory()->create();
        $otherUser = User::factory()->create();

        $this->actingAs($owner);
        $created = $this->postJson('/api/recurring-tasks', [
            'user_id' => $otherUser->id, // Must be ignored
            'title' => 'Owner Only Task',
            'frequency' => 'daily',
            'start_date' => '2026-12-17',
        ])->assertStatus(201);

        $scheduleId = $created->json('recurring_task.id');
        $this->assertSame($owner->id, RecurringTask::find($scheduleId)->user_id);

        $this->actingAs($otherUser);

        $this->getJson('/api/recurring-tasks')
            ->assertOk()
            ->assertJsonCount(0, 'recurring_tasks');

        $this->patchJson("/api/recurring-tasks/{$scheduleId}/status", ['is_active' => false])
            ->assertNotFound();

        $this->deleteJson("/api/recurring-tasks/{$scheduleId}")
            ->assertNotFound();

        $this->assertDatabaseHas('recurring_tasks', ['id' => $scheduleId]);
    }

    public function test_recurring_schedule_validation_and_existing_todo_and_reminder_flows(): void
    {
        Mail::fake();
        Carbon::setTestNow(Carbon::create(2026, 12, 17, 9, 30, 0, 'Asia/Kolkata'));

        $user = User::factory()->create();
        $this->actingAs($user);

        // Validation error when end_date is before start_date
        $this->postJson('/api/recurring-tasks', [
            'title' => 'Invalid Range',
            'frequency' => 'daily',
            'start_date' => '2026-12-20',
            'end_date' => '2026-12-18',
        ])->assertStatus(422);

        // Validation error when weekly range has no matching weekday
        // Dec 17 is Thursday, Dec 17..Dec 17 with Monday only has no occurrence.
        $this->postJson('/api/recurring-tasks', [
            'title' => 'No Matching Day',
            'frequency' => 'weekly',
            'days_of_week' => [1],
            'start_date' => '2026-12-17',
            'end_date' => '2026-12-17',
        ])->assertStatus(422);

        // Create recurring task with omitted priority & reminder_time due now
        $this->postJson('/api/recurring-tasks', [
            'title' => 'Standup Meeting',
            'frequency' => 'daily',
            'reminder_time' => '09:00',
            'start_date' => '2026-12-17',
        ])->assertStatus(201);

        // Ordinary todo creation, edit, completion, delete still work
        $todoRes = $this->postJson('/api/todos', [
            'title' => 'Normal Task',
            'priority' => 'high',
            'due_date' => '2026-12-17',
            'reminder_time' => '09:00',
        ])->assertStatus(201);

        $normalId = $todoRes->json('todo.id');

        // Email reminder command sends for both generated recurring todo and normal todo
        $this->artisan('app:send-todo-reminders')->assertExitCode(0);
        Mail::assertSent(TodoReminderMail::class, 2);

        // Analytics endpoint still works
        $this->getJson('/api/analytics')
            ->assertOk()
            ->assertJsonPath('summary.total_tasks', 2);

        // Ordinary todo update & delete
        $this->putJson("/api/todos/{$normalId}", [
            'title' => 'Normal Task Updated',
            'is_completed' => true,
        ])->assertOk();

        $this->deleteJson("/api/todos/{$normalId}")->assertOk();
    }

    public function test_calendar_projections_endpoint_projects_without_duplicating_or_persisting_todos(): void
    {
        Carbon::setTestNow(Carbon::create(2026, 12, 17, 10, 0, 0, 'Asia/Kolkata'));

        $owner = User::factory()->create();
        $otherUser = User::factory()->create();

        $this->actingAs($owner);

        // Weekly Mon/Wed/Fri starting Thu Dec 17
        $weeklyRes = $this->postJson('/api/recurring-tasks', [
            'title' => 'Go to Gym',
            'priority' => 'medium',
            'category' => 'personal',
            'frequency' => 'weekly',
            'repeat_interval' => 1,
            'days_of_week' => [1, 3, 5],
            'start_date' => '2026-12-17',
            'end_date' => '2026-12-26',
        ])->assertStatus(201);

        $weeklyId = $weeklyRes->json('recurring_task.id');

        // Daily schedule starting Dec 17 -> Dec 17 todo already generated immediately
        $dailyRes = $this->postJson('/api/recurring-tasks', [
            'title' => 'Daily Stretch',
            'frequency' => 'daily',
            'start_date' => '2026-12-17',
            'end_date' => '2026-12-19',
        ])->assertStatus(201);

        $dailyId = $dailyRes->json('recurring_task.id');

        // Paused schedule must NOT appear in projections
        $pausedRes = $this->postJson('/api/recurring-tasks', [
            'title' => 'Paused Routine',
            'frequency' => 'daily',
            'start_date' => '2026-12-17',
        ])->assertStatus(201);
        $this->patchJson('/api/recurring-tasks/' . $pausedRes->json('recurring_task.id') . '/status', [
            'is_active' => false,
        ])->assertOk();

        $todoCountBefore = $owner->todos()->count();

        $projRes = $this->getJson('/api/recurring-tasks/projections?start=2026-11-30&end=2027-01-03')
            ->assertOk();

        // Must NOT insert any new todos just by requesting projections
        $this->assertSame($todoCountBefore, $owner->todos()->count());

        $projections = collect($projRes->json('projections'));

        // Weekly Mon/Wed/Fri between Dec 17 and Dec 26: Dec 18, Dec 21, Dec 23, Dec 25
        $weeklyDates = $projections->where('recurring_task_id', $weeklyId)
            ->pluck('occurrence_date')
            ->values()
            ->all();
        $this->assertSame(['2026-12-18', '2026-12-21', '2026-12-23', '2026-12-25'], $weeklyDates);

        // Daily Stretch: Dec 17 is already an actual Todo, so only Dec 18 and Dec 19 are projected
        $dailyDates = $projections->where('recurring_task_id', $dailyId)
            ->pluck('occurrence_date')
            ->values()
            ->all();
        $this->assertSame(['2026-12-18', '2026-12-19'], $dailyDates);

        // Paused Routine has 0 projections
        $this->assertCount(0, $projections->where('recurring_task_id', $pausedRes->json('recurring_task.id')));

        // Invalid range (> 93 days) rejected
        $this->getJson('/api/recurring-tasks/projections?start=2026-12-01&end=2027-06-01')
            ->assertStatus(422);

        // Another user must NOT see owner's projections
        $this->actingAs($otherUser);
        $this->getJson('/api/recurring-tasks/projections?start=2026-11-30&end=2027-01-03')
            ->assertOk()
            ->assertJsonCount(0, 'projections');
    }

    public function test_calendar_projections_handle_leap_year_and_month_end_dates(): void
    {
        Carbon::setTestNow(Carbon::create(2028, 1, 31, 9, 0, 0, 'Asia/Kolkata'));

        $user = User::factory()->create();
        $this->actingAs($user);

        $res = $this->postJson('/api/recurring-tasks', [
            'title' => 'Monthly Billing',
            'frequency' => 'monthly',
            'repeat_interval' => 1,
            'start_date' => '2028-01-31',
        ])->assertStatus(201);

        $id = $res->json('recurring_task.id');

        // Leap year 2028: Feb should project 2028-02-29, Mar should project 2028-03-31
        $proj = $this->getJson('/api/recurring-tasks/projections?start=2028-01-31&end=2028-04-30')
            ->assertOk();

        $dates = collect($proj->json('projections'))
            ->where('recurring_task_id', $id)
            ->pluck('occurrence_date')
            ->values()
            ->all();

        $this->assertSame(['2028-02-29', '2028-03-31', '2028-04-30'], $dates);
    }
}
