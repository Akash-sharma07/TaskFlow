<?php

namespace App\Services;

use App\Models\ActivityLog;
use App\Models\FocusPreference;
use App\Models\FocusSession;
use App\Models\Todo;
use App\Models\User;
use Carbon\Carbon;
use Carbon\CarbonInterface;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class FocusSessionService
{
    public function lockUserAndPreferences(int $userId): FocusPreference
    {
        // Lock the always-existing user row first to prevent first-time preference race conditions.
        User::query()->whereKey($userId)->lockForUpdate()->firstOrFail();

        FocusPreference::firstOrCreate(
            ['user_id' => $userId],
            [
                'focus_duration_minutes' => 25,
                'short_break_minutes' => 5,
                'long_break_minutes' => 15,
                'daily_goal_minutes' => 120,
                'completed_focus_in_cycle' => 0,
                'sound_enabled' => true,
                'reminder_enabled' => false,
                'reminder_time' => '09:00',
            ]
        );

        return FocusPreference::query()
            ->where('user_id', $userId)
            ->lockForUpdate()
            ->firstOrFail();
    }

    public function calculateElapsedSeconds(
        FocusSession $session,
        ?CarbonInterface $at = null
    ): int {
        if (
            $session->status === FocusSession::STATUS_RUNNING &&
            $session->last_resumed_at
        ) {
            $now = $at ?? now();
            $delta = (int) floor(
                max(0, $session->last_resumed_at->diffInSeconds($now, false))
            );

            return min(
                $session->planned_duration_seconds,
                $session->accumulated_seconds + $delta
            );
        }

        return min(
            $session->planned_duration_seconds,
            $session->accumulated_seconds
        );
    }

    public function calculateRemainingSeconds(
        FocusSession $session,
        ?CarbonInterface $at = null
    ): int {
        return max(
            0,
            $session->planned_duration_seconds - $this->calculateElapsedSeconds($session, $at)
        );
    }

    /**
     * Reconcile any active running session whose scheduled end time has already passed.
     *
     * @return array{active: ?FocusSession, reconciled_completed: ?FocusSession}
     */
    public function reconcileActive(
        int $userId,
        FocusPreference $preference,
        ?CarbonInterface $at = null
    ): array {
        $now = $at ?? now();

        $active = FocusSession::query()
            ->with('todo:id,title,priority,due_date,category,estimated_minutes,is_completed')
            ->where('user_id', $userId)
            ->whereIn('status', [
                FocusSession::STATUS_RUNNING,
                FocusSession::STATUS_PAUSED,
            ])
            ->lockForUpdate()
            ->first();

        if (!$active) {
            return [
                'active' => null,
                'reconciled_completed' => null,
            ];
        }

        if (
            $active->status === FocusSession::STATUS_RUNNING &&
            $active->last_resumed_at
        ) {
            $remainingAtResume = max(
                0,
                $active->planned_duration_seconds - $active->accumulated_seconds
            );
            $expectedEnd = $active->last_resumed_at->copy()->addSeconds($remainingAtResume);

            if ($now->gte($expectedEnd)) {
                $this->finalizeAsCompleted($active, $preference, $expectedEnd);

                return [
                    'active' => null,
                    'reconciled_completed' => $active->fresh('todo:id,title,priority,due_date,category,estimated_minutes,is_completed'),
                ];
            }
        }

        return [
            'active' => $active,
            'reconciled_completed' => null,
        ];
    }

    public function finalizeAsCompleted(
        FocusSession $session,
        FocusPreference $preference,
        CarbonInterface $completedAt
    ): void {
        if ($session->status !== FocusSession::STATUS_RUNNING) {
            return;
        }

        $finalSeconds = $session->planned_duration_seconds;

        $session->accumulated_seconds = $finalSeconds;
        $session->actual_focused_seconds =
            $session->session_type === FocusSession::TYPE_FOCUS
                ? $finalSeconds
                : 0;
        $session->status = FocusSession::STATUS_COMPLETED;
        $session->last_resumed_at = null;
        $session->paused_at = null;
        $session->ended_at = $completedAt;
        $session->save();

        if ($session->session_type === FocusSession::TYPE_FOCUS) {
            $preference->completed_focus_in_cycle =
                min(4, ((int) $preference->completed_focus_in_cycle) + 1);
            $preference->save();

            $activity = new ActivityLog([
                'user_id' => $session->user_id,
                'todo_id' => $session->todo_id,
                'activity_type' => 'focus_completed',
            ]);
            $activity->created_at = $completedAt;
            $activity->updated_at = $completedAt;
            $activity->save();
        } elseif ($session->session_type === FocusSession::TYPE_LONG_BREAK) {
            $preference->completed_focus_in_cycle = 0;
            $preference->save();
        }

        app(NotificationService::class)->notifyFocusCompleted($session);
    }

    public function getStatePayload(User $user): array
    {
        return DB::transaction(function () use ($user) {
            $now = now();
            $preference = $this->lockUserAndPreferences($user->id);
            $reconciled = $this->reconcileActive($user->id, $preference, $now);
            $preference->refresh();

            $active = $reconciled['active'];
            $justCompleted = $reconciled['reconciled_completed'];
            $recentTerminal = $justCompleted;

            if (!$recentTerminal && !$active) {
                $recentTerminal = FocusSession::query()
                    ->with('todo:id,title,priority,due_date,category,estimated_minutes,is_completed')
                    ->where('user_id', $user->id)
                    ->whereIn('status', [
                        FocusSession::STATUS_COMPLETED,
                        FocusSession::STATUS_INTERRUPTED,
                    ])
                    ->where('updated_at', '>=', $now->copy()->subSeconds(120))
                    ->orderByDesc('updated_at')
                    ->orderByDesc('id')
                    ->first();
            }

            return [
                'active_session' => $active ? $this->serializeSession($active, $now) : null,
                'recently_completed_session' => $justCompleted
                    ? $this->serializeSession($justCompleted, $now)
                    : null,
                'recent_terminal_session' => $recentTerminal
                    ? $this->serializeSession($recentTerminal, $now)
                    : null,
                'preferences' => $this->serializePreferences($preference),
                'break_suggestion' => $this->buildBreakSuggestion($preference, $recentTerminal),
                'daily_summary' => $this->buildDailySummary($user->id, $preference),
                'server_now' => $now->toIso8601String(),
            ];
        });
    }

    public function startSession(User $user, array $validated): array
    {
        return DB::transaction(function () use ($user, $validated) {
            $now = now();
            $preference = $this->lockUserAndPreferences($user->id);
            $reconciled = $this->reconcileActive($user->id, $preference, $now);
            $preference->refresh();

            if ($reconciled['active']) {
                throw new HttpResponseException(response()->json([
                    'message' => 'You already have an active or paused focus session. Resume or end it before starting a new one.',
                    'active_session' => $this->serializeSession($reconciled['active'], $now),
                    'preferences' => $this->serializePreferences($preference),
                    'server_now' => $now->toIso8601String(),
                ], 409));
            }

            $sessionType = $validated['session_type'];
            $todo = null;

            if (!empty($validated['todo_id'])) {
                $todo = Todo::query()
                    ->where('user_id', $user->id)
                    ->find($validated['todo_id']);

                if (!$todo) {
                    throw ValidationException::withMessages([
                        'todo_id' => ['The selected task was not found.'],
                    ]);
                }

                if ($sessionType === FocusSession::TYPE_FOCUS && $todo->is_completed) {
                    throw ValidationException::withMessages([
                        'todo_id' => ['Completed tasks cannot be selected for a new focus session.'],
                    ]);
                }
            }

            if ($sessionType !== FocusSession::TYPE_FOCUS) {
                $todo = null;
            }

            $defaultMinutes = match ($sessionType) {
                FocusSession::TYPE_SHORT_BREAK => $preference->short_break_minutes,
                FocusSession::TYPE_LONG_BREAK => $preference->long_break_minutes,
                default => $preference->focus_duration_minutes,
            };

            $durationMinutes = (int) ($validated['duration_minutes'] ?? $defaultMinutes);
            $plannedSeconds = max(60, $durationMinutes * 60);

            if (
                $sessionType === FocusSession::TYPE_FOCUS &&
                (int) $preference->completed_focus_in_cycle >= 4
            ) {
                $preference->completed_focus_in_cycle = 0;
                $preference->save();
            }

            $cyclePosition = $sessionType === FocusSession::TYPE_FOCUS
                ? min(4, ((int) $preference->completed_focus_in_cycle) + 1)
                : max(1, min(4, (int) $preference->completed_focus_in_cycle));

            $session = FocusSession::create([
                'user_id' => $user->id,
                'todo_id' => $todo?->id,
                'session_type' => $sessionType,
                'planned_duration_seconds' => $plannedSeconds,
                'accumulated_seconds' => 0,
                'actual_focused_seconds' => 0,
                'started_at' => $now,
                'last_resumed_at' => $now,
                'paused_at' => null,
                'ended_at' => null,
                'status' => FocusSession::STATUS_RUNNING,
                'cycle_position' => $cyclePosition,
            ]);

            if ($sessionType === FocusSession::TYPE_FOCUS) {
                ActivityLog::create([
                    'user_id' => $user->id,
                    'todo_id' => $todo?->id,
                    'activity_type' => 'focus_started',
                ]);
            }

            $session->load('todo:id,title,priority,due_date,category,estimated_minutes,is_completed');

            return [
                'message' => $sessionType === FocusSession::TYPE_FOCUS
                    ? 'Focus session started.'
                    : 'Break session started.',
                'session' => $this->serializeSession($session, $now),
                'preferences' => $this->serializePreferences($preference),
                'daily_summary' => $this->buildDailySummary($user->id, $preference),
                'server_now' => $now->toIso8601String(),
            ];
        });
    }

    public function pauseSession(User $user, int $sessionId): array
    {
        return DB::transaction(function () use ($user, $sessionId) {
            $now = now();
            $preference = $this->lockUserAndPreferences($user->id);
            $this->reconcileActive($user->id, $preference, $now);

            $session = FocusSession::query()
                ->with('todo:id,title,priority,due_date,category,estimated_minutes,is_completed')
                ->where('user_id', $user->id)
                ->lockForUpdate()
                ->findOrFail($sessionId);

            if ($session->status !== FocusSession::STATUS_RUNNING) {
                throw new HttpResponseException(response()->json([
                    'message' => 'Only a running session can be paused.',
                    'session' => $this->serializeSession($session, $now),
                ], 422));
            }

            $elapsed = $this->calculateElapsedSeconds($session, $now);

            $session->accumulated_seconds = $elapsed;
            $session->last_resumed_at = null;
            $session->paused_at = $now;
            $session->status = FocusSession::STATUS_PAUSED;
            $session->save();

            return [
                'message' => 'Session paused.',
                'session' => $this->serializeSession($session, $now),
                'preferences' => $this->serializePreferences($preference),
                'daily_summary' => $this->buildDailySummary($user->id, $preference),
                'server_now' => $now->toIso8601String(),
            ];
        });
    }

    public function resumeSession(User $user, int $sessionId): array
    {
        return DB::transaction(function () use ($user, $sessionId) {
            $now = now();
            $preference = $this->lockUserAndPreferences($user->id);

            $session = FocusSession::query()
                ->with('todo:id,title,priority,due_date,category,estimated_minutes,is_completed')
                ->where('user_id', $user->id)
                ->lockForUpdate()
                ->findOrFail($sessionId);

            if ($session->status !== FocusSession::STATUS_PAUSED) {
                throw new HttpResponseException(response()->json([
                    'message' => 'Only a paused session can be resumed.',
                    'session' => $this->serializeSession($session, $now),
                ], 422));
            }

            if ($session->accumulated_seconds >= $session->planned_duration_seconds) {
                $session->status = FocusSession::STATUS_RUNNING;
                $this->finalizeAsCompleted($session, $preference, $now);
                $preference->refresh();

                return [
                    'message' => 'Session completed.',
                    'completed' => true,
                    'session' => $this->serializeSession($session, $now),
                    'preferences' => $this->serializePreferences($preference),
                    'break_suggestion' => $this->buildBreakSuggestion($preference, $session),
                    'daily_summary' => $this->buildDailySummary($user->id, $preference),
                    'server_now' => $now->toIso8601String(),
                ];
            }

            $session->last_resumed_at = $now;
            $session->paused_at = null;
            $session->status = FocusSession::STATUS_RUNNING;
            $session->save();

            return [
                'message' => 'Session resumed.',
                'completed' => false,
                'session' => $this->serializeSession($session, $now),
                'preferences' => $this->serializePreferences($preference),
                'daily_summary' => $this->buildDailySummary($user->id, $preference),
                'server_now' => $now->toIso8601String(),
            ];
        });
    }

    public function completeSession(User $user, int $sessionId): array
    {
        return DB::transaction(function () use ($user, $sessionId) {
            $now = now();
            $preference = $this->lockUserAndPreferences($user->id);

            $session = FocusSession::query()
                ->with('todo:id,title,priority,due_date,category,estimated_minutes,is_completed')
                ->where('user_id', $user->id)
                ->lockForUpdate()
                ->findOrFail($sessionId);

            if ($session->status === FocusSession::STATUS_COMPLETED) {
                return [
                    'message' => 'Session already completed.',
                    'completed' => true,
                    'session' => $this->serializeSession($session, $now),
                    'preferences' => $this->serializePreferences($preference),
                    'break_suggestion' => $this->buildBreakSuggestion($preference, $session),
                    'daily_summary' => $this->buildDailySummary($user->id, $preference),
                    'server_now' => $now->toIso8601String(),
                ];
            }

            if ($session->status !== FocusSession::STATUS_RUNNING) {
                throw new HttpResponseException(response()->json([
                    'message' => 'Only a running session can be completed.',
                    'session' => $this->serializeSession($session, $now),
                ], 422));
            }

            $remaining = $this->calculateRemainingSeconds($session, $now);

            // Never complete early just because a client timer ticked ahead of server time.
            if ($remaining > 0) {
                return [
                    'message' => 'Session is still in progress.',
                    'completed' => false,
                    'session' => $this->serializeSession($session, $now),
                    'preferences' => $this->serializePreferences($preference),
                    'daily_summary' => $this->buildDailySummary($user->id, $preference),
                    'server_now' => $now->toIso8601String(),
                ];
            }

            $remainingAtResume = max(
                0,
                $session->planned_duration_seconds - $session->accumulated_seconds
            );
            $expectedEnd = $session->last_resumed_at
                ? $session->last_resumed_at->copy()->addSeconds($remainingAtResume)
                : $now;

            $this->finalizeAsCompleted($session, $preference, $expectedEnd);
            $preference->refresh();

            return [
                'message' => $session->session_type === FocusSession::TYPE_FOCUS
                    ? 'Focus session completed!'
                    : 'Break completed!',
                'completed' => true,
                'session' => $this->serializeSession($session, $now),
                'preferences' => $this->serializePreferences($preference),
                'break_suggestion' => $this->buildBreakSuggestion($preference, $session),
                'daily_summary' => $this->buildDailySummary($user->id, $preference),
                'server_now' => $now->toIso8601String(),
            ];
        });
    }

    public function endSession(User $user, int $sessionId): array
    {
        return DB::transaction(function () use ($user, $sessionId) {
            $now = now();
            $preference = $this->lockUserAndPreferences($user->id);
            $this->reconcileActive($user->id, $preference, $now);
            $preference->refresh();

            $session = FocusSession::query()
                ->with('todo:id,title,priority,due_date,category,estimated_minutes,is_completed')
                ->where('user_id', $user->id)
                ->lockForUpdate()
                ->findOrFail($sessionId);

            if ($session->status === FocusSession::STATUS_COMPLETED) {
                return [
                    'message' => 'Session already completed.',
                    'session' => $this->serializeSession($session, $now),
                    'preferences' => $this->serializePreferences($preference),
                    'break_suggestion' => $this->buildBreakSuggestion($preference, $session),
                    'daily_summary' => $this->buildDailySummary($user->id, $preference),
                    'server_now' => $now->toIso8601String(),
                ];
            }

            if (!$session->isActive()) {
                throw new HttpResponseException(response()->json([
                    'message' => 'This session has already ended.',
                    'session' => $this->serializeSession($session, $now),
                ], 422));
            }

            $elapsed = $this->calculateElapsedSeconds($session, $now);
            $session->accumulated_seconds = $elapsed;
            $session->last_resumed_at = null;
            $session->paused_at = null;
            $session->ended_at = $now;

            if ($session->session_type === FocusSession::TYPE_FOCUS && $elapsed > 0) {
                $session->status = FocusSession::STATUS_INTERRUPTED;
                $session->actual_focused_seconds = $elapsed;

                ActivityLog::create([
                    'user_id' => $user->id,
                    'todo_id' => $session->todo_id,
                    'activity_type' => 'focus_interrupted',
                ]);
            } else {
                $session->status = FocusSession::STATUS_CANCELLED;
                $session->actual_focused_seconds = 0;
            }

            $session->save();

            if ($session->status === FocusSession::STATUS_INTERRUPTED) {
                app(NotificationService::class)->notifyFocusInterrupted($session);
            }

            return [
                'message' => $session->status === FocusSession::STATUS_INTERRUPTED
                    ? 'Focus session ended early and elapsed focus time was saved.'
                    : 'Session cancelled.',
                'session' => $this->serializeSession($session, $now),
                'preferences' => $this->serializePreferences($preference),
                'daily_summary' => $this->buildDailySummary($user->id, $preference),
                'server_now' => $now->toIso8601String(),
            ];
        });
    }

    public function updatePreferences(User $user, array $validated): array
    {
        return DB::transaction(function () use ($user, $validated) {
            $preference = $this->lockUserAndPreferences($user->id);
            $preference->fill($validated);
            $preference->save();

            return [
                'message' => 'Focus preferences updated.',
                'preferences' => $this->serializePreferences($preference),
                'daily_summary' => $this->buildDailySummary($user->id, $preference),
            ];
        });
    }

    public function buildDailySummary(int $userId, FocusPreference $preference): array
    {
        $startOfDay = today()->startOfDay();
        $endOfDay = today()->endOfDay();

        $focusToday = FocusSession::query()
            ->where('user_id', $userId)
            ->where('session_type', FocusSession::TYPE_FOCUS)
            ->whereIn('status', [
                FocusSession::STATUS_COMPLETED,
                FocusSession::STATUS_INTERRUPTED,
            ])
            ->whereBetween('ended_at', [$startOfDay, $endOfDay])
            ->get(['status', 'actual_focused_seconds']);

        $focusedSeconds = (int) $focusToday->sum('actual_focused_seconds');
        $completedCount = $focusToday
            ->where('status', FocusSession::STATUS_COMPLETED)
            ->count();

        $goalMinutes = max(1, (int) $preference->daily_goal_minutes);
        $goalSeconds = $goalMinutes * 60;
        $focusedMinutes = round($focusedSeconds / 60, 1);
        $remainingMinutes = round(max(0, ($goalSeconds - $focusedSeconds) / 60), 1);
        $progressPercent = round(($focusedSeconds / $goalSeconds) * 100, 1);

        return [
            'date' => today()->toDateString(),
            'daily_goal_minutes' => $goalMinutes,
            'focused_seconds' => $focusedSeconds,
            'focused_minutes' => $focusedMinutes,
            'remaining_minutes' => $remainingMinutes,
            'progress_percent' => $progressPercent,
            'completed_sessions_count' => $completedCount,
        ];
    }

    public function getHistory(User $user, int $limit = 30, int $offset = 0): array
    {
        $safeLimit = max(1, min(100, $limit));
        $safeOffset = max(0, $offset);

        $baseQuery = FocusSession::query()
            ->where('user_id', $user->id)
            ->whereNotIn('status', [
                FocusSession::STATUS_RUNNING,
                FocusSession::STATUS_PAUSED,
            ]);

        $totalSessions = (clone $baseQuery)->count();

        $sessions = (clone $baseQuery)
            ->with([
                'todo' => fn ($query) => $query->withTrashed()->select('id', 'title', 'priority', 'category'),
            ])
            ->orderByDesc('started_at')
            ->orderByDesc('id')
            ->offset($safeOffset)
            ->limit($safeLimit)
            ->get()
            ->map(function (FocusSession $session) {
                $sessionDate = ($session->ended_at ?? $session->started_at)
                    ?->copy()
                    ->timezone(config('app.timezone'))
                    ->toDateString();

                return [
                    'id' => $session->id,
                    'todo_id' => $session->todo_id,
                    'todo_title' => $session->todo?->title,
                    'session_type' => $session->session_type,
                    'planned_duration_seconds' => $session->planned_duration_seconds,
                    'planned_duration_minutes' => (int) round($session->planned_duration_seconds / 60),
                    'actual_focused_seconds' => $session->actual_focused_seconds,
                    'actual_focused_minutes' => round($session->actual_focused_seconds / 60, 1),
                    'elapsed_seconds' => $session->accumulated_seconds,
                    'status' => $session->status,
                    'session_date' => $sessionDate,
                    'started_at' => $session->started_at?->toIso8601String(),
                    'ended_at' => $session->ended_at?->toIso8601String(),
                ];
            });

        $dailyTotals = FocusSession::query()
            ->where('user_id', $user->id)
            ->where('session_type', FocusSession::TYPE_FOCUS)
            ->whereIn('status', [
                FocusSession::STATUS_COMPLETED,
                FocusSession::STATUS_INTERRUPTED,
            ])
            ->where('ended_at', '>=', today()->subDays(13)->startOfDay())
            ->get(['ended_at', 'actual_focused_seconds', 'status'])
            ->groupBy(function (FocusSession $session) {
                return $session->ended_at
                    ->copy()
                    ->timezone(config('app.timezone'))
                    ->toDateString();
            })
            ->map(function ($group, $date) {
                $seconds = (int) $group->sum('actual_focused_seconds');
                return [
                    'date' => $date,
                    'focused_seconds' => $seconds,
                    'focused_minutes' => round($seconds / 60, 1),
                    'completed_sessions' => $group->where('status', FocusSession::STATUS_COMPLETED)->count(),
                ];
            })
            ->sortByDesc('date')
            ->values();

        return [
            'sessions' => $sessions,
            'daily_totals' => $dailyTotals,
            'total_sessions' => $totalSessions,
            'has_more' => ($safeOffset + $sessions->count()) < $totalSessions,
        ];
    }

    public function getWeeklyReport(User $user): array
    {
        $now = now();
        $weekStart = $now->copy()->startOfWeek(Carbon::MONDAY)->startOfDay();
        $weekEnd = $now->copy()->endOfWeek(Carbon::SUNDAY)->endOfDay();

        $focusSessions = FocusSession::query()
            ->with([
                'todo' => fn ($query) => $query->withTrashed()->select('id', 'title', 'priority', 'category'),
            ])
            ->where('user_id', $user->id)
            ->where('session_type', FocusSession::TYPE_FOCUS)
            ->whereIn('status', [
                FocusSession::STATUS_COMPLETED,
                FocusSession::STATUS_INTERRUPTED,
            ])
            ->whereBetween('ended_at', [$weekStart, $weekEnd])
            ->get();

        $completedBreakSessions = FocusSession::query()
            ->where('user_id', $user->id)
            ->whereIn('session_type', [
                FocusSession::TYPE_SHORT_BREAK,
                FocusSession::TYPE_LONG_BREAK,
            ])
            ->where('status', FocusSession::STATUS_COMPLETED)
            ->whereBetween('ended_at', [$weekStart, $weekEnd])
            ->get(['accumulated_seconds']);

        $totalFocusedSeconds = (int) $focusSessions->sum('actual_focused_seconds');
        $totalFocusedMinutes = round($totalFocusedSeconds / 60, 1);
        $completedFocusCount = $focusSessions
            ->where('status', FocusSession::STATUS_COMPLETED)
            ->count();

        $totalBreakSeconds = (int) $completedBreakSessions->sum('accumulated_seconds');
        $totalBreakMinutes = round($totalBreakSeconds / 60, 1);

        $daysElapsed = max(1, min(7, ((int) floor($weekStart->diffInDays(today()->startOfDay()))) + 1));
        $averageDailySeconds = (int) round($totalFocusedSeconds / $daysElapsed);
        $averageDailyMinutes = round(($totalFocusedSeconds / 60) / $daysElapsed, 1);

        $byDate = $focusSessions->groupBy(function (FocusSession $session) {
            return $session->ended_at
                ->copy()
                ->timezone(config('app.timezone'))
                ->toDateString();
        });

        $dailyBreakdown = [];
        for ($i = 0; $i < 7; $i++) {
            $date = $weekStart->copy()->addDays($i);
            $dateKey = $date->toDateString();
            $dayGroup = $byDate->get($dateKey, collect());
            $seconds = (int) $dayGroup->sum('actual_focused_seconds');

            $dailyBreakdown[] = [
                'date' => $dateKey,
                'day' => $date->format('D'),
                'focused_seconds' => $seconds,
                'focused_minutes' => round($seconds / 60, 1),
                'completed_sessions' => $dayGroup
                    ->where('status', FocusSession::STATUS_COMPLETED)
                    ->count(),
            ];
        }

        $bestDay = collect($dailyBreakdown)
            ->filter(fn (array $day) => $day['focused_seconds'] > 0)
            ->sortByDesc('focused_seconds')
            ->first();

        $byTask = $focusSessions
            ->groupBy(fn (FocusSession $session) => $session->todo_id ?? 'general')
            ->map(function ($group, $key) {
                $first = $group->first();
                $seconds = (int) $group->sum('actual_focused_seconds');

                return [
                    'todo_id' => $key === 'general' ? null : (int) $key,
                    'title' => $key === 'general'
                        ? 'General Focus'
                        : ($first->todo?->title ?? 'Deleted Task'),
                    'focused_seconds' => $seconds,
                    'focused_minutes' => round($seconds / 60, 1),
                    'sessions_count' => $group->count(),
                ];
            })
            ->sortByDesc('focused_seconds')
            ->values();

        return [
            'week_start' => $weekStart->toDateString(),
            'week_end' => $weekEnd->toDateString(),
            'total_focused_seconds' => $totalFocusedSeconds,
            'total_focused_minutes' => $totalFocusedMinutes,
            'completed_sessions_count' => $completedFocusCount,
            'average_daily_seconds' => $averageDailySeconds,
            'average_daily_minutes' => $averageDailyMinutes,
            'total_break_seconds' => $totalBreakSeconds,
            'total_break_minutes' => $totalBreakMinutes,
            'break_sessions_count' => $completedBreakSessions->count(),
            'best_day' => $bestDay,
            'daily_breakdown' => $dailyBreakdown,
            'by_task' => $byTask,
        ];
    }

    public function serializeSession(FocusSession $session, ?CarbonInterface $at = null): array
    {
        $now = $at ?? now();
        $elapsed = $this->calculateElapsedSeconds($session, $now);
        $remaining = max(0, $session->planned_duration_seconds - $elapsed);

        $endsAt = null;
        if ($session->status === FocusSession::STATUS_RUNNING) {
            $endsAt = $now->copy()->addSeconds($remaining)->toIso8601String();
        }

        return [
            'id' => $session->id,
            'todo_id' => $session->todo_id,
            'todo' => $session->todo ? [
                'id' => $session->todo->id,
                'title' => $session->todo->title,
                'priority' => $session->todo->priority,
                'due_date' => $session->todo->due_date?->format('Y-m-d'),
                'category' => $session->todo->category,
                'estimated_minutes' => $session->todo->estimated_minutes,
                'is_completed' => (bool) $session->todo->is_completed,
            ] : null,
            'session_type' => $session->session_type,
            'planned_duration_seconds' => $session->planned_duration_seconds,
            'accumulated_seconds' => $session->accumulated_seconds,
            'actual_focused_seconds' => $session->actual_focused_seconds,
            'elapsed_seconds' => $elapsed,
            'remaining_seconds' => $remaining,
            'status' => $session->status,
            'cycle_position' => $session->cycle_position,
            'started_at' => $session->started_at?->toIso8601String(),
            'last_resumed_at' => $session->last_resumed_at?->toIso8601String(),
            'paused_at' => $session->paused_at?->toIso8601String(),
            'ended_at' => $session->ended_at?->toIso8601String(),
            'ends_at' => $endsAt,
        ];
    }

    public function serializePreferences(FocusPreference $preference): array
    {
        return [
            'focus_duration_minutes' => (int) $preference->focus_duration_minutes,
            'short_break_minutes' => (int) $preference->short_break_minutes,
            'long_break_minutes' => (int) $preference->long_break_minutes,
            'daily_goal_minutes' => (int) $preference->daily_goal_minutes,
            'completed_focus_in_cycle' => (int) $preference->completed_focus_in_cycle,
            'sound_enabled' => (bool) $preference->sound_enabled,
            'reminder_enabled' => (bool) $preference->reminder_enabled,
            'reminder_time' => substr((string) $preference->reminder_time, 0, 5),
        ];
    }

    private function buildBreakSuggestion(
        FocusPreference $preference,
        ?FocusSession $justCompleted
    ): ?array {
        if (
            !$justCompleted ||
            $justCompleted->status !== FocusSession::STATUS_COMPLETED ||
            $justCompleted->session_type !== FocusSession::TYPE_FOCUS
        ) {
            return null;
        }

        $cycleCount = (int) $preference->completed_focus_in_cycle;
        $isLongBreak = $cycleCount >= 4;

        return [
            'session_type' => $isLongBreak
                ? FocusSession::TYPE_LONG_BREAK
                : FocusSession::TYPE_SHORT_BREAK,
            'duration_minutes' => $isLongBreak
                ? (int) $preference->long_break_minutes
                : (int) $preference->short_break_minutes,
            'completed_focus_in_cycle' => $cycleCount,
        ];
    }
}
