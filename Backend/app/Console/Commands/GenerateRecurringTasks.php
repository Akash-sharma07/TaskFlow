<?php

namespace App\Console\Commands;

use App\Models\RecurringTask;
use App\Models\User;
use App\Services\RecurringTaskGenerator;
use App\Services\SystemHealthService;
use App\Services\SystemModuleMonitorService;
use Illuminate\Console\Command;
use Throwable;

class GenerateRecurringTasks extends Command
{
    protected $signature = 'app:generate-recurring-tasks';

    protected $description = 'Generate scheduled recurring todo occurrences';

    public function handle(
        RecurringTaskGenerator $generator
    ): int {
        $today = today()->startOfDay();

        $generatedCount = 0;
        $failedCount = 0;

        $recurringTaskIds = RecurringTask::query()
            ->where('is_active', true)
            ->whereNotNull('next_occurrence_date')
            ->where('next_occurrence_date', '<=', $today->toDateString())
            ->whereHas('user', fn ($q) => $q->where('status', User::STATUS_ACTIVE))
            ->pluck('id');

        foreach ($recurringTaskIds as $recurringTaskId) {
            try {
                $generatedCount += $generator->generateDueForTask(
                    (int) $recurringTaskId,
                    $today
                );
            } catch (Throwable $exception) {
                $failedCount++;
                report($exception);
                app(SystemModuleMonitorService::class)->recordFailure(
                    'recurring_tasks',
                    'Scheduled recurring task generation failed for a schedule.'
                );
                app(SystemHealthService::class)->recordException($exception, 'recurring_tasks');
                $this->error("Failed generating recurring task ID: {$recurringTaskId}");
            }
        }

        $this->info(
            "Generated {$generatedCount} recurring task occurrence(s)."
        );

        if ($failedCount > 0) {
            $this->warn("Failed generating {$failedCount} recurring schedule(s).");
            return Command::FAILURE;
        }

        app(SystemModuleMonitorService::class)->recordSuccess('recurring_tasks');

        return Command::SUCCESS;
    }
}
