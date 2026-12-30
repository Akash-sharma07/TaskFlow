<?php

namespace App\Console\Commands;

use App\Mail\TodoReminderMail;
use App\Models\Todo;
use App\Models\User;
use App\Services\NotificationService;
use App\Services\SystemHealthService;
use App\Services\SystemModuleMonitorService;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Throwable;

#[\Illuminate\Console\Attributes\Signature('app:send-todo-reminders')]
#[\Illuminate\Console\Attributes\Description('Send scheduled task reminder emails')]
class SendTodoReminders extends Command
{
    public function handle(NotificationService $notificationService): int
    {
        $now = now();
        $currentDate = $now->toDateString();
        $currentTime = $now->format('H:i:s');
        $yesterdayDate = $now->copy()->subDay()->toDateString();
        $includeMidnightRollover = $currentTime < '00:15:00';

        $sentCount = 0;
        $failedCount = 0;

        Todo::query()
            ->with('user')
            ->where('is_completed', false)
            ->where(function ($query) use ($currentDate, $currentTime, $yesterdayDate, $includeMidnightRollover) {
                $query->where(function ($todayQuery) use ($currentDate, $currentTime) {
                    $todayQuery->whereDate('due_date', $currentDate)
                        ->whereTime('reminder_time', '<=', $currentTime);
                });

                if ($includeMidnightRollover) {
                    $query->orWhere(function ($yesterdayQuery) use ($yesterdayDate) {
                        $yesterdayQuery->whereDate('due_date', $yesterdayDate)
                            ->whereTime('reminder_time', '>=', '23:45:00');
                    });
                }
            })
            ->whereNotNull('reminder_time')
            ->whereNull('reminder_sent_at')
            ->whereHas('user', fn ($q) => $q->where('status', User::STATUS_ACTIVE))
            ->chunkById(100, function ($todos) use ($notificationService, &$sentCount, &$failedCount) {

                foreach ($todos as $todo) {
                    // Atomically claim this reminder before SMTP send to prevent duplicate emails across concurrent runners.
                    $claimed = DB::transaction(function () use ($todo) {
                        $locked = Todo::query()
                            ->where('id', $todo->id)
                            ->where('is_completed', false)
                            ->whereNull('reminder_sent_at')
                            ->lockForUpdate()
                            ->first();

                        if (!$locked) {
                            return null;
                        }

                        $locked->reminder_sent_at = now();
                        $locked->save();

                        return $locked;
                    });

                    if (!$claimed) {
                        continue;
                    }

                    // Create persistent in-app notification idempotently even if email delivery fails.
                    try {
                        $notificationService->notifyReminder($todo);
                    } catch (Throwable $exception) {
                        report($exception);
                    }

                    try {
                        Mail::to($todo->user->email)
                            ->send(new TodoReminderMail($todo));

                        app(SystemModuleMonitorService::class)->recordSuccess('email_reminders');
                        $sentCount++;

                        $this->info(
                            "Reminder sent for task: {$todo->title}"
                        );

                    } catch (Throwable $exception) {
                        // Release claim so transient mail failures can be retried cleanly.
                        try {
                            Todo::query()
                                ->where('id', $todo->id)
                                ->update(['reminder_sent_at' => null]);
                        } catch (Throwable) {
                            // Ignore rollback claim errors
                        }

                        report($exception);
                        app(SystemModuleMonitorService::class)->recordFailure(
                            'email_reminders',
                            'Mail delivery handoff failed during scheduled reminder run.'
                        );
                        app(SystemHealthService::class)->recordException($exception, 'email_reminders');

                        $failedCount++;
                        $this->error(
                            "Failed to send reminder for task ID: {$todo->id}"
                        );
                    }
                }
            });

        $this->info("Total reminders sent: {$sentCount}");
        if ($failedCount > 0) {
            $this->warn("Total reminders failed: {$failedCount}");
            return self::FAILURE;
        }

        return self::SUCCESS;
    }
}
