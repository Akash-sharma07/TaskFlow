<?php

namespace App\Console\Commands;

use App\Models\Todo;
use App\Models\User;
use App\Services\NotificationService;
use Carbon\Carbon;
use Illuminate\Console\Command;

class CheckTaskDeadlines extends Command
{
    protected $signature = 'app:check-task-deadlines';

    protected $description = 'Backup check to create in-app notifications for overdue, due-today, and upcoming pending tasks';

    public function handle(NotificationService $notificationService): int
    {
        $timezone = config('app.timezone', 'Asia/Kolkata');
        $today = Carbon::today($timezone)->toDateString();
        $tomorrow = Carbon::today($timezone)->addDay()->toDateString();

        $overdueCreated = 0;
        $dueTodayCreated = 0;
        $upcomingCreated = 0;

        Todo::query()
            ->where('is_completed', false)
            ->whereNotNull('due_date')
            ->whereDate('due_date', '<=', $tomorrow)
            ->whereHas('user', fn ($q) => $q->where('status', User::STATUS_ACTIVE))
            ->orderBy('id')
            ->chunkById(100, function ($todos) use ($notificationService, $today, $tomorrow, &$overdueCreated, &$dueTodayCreated, &$upcomingCreated) {
                foreach ($todos as $todo) {
                    $created = $notificationService->evaluateDeadlineForTodo($todo);
                    if (!$created || !$todo->due_date) {
                        continue;
                    }

                    $dueDate = Carbon::parse($todo->due_date)->toDateString();
                    if ($dueDate < $today) {
                        $overdueCreated++;
                    } elseif ($dueDate === $today) {
                        $dueTodayCreated++;
                    } elseif ($dueDate === $tomorrow) {
                        $upcomingCreated++;
                    }
                }
            });

        $this->info("Deadlines checked. Overdue: {$overdueCreated}, Due Today: {$dueTodayCreated}, Upcoming: {$upcomingCreated}.");

        return self::SUCCESS;
    }
}
