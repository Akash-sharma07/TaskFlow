<?php

namespace Tests\Feature;

use App\Models\FocusPreference;
use App\Models\FocusSession;
use App\Models\Todo;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class FocusModeTest extends TestCase
{
    use RefreshDatabase;

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    public function test_user_can_start_pause_resume_and_complete_focus_session_without_completing_todo(): void
    {
        Carbon::setTestNow(Carbon::create(2026, 12, 18, 10, 0, 0, 'Asia/Kolkata'));

        $user = User::factory()->create();
        $todo = $user->todos()->create([
            'title' => 'Write API Docs',
            'priority' => 'high',
            'estimated_minutes' => 60,
        ]);

        $this->actingAs($user);

        // Start a 25-minute focus session linked to the todo
        $startRes = $this->postJson('/api/focus/start', [
            'session_type' => 'focus',
            'todo_id' => $todo->id,
        ])->assertStatus(201);

        $sessionId = $startRes->json('session.id');
        $this->assertSame(1500, $startRes->json('session.planned_duration_seconds'));
        $this->assertSame(1500, $startRes->json('session.remaining_seconds'));
        $this->assertSame('running', $startRes->json('session.status'));
        $this->assertSame(0, $startRes->json('session.actual_focused_seconds'));

        // Advance 10 minutes and pause
        Carbon::setTestNow(Carbon::create(2026, 12, 18, 10, 10, 0, 'Asia/Kolkata'));

        $pauseRes = $this->patchJson("/api/focus/{$sessionId}/pause")
            ->assertOk();
        $this->assertSame('paused', $pauseRes->json('session.status'));
        $this->assertSame(600, $pauseRes->json('session.accumulated_seconds'));
        $this->assertSame(900, $pauseRes->json('session.remaining_seconds'));
        // Active/paused sessions must NOT populate actual_focused_seconds yet
        $this->assertSame(0, $pauseRes->json('session.actual_focused_seconds'));

        // Starting another session while paused must be rejected (409)
        $this->postJson('/api/focus/start', [
            'session_type' => 'focus',
        ])->assertStatus(409);

        // Stay paused for 20 minutes -> paused time must NOT count as focused time
        Carbon::setTestNow(Carbon::create(2026, 12, 18, 10, 30, 0, 'Asia/Kolkata'));

        // Resume at 10:30
        $resumeRes = $this->patchJson("/api/focus/{$sessionId}/resume")
            ->assertOk();
        $this->assertSame('running', $resumeRes->json('session.status'));
        $this->assertSame(600, $resumeRes->json('session.accumulated_seconds'));
        $this->assertSame(900, $resumeRes->json('session.remaining_seconds'));

        // Try completing early at 10:40 (5 mins remaining) -> backend refuses premature completion
        Carbon::setTestNow(Carbon::create(2026, 12, 18, 10, 40, 0, 'Asia/Kolkata'));
        $earlyComplete = $this->patchJson("/api/focus/{$sessionId}/complete")
            ->assertOk();
        $this->assertFalse($earlyComplete->json('completed'));
        $this->assertSame('running', $earlyComplete->json('session.status'));
        $this->assertSame(300, $earlyComplete->json('session.remaining_seconds'));

        // Advance past remaining 5 mins to 10:45 -> complete succeeds
        Carbon::setTestNow(Carbon::create(2026, 12, 18, 10, 45, 0, 'Asia/Kolkata'));
        $completeRes = $this->patchJson("/api/focus/{$sessionId}/complete")
            ->assertOk();

        $this->assertTrue($completeRes->json('completed'));
        $this->assertSame('completed', $completeRes->json('session.status'));
        $this->assertSame(1500, $completeRes->json('session.actual_focused_seconds'));
        $this->assertSame('short_break', $completeRes->json('break_suggestion.session_type'));
        $this->assertSame(25.0, (float) $completeRes->json('daily_summary.focused_minutes'));

        // Todo must NOT be auto-completed!
        $todo->refresh();
        $this->assertFalse((bool) $todo->is_completed);

        // Todo index includes accumulated focused_seconds
        $todosRes = $this->getJson('/api/todos')->assertOk();
        $this->assertSame(1500, $todosRes->json('0.focused_seconds'));
    }

    public function test_expired_running_session_recovers_on_active_check_and_interrupted_does_not_advance_cycle(): void
    {
        Carbon::setTestNow(Carbon::create(2026, 12, 18, 9, 0, 0, 'Asia/Kolkata'));

        $user = User::factory()->create();
        $this->actingAs($user);

        // Start 10-minute custom focus session
        $start = $this->postJson('/api/focus/start', [
            'session_type' => 'focus',
            'duration_minutes' => 10,
        ])->assertStatus(201);

        $firstId = $start->json('session.id');

        // Simulate browser closed and user returning 30 minutes later
        Carbon::setTestNow(Carbon::create(2026, 12, 18, 9, 30, 0, 'Asia/Kolkata'));

        $activeRes = $this->getJson('/api/focus/active')->assertOk();
        $this->assertNull($activeRes->json('active_session'));
        $this->assertSame($firstId, $activeRes->json('recently_completed_session.id'));
        $this->assertSame('completed', $activeRes->json('recently_completed_session.status'));
        $this->assertSame(600, $activeRes->json('recently_completed_session.actual_focused_seconds'));
        $this->assertSame(1, $activeRes->json('preferences.completed_focus_in_cycle'));
        $this->assertSame('short_break', $activeRes->json('break_suggestion.session_type'));

        // Start a 20-minute general focus session and interrupt after 7 minutes
        $second = $this->postJson('/api/focus/start', [
            'session_type' => 'focus',
            'duration_minutes' => 20,
        ])->assertStatus(201);
        $secondId = $second->json('session.id');

        Carbon::setTestNow(Carbon::create(2026, 12, 18, 9, 37, 0, 'Asia/Kolkata'));

        $endRes = $this->patchJson("/api/focus/{$secondId}/end")->assertOk();
        $this->assertSame('interrupted', $endRes->json('session.status'));
        $this->assertSame(420, $endRes->json('session.actual_focused_seconds'));
        // Interrupted session must NOT increment cycle (remains 1)
        $this->assertSame(1, $endRes->json('preferences.completed_focus_in_cycle'));
        // Total focused today = 600 + 420 = 1020s = 17.0 mins
        $this->assertSame(17.0, (float) $endRes->json('daily_summary.focused_minutes'));
    }

    public function test_pomodoro_four_session_cycle_suggests_long_break_and_breaks_do_not_add_focus_time(): void
    {
        Carbon::setTestNow(Carbon::create(2026, 12, 18, 8, 0, 0, 'Asia/Kolkata'));

        $user = User::factory()->create();
        $this->actingAs($user);

        for ($i = 1; $i <= 4; $i++) {
            $start = $this->postJson('/api/focus/start', [
                'session_type' => 'focus',
                'duration_minutes' => 1,
            ])->assertStatus(201);

            $id = $start->json('session.id');
            Carbon::setTestNow(now()->addMinute());

            $done = $this->patchJson("/api/focus/{$id}/complete")->assertOk();

            if ($i < 4) {
                $this->assertSame('short_break', $done->json('break_suggestion.session_type'));
            } else {
                $this->assertSame('long_break', $done->json('break_suggestion.session_type'));
            }
        }

        // Start and complete long break
        $breakStart = $this->postJson('/api/focus/start', [
            'session_type' => 'long_break',
            'duration_minutes' => 15,
        ])->assertStatus(201);
        $breakId = $breakStart->json('session.id');

        Carbon::setTestNow(now()->addMinutes(15));
        $breakDone = $this->patchJson("/api/focus/{$breakId}/complete")->assertOk();

        $this->assertSame(0, $breakDone->json('session.actual_focused_seconds'));
        $this->assertSame(0, $breakDone->json('preferences.completed_focus_in_cycle'));

        // Daily summary: only 4 focus minutes (4 * 1 min), break 15 mins excluded!
        $this->assertSame(4.0, (float) $breakDone->json('daily_summary.focused_minutes'));
        $this->assertSame(4, $breakDone->json('daily_summary.completed_sessions_count'));

        // Weekly report distinguishes focus vs break minutes
        $weekly = $this->getJson('/api/focus/weekly-report')->assertOk();
        $this->assertSame(4.0, (float) $weekly->json('total_focused_minutes'));
        $this->assertSame(15.0, (float) $weekly->json('total_break_minutes'));
    }

    public function test_daily_goal_weekly_report_history_and_todo_deletion_preservation(): void
    {
        // Monday Dec 14, 2026
        Carbon::setTestNow(Carbon::create(2026, 12, 14, 14, 0, 0, 'Asia/Kolkata'));

        $user = User::factory()->create();
        $this->actingAs($user);

        // Configure daily goal = 120 mins
        $this->putJson('/api/focus/preferences', [
            'daily_goal_minutes' => 120,
            'sound_enabled' => false,
            'reminder_enabled' => true,
            'reminder_time' => '09:30',
        ])->assertOk()
            ->assertJsonPath('preferences.daily_goal_minutes', 120)
            ->assertJsonPath('preferences.sound_enabled', false)
            ->assertJsonPath('preferences.reminder_enabled', true);

        $todo = $user->todos()->create(['title' => 'Study Laravel']);

        // Monday: 30 min completed
        $s1 = $this->postJson('/api/focus/start', [
            'session_type' => 'focus',
            'todo_id' => $todo->id,
            'duration_minutes' => 30,
        ])->assertStatus(201);
        Carbon::setTestNow(now()->addMinutes(30));
        $this->patchJson('/api/focus/' . $s1->json('session.id') . '/complete')->assertOk();

        // Friday Dec 18: 75 min completed (in two sessions: 45 + 30) -> 62.5% of 120 min goal
        Carbon::setTestNow(Carbon::create(2026, 12, 18, 10, 0, 0, 'Asia/Kolkata'));
        $s2 = $this->postJson('/api/focus/start', [
            'session_type' => 'focus',
            'todo_id' => $todo->id,
            'duration_minutes' => 45,
        ])->assertStatus(201);
        Carbon::setTestNow(now()->addMinutes(45));
        $this->patchJson('/api/focus/' . $s2->json('session.id') . '/complete')->assertOk();

        $s3 = $this->postJson('/api/focus/start', [
            'session_type' => 'focus',
            'todo_id' => $todo->id,
            'duration_minutes' => 30,
        ])->assertStatus(201);
        Carbon::setTestNow(now()->addMinutes(30));
        $done3 = $this->patchJson('/api/focus/' . $s3->json('session.id') . '/complete')->assertOk();

        $this->assertSame(75.0, (float) $done3->json('daily_summary.focused_minutes'));
        $this->assertSame(45.0, (float) $done3->json('daily_summary.remaining_minutes'));
        $this->assertSame(62.5, (float) $done3->json('daily_summary.progress_percent'));

        // Weekly report: 105 mins total, best day = 2026-12-18 (75 mins)
        $weekly = $this->getJson('/api/focus/weekly-report')->assertOk();
        $this->assertSame(105.0, (float) $weekly->json('total_focused_minutes'));
        $this->assertSame(3, $weekly->json('completed_sessions_count'));
        $this->assertSame('2026-12-18', $weekly->json('best_day.date'));
        $this->assertSame(105.0, (float) $weekly->json('by_task.0.focused_minutes'));

        // Soft deleting todo preserves focus session history and task title while in Trash
        $this->deleteJson("/api/todos/{$todo->id}")->assertOk();

        $historySoft = $this->getJson('/api/focus/history')->assertOk();
        $this->assertCount(3, $historySoft->json('sessions'));
        $this->assertSame($todo->id, $historySoft->json('sessions.0.todo_id'));
        $this->assertSame('Study Laravel', $historySoft->json('sessions.0.todo_title'));

        // Permanently deleting from Trash sets todo_id null while preserving history
        $this->deleteJson("/api/trash/{$todo->id}")->assertOk();

        $historyPermanent = $this->getJson('/api/focus/history')->assertOk();
        $this->assertCount(3, $historyPermanent->json('sessions'));
        $this->assertNull($historyPermanent->json('sessions.0.todo_id'));
    }

    public function test_authorization_and_single_active_session_constraint(): void
    {
        Carbon::setTestNow(Carbon::create(2026, 12, 18, 12, 0, 0, 'Asia/Kolkata'));

        $owner = User::factory()->create();
        $other = User::factory()->create();
        $ownerTodo = $owner->todos()->create(['title' => 'Private Task']);

        // Other user cannot start focus on owner's todo
        $this->actingAs($other);
        $this->postJson('/api/focus/start', [
            'session_type' => 'focus',
            'todo_id' => $ownerTodo->id,
        ])->assertStatus(422);

        $this->actingAs($owner);
        $started = $this->postJson('/api/focus/start', [
            'session_type' => 'focus',
            'todo_id' => $ownerTodo->id,
        ])->assertStatus(201);
        $sessionId = $started->json('session.id');

        // Second start while running rejected
        $this->postJson('/api/focus/start', ['session_type' => 'focus'])
            ->assertStatus(409);

        // Other user cannot pause/resume/complete/end owner's session
        $this->actingAs($other);
        $this->patchJson("/api/focus/{$sessionId}/pause")->assertNotFound();
        $this->patchJson("/api/focus/{$sessionId}/resume")->assertNotFound();
        $this->patchJson("/api/focus/{$sessionId}/complete")->assertNotFound();
        $this->patchJson("/api/focus/{$sessionId}/end")->assertNotFound();

        // Direct DB constraint rejects duplicate active/paused row for same user
        $this->expectException(QueryException::class);
        DB::table('focus_sessions')->insert([
            'user_id' => $owner->id,
            'session_type' => 'focus',
            'planned_duration_seconds' => 1500,
            'accumulated_seconds' => 0,
            'actual_focused_seconds' => 0,
            'started_at' => now(),
            'last_resumed_at' => null,
            'status' => 'paused',
            'cycle_position' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    public function test_ninety_minute_session_and_max_four_hour_preference_validation(): void
    {
        Carbon::setTestNow(Carbon::create(2026, 12, 18, 10, 0, 0, 'Asia/Kolkata'));

        $user = User::factory()->create();
        $this->actingAs($user);

        // Save 240 minutes (4h) default focus duration in preferences and reject >240
        $this->putJson('/api/focus/preferences', [
            'focus_duration_minutes' => 240,
        ])->assertOk()
            ->assertJsonPath('preferences.focus_duration_minutes', 240);

        $this->putJson('/api/focus/preferences', [
            'focus_duration_minutes' => 241,
        ])->assertStatus(422);

        // Start a 90-minute (1h 30m) session and verify 5400 seconds planned
        $start = $this->postJson('/api/focus/start', [
            'session_type' => 'focus',
            'duration_minutes' => 90,
        ])->assertStatus(201);

        $sessionId = $start->json('session.id');
        $this->assertSame(5400, $start->json('session.planned_duration_seconds'));
        $this->assertSame(5400, $start->json('session.remaining_seconds'));

        // Pause after 45 mins, resume after 15 mins paused, complete remaining 45 mins
        Carbon::setTestNow(Carbon::create(2026, 12, 18, 10, 45, 0, 'Asia/Kolkata'));
        $this->patchJson("/api/focus/{$sessionId}/pause")->assertOk()
            ->assertJsonPath('session.remaining_seconds', 2700);

        Carbon::setTestNow(Carbon::create(2026, 12, 18, 11, 0, 0, 'Asia/Kolkata'));
        $this->patchJson("/api/focus/{$sessionId}/resume")->assertOk()
            ->assertJsonPath('session.remaining_seconds', 2700);

        Carbon::setTestNow(Carbon::create(2026, 12, 18, 11, 45, 0, 'Asia/Kolkata'));
        $done = $this->patchJson("/api/focus/{$sessionId}/complete")->assertOk();

        $this->assertTrue($done->json('completed'));
        $this->assertSame(5400, $done->json('session.actual_focused_seconds'));
        $this->assertSame(5400, $done->json('daily_summary.focused_seconds'));
    }

    public function test_recent_terminal_session_survives_consecutive_active_polls_after_expiry_or_interruption(): void
    {
        Carbon::setTestNow(Carbon::create(2026, 12, 18, 10, 0, 0, 'Asia/Kolkata'));

        $user = User::factory()->create();
        $this->actingAs($user);

        // 1. Start 10-minute session and let it expire while user is away
        $start = $this->postJson('/api/focus/start', [
            'session_type' => 'focus',
            'duration_minutes' => 10,
        ])->assertStatus(201);
        $sessionId = $start->json('session.id');

        Carbon::setTestNow(Carbon::create(2026, 12, 18, 10, 20, 0, 'Asia/Kolkata'));

        // First poll (e.g. StrictMode call 1) reconciles and returns both fields
        $poll1 = $this->getJson('/api/focus/active')->assertOk();
        $this->assertSame($sessionId, $poll1->json('recently_completed_session.id'));
        $this->assertSame($sessionId, $poll1->json('recent_terminal_session.id'));
        $this->assertSame('completed', $poll1->json('recent_terminal_session.status'));

        // Second poll 5 seconds later still exposes recent_terminal_session for recovery
        Carbon::setTestNow(Carbon::create(2026, 12, 18, 10, 20, 5, 'Asia/Kolkata'));
        $poll2 = $this->getJson('/api/focus/active')->assertOk();
        $this->assertNull($poll2->json('recently_completed_session'));
        $this->assertSame($sessionId, $poll2->json('recent_terminal_session.id'));
        $this->assertSame('completed', $poll2->json('recent_terminal_session.status'));

        // 2. Manual interruption exposes status=interrupted and preserves focused seconds
        $start2 = $this->postJson('/api/focus/start', [
            'session_type' => 'focus',
            'duration_minutes' => 25,
        ])->assertStatus(201);
        $session2Id = $start2->json('session.id');

        Carbon::setTestNow(Carbon::create(2026, 12, 18, 10, 25, 0, 'Asia/Kolkata'));
        $endRes = $this->patchJson("/api/focus/{$session2Id}/end")->assertOk();
        $this->assertSame('interrupted', $endRes->json('session.status'));
        $this->assertGreaterThan(0, $endRes->json('session.actual_focused_seconds'));

        $pollAfterInterrupt = $this->getJson('/api/focus/active')->assertOk();
        $this->assertSame($session2Id, $pollAfterInterrupt->json('recent_terminal_session.id'));
        $this->assertSame('interrupted', $pollAfterInterrupt->json('recent_terminal_session.status'));
    }

    public function test_focus_history_supports_five_item_limit_offset_and_total_sessions(): void
    {
        $owner = User::factory()->create(['email' => 'history-owner@example.com']);
        $other = User::factory()->create(['email' => 'history-other@example.com']);

        // Create 8 completed focus sessions with distinct timestamps (oldest -> newest)
        $base = Carbon::create(2026, 12, 18, 8, 0, 0, 'Asia/Kolkata');
        $createdIds = [];
        for ($i = 0; $i < 8; $i++) {
            $startedAt = $base->copy()->addHours($i);
            $endedAt = $startedAt->copy()->addMinutes(25);
            $session = FocusSession::create([
                'user_id' => $owner->id,
                'session_type' => FocusSession::TYPE_FOCUS,
                'planned_duration_seconds' => 1500,
                'accumulated_seconds' => 1500,
                'actual_focused_seconds' => 1500,
                'started_at' => $startedAt,
                'ended_at' => $endedAt,
                'status' => FocusSession::STATUS_COMPLETED,
                'cycle_position' => ($i % 4) + 1,
            ]);
            $createdIds[] = $session->id;
        }

        // Another user's session must stay isolated
        FocusSession::create([
            'user_id' => $other->id,
            'session_type' => FocusSession::TYPE_FOCUS,
            'planned_duration_seconds' => 1500,
            'accumulated_seconds' => 1500,
            'actual_focused_seconds' => 1500,
            'started_at' => $base->copy()->addHours(10),
            'ended_at' => $base->copy()->addHours(10)->addMinutes(25),
            'status' => FocusSession::STATUS_COMPLETED,
            'cycle_position' => 1,
        ]);

        // Initial load: limit=5 returns newest 5 sessions in descending order + has_more=true
        $initial = $this->actingAs($owner)
            ->getJson('/api/focus/history?limit=5')
            ->assertOk()
            ->assertJsonCount(5, 'sessions')
            ->assertJsonPath('total_sessions', 8)
            ->assertJsonPath('has_more', true);

        $firstFiveIds = collect($initial->json('sessions'))->pluck('id')->all();
        $this->assertSame(array_reverse(array_slice($createdIds, 3, 5)), $firstFiveIds);

        // View all remaining: offset=5 returns older 3 sessions with has_more=false
        $remaining = $this->actingAs($owner)
            ->getJson('/api/focus/history?limit=100&offset=5')
            ->assertOk()
            ->assertJsonCount(3, 'sessions')
            ->assertJsonPath('total_sessions', 8)
            ->assertJsonPath('has_more', false);

        $olderThreeIds = collect($remaining->json('sessions'))->pluck('id')->all();
        $this->assertSame(array_reverse(array_slice($createdIds, 0, 3)), $olderThreeIds);
    }

    public function test_secondary_tab_polling_active_receives_recent_break_suggestion(): void
    {
        $user = User::factory()->create(['email' => 'multitab@example.com']);

        $startRes = $this->actingAs($user)
            ->postJson('/api/focus/start', [
                'session_type' => 'focus',
                'duration_minutes' => 25,
            ])
            ->assertCreated();

        $sessionId = $startRes->json('session.id');

        FocusSession::where('id', $sessionId)->update([
            'started_at' => now()->subMinutes(25),
            'last_resumed_at' => now()->subMinutes(25),
        ]);

        $completeRes = $this->actingAs($user)
            ->patchJson("/api/focus/{$sessionId}/complete")
            ->assertOk();

        $this->assertNotNull($completeRes->json('break_suggestion'));

        // A second browser tab polling /api/focus/active within 120s must also see break_suggestion
        $tabBRes = $this->actingAs($user)
            ->getJson('/api/focus/active')
            ->assertOk();

        $this->assertNotNull($tabBRes->json('break_suggestion'));
        $this->assertSame(
            $completeRes->json('break_suggestion.next_session_type'),
            $tabBRes->json('break_suggestion.next_session_type')
        );
    }
}
