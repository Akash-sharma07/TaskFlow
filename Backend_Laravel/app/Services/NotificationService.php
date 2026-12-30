<?php

namespace App\Services;

use App\Models\FocusSession;
use App\Models\Todo;
use App\Models\UserNotification;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Throwable;

class NotificationService
{
    /**
     * Safely create a notification. When $eventKey is provided, insertOrIgnore
     * guarantees idempotency across concurrent schedulers without aborting
     * an outer PostgreSQL transaction.
     *
     * Returns true when a new notification row was inserted.
     */
    public function createOnce(
        int $userId,
        string $type,
        string $title,
        string $message,
        array $data = [],
        ?string $eventKey = null
    ): bool {
        if ($userId <= 0 || !in_array($type, UserNotification::ALL_TYPES, true)) {
            return false;
        }

        $now = now();
        $safeTitle = mb_substr(trim($title), 0, 180);
        $safeMessage = trim($message);

        if ($eventKey !== null) {
            $safeKey = mb_substr($eventKey, 0, 191);

            $inserted = DB::table('notifications')->insertOrIgnore([
                'user_id' => $userId,
                'type' => $type,
                'title' => $safeTitle,
                'message' => $safeMessage,
                'data' => json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                'event_key' => $safeKey,
                'seen_at' => null,
                'read_at' => null,
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            if ($inserted > 0) {
                $this->recordModuleOutcome(true);
            }

            return $inserted > 0;
        }

        UserNotification::create([
            'user_id' => $userId,
            'type' => $type,
            'title' => $safeTitle,
            'message' => $safeMessage,
            'data' => $data,
            'event_key' => null,
            'seen_at' => null,
            'read_at' => null,
        ]);

        $this->recordModuleOutcome(true);

        return true;
    }

    private function recordModuleOutcome(bool $succeeded, ?string $error = null): void
    {
        try {
            app(SystemModuleMonitorService::class)->recordOutcome('notifications', $succeeded, $error);
        } catch (Throwable) {
            // Never disrupt notification creation.
        }
    }

    public function notifyReminder(Todo $todo): bool
    {
        $dueDate = $this->dateString($todo->due_date);
        $reminderTime = $todo->reminder_time
            ? substr((string) $todo->reminder_time, 0, 5)
            : '09:00';

        $formattedTime = $this->formatTimeLabel($reminderTime);
        $eventKey = "reminder:{$todo->id}:{$dueDate}:{$reminderTime}";

        return $this->createOnce(
            (int) $todo->user_id,
            UserNotification::TYPE_REMINDER,
            'Task Reminder',
            "\"{$todo->title}\" is scheduled for reminder at {$formattedTime}.",
            [
                'todo_id' => (int) $todo->id,
                'todo_title' => (string) $todo->title,
                'due_date' => $dueDate,
                'reminder_time' => $reminderTime,
                'route' => "/tasks/{$todo->id}",
            ],
            $eventKey
        );
    }

    public function evaluateDeadlineForTodo(Todo $todo): bool
    {
        if ($todo->is_completed || !$todo->due_date || $todo->trashed()) {
            return false;
        }

        $dueDate = $this->dateString($todo->due_date);
        if ($dueDate === '') {
            return false;
        }

        $timezone = config('app.timezone', 'Asia/Kolkata');
        $today = Carbon::today($timezone)->toDateString();
        $tomorrow = Carbon::today($timezone)->addDay()->toDateString();

        if ($dueDate < $today) {
            return $this->notifyOverdue($todo);
        }

        if ($dueDate === $today) {
            return $this->notifyDueToday($todo);
        }

        if ($dueDate === $tomorrow) {
            return $this->notifyUpcoming($todo);
        }

        return false;
    }

    public function notifyOverdue(Todo $todo): bool
    {
        if ($todo->is_completed || !$todo->due_date || $todo->trashed()) {
            return false;
        }

        $dueDate = $this->dateString($todo->due_date);
        $eventKey = "overdue:{$todo->id}:{$dueDate}";

        return $this->createOnce(
            (int) $todo->user_id,
            UserNotification::TYPE_OVERDUE,
            'Task Overdue',
            "{$todo->title} is overdue. Please review and complete it.",
            [
                'todo_id' => (int) $todo->id,
                'todo_title' => (string) $todo->title,
                'due_date' => $dueDate,
                'route' => "/tasks/{$todo->id}",
            ],
            $eventKey
        );
    }

    public function notifyDueToday(Todo $todo): bool
    {
        if ($todo->is_completed || !$todo->due_date || $todo->trashed()) {
            return false;
        }

        $dueDate = $this->dateString($todo->due_date);
        $eventKey = "due_today:{$todo->id}:{$dueDate}";

        return $this->createOnce(
            (int) $todo->user_id,
            UserNotification::TYPE_UPCOMING,
            'Task Due Today',
            "{$todo->title} is scheduled for today. Don't forget to complete it!",
            [
                'todo_id' => (int) $todo->id,
                'todo_title' => (string) $todo->title,
                'due_date' => $dueDate,
                'route' => "/tasks/{$todo->id}",
            ],
            $eventKey
        );
    }

    public function notifyUpcoming(Todo $todo): bool
    {
        if ($todo->is_completed || !$todo->due_date || $todo->trashed()) {
            return false;
        }

        $dueDate = $this->dateString($todo->due_date);
        $eventKey = "upcoming:{$todo->id}:{$dueDate}";

        return $this->createOnce(
            (int) $todo->user_id,
            UserNotification::TYPE_UPCOMING,
            'Upcoming Deadline',
            "{$todo->title} is due tomorrow. Make sure you are prepared!",
            [
                'todo_id' => (int) $todo->id,
                'todo_title' => (string) $todo->title,
                'due_date' => $dueDate,
                'route' => "/tasks/{$todo->id}",
            ],
            $eventKey
        );
    }

    public function notifyFocusCompleted(FocusSession $session): bool
    {
        try {
            $session->loadMissing('todo:id,title');
            $durationLabel = $this->formatDurationMinutes((int) $session->planned_duration_seconds);
            $todoTitle = $session->todo?->title;

            if ($session->session_type === FocusSession::TYPE_FOCUS) {
                $title = 'Focus Session Completed';
                $message = $todoTitle
                    ? "Great work! You completed a {$durationLabel} focus session on \"{$todoTitle}\"."
                    : "Great work! You completed a {$durationLabel} focus session.";
            } elseif ($session->session_type === FocusSession::TYPE_LONG_BREAK) {
                $title = 'Long Break Completed';
                $message = "Your {$durationLabel} long break is finished. Ready for the next cycle?";
            } else {
                $title = 'Short Break Completed';
                $message = "Your {$durationLabel} short break is finished. Ready to refocus?";
            }

            $data = [
                'focus_session_id' => (int) $session->id,
                'session_type' => (string) $session->session_type,
                'duration_seconds' => (int) $session->planned_duration_seconds,
                'route' => '/focus',
            ];

            if ($session->todo_id) {
                $data['todo_id'] = (int) $session->todo_id;
                $data['todo_title'] = $todoTitle;
            }

            return $this->createOnce(
                (int) $session->user_id,
                UserNotification::TYPE_FOCUS,
                $title,
                $message,
                $data,
                "focus:{$session->id}:completed"
            );
        } catch (Throwable $e) {
            report($e);
            return false;
        }
    }

    public function notifyFocusInterrupted(FocusSession $session): bool
    {
        try {
            if ($session->session_type !== FocusSession::TYPE_FOCUS) {
                return false;
            }

            $elapsed = (int) $session->actual_focused_seconds;
            if ($elapsed <= 0) {
                return false;
            }

            $session->loadMissing('todo:id,title');
            $elapsedLabel = $this->formatDurationExact($elapsed);
            $todoTitle = $session->todo?->title;

            $message = $todoTitle
                ? "Focus session on \"{$todoTitle}\" ended early after {$elapsedLabel}. Your focused time was saved."
                : "Focus session ended early after {$elapsedLabel}. Your focused time was saved.";

            $data = [
                'focus_session_id' => (int) $session->id,
                'session_type' => (string) $session->session_type,
                'actual_focused_seconds' => $elapsed,
                'route' => '/focus',
            ];

            if ($session->todo_id) {
                $data['todo_id'] = (int) $session->todo_id;
                $data['todo_title'] = $todoTitle;
            }

            return $this->createOnce(
                (int) $session->user_id,
                UserNotification::TYPE_FOCUS,
                'Focus Session Interrupted',
                $message,
                $data,
                "focus:{$session->id}:interrupted"
            );
        } catch (Throwable $e) {
            report($e);
            return false;
        }
    }

    public function notifyTaskCompleted(Todo $todo): bool
    {
        try {
            $stamp = ($todo->completed_at ?: now())->format('Y-m-d\TH:i:s');

            return $this->createOnce(
                (int) $todo->user_id,
                UserNotification::TYPE_TASK_UPDATE,
                'Task Completed',
                "You marked \"{$todo->title}\" as completed.",
                [
                    'todo_id' => (int) $todo->id,
                    'todo_title' => (string) $todo->title,
                    'event' => 'completed',
                    'route' => "/tasks/{$todo->id}",
                ],
                "task_completed:{$todo->id}:{$stamp}"
            );
        } catch (Throwable $e) {
            report($e);
            return false;
        }
    }

    public function notifyTaskRestored(Todo $todo): bool
    {
        try {
            $stamp = now()->format('Y-m-d\TH:i:s');

            return $this->createOnce(
                (int) $todo->user_id,
                UserNotification::TYPE_TASK_UPDATE,
                'Task Restored',
                "\"{$todo->title}\" was restored from Trash.",
                [
                    'todo_id' => (int) $todo->id,
                    'todo_title' => (string) $todo->title,
                    'event' => 'restored',
                    'route' => "/tasks/{$todo->id}",
                ],
                "task_restored:{$todo->id}:{$stamp}"
            );
        } catch (Throwable $e) {
            report($e);
            return false;
        }
    }

    private function dateString(mixed $date): string
    {
        if ($date instanceof Carbon) {
            return $date->toDateString();
        }

        return substr((string) $date, 0, 10);
    }

    private function formatDateLabel(string $dateString): string
    {
        try {
            return Carbon::createFromFormat('Y-m-d', $dateString)->format('M j, Y');
        } catch (Throwable) {
            return $dateString;
        }
    }

    private function formatTimeLabel(string $time): string
    {
        try {
            return Carbon::createFromFormat('H:i', substr($time, 0, 5))->format('g:i A');
        } catch (Throwable) {
            return $time;
        }
    }

    private function formatDurationMinutes(int $seconds): string
    {
        $minutes = max(1, (int) round($seconds / 60));
        if ($minutes < 60) {
            return "{$minutes} min";
        }
        $hours = intdiv($minutes, 60);
        $rem = $minutes % 60;

        return $rem > 0 ? "{$hours} hr {$rem} min" : "{$hours} hr";
    }

    private function formatDurationExact(int $seconds): string
    {
        $safe = max(1, $seconds);
        if ($safe < 60) {
            return "{$safe}s";
        }
        $hours = intdiv($safe, 3600);
        $minutes = intdiv($safe % 3600, 60);
        $secs = $safe % 60;

        if ($hours > 0) {
            return $minutes > 0 ? "{$hours}h {$minutes}m" : "{$hours}h";
        }

        return $secs > 0 ? "{$minutes}m {$secs}s" : "{$minutes}m";
    }
}
