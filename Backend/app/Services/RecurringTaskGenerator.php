<?php

namespace App\Services;

use App\Models\ActivityLog;
use App\Models\RecurringTask;
use Carbon\Carbon;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\DB;
use Throwable;

class RecurringTaskGenerator
{
    public function __construct(
        private readonly RecurringTaskDateCalculator $calculator
    ) {}

    /**
     * Generate all due Todo occurrences up to the given date for one schedule.
     */
    public function generateDueForTask(
        int $recurringTaskId,
        ?CarbonInterface $asOfDate = null
    ): int {
        $today = ($asOfDate ? Carbon::parse($asOfDate) : today())->startOfDay();
        $generatedCount = 0;

        DB::transaction(function () use (
            $recurringTaskId,
            $today,
            &$generatedCount
        ) {
            $recurringTask = RecurringTask::query()
                ->lockForUpdate()
                ->find($recurringTaskId);

            if (!$recurringTask || !$recurringTask->is_active) {
                return;
            }

            if (!in_array(
                $recurringTask->frequency,
                ['daily', 'weekly', 'monthly'],
                true
            )) {
                $recurringTask->update([
                    'is_active' => false,
                    'next_occurrence_date' => null,
                ]);

                return;
            }

            $endDate = $recurringTask->end_date
                ? Carbon::parse($recurringTask->end_date)->startOfDay()
                : null;

            while (
                $recurringTask->next_occurrence_date &&
                Carbon::parse($recurringTask->next_occurrence_date)
                    ->startOfDay()
                    ->lte($today)
            ) {
                $occurrenceCarbon = Carbon::parse(
                    $recurringTask->next_occurrence_date
                )->startOfDay();

                if ($endDate && $occurrenceCarbon->gt($endDate)) {
                    $recurringTask->next_occurrence_date = null;
                    $recurringTask->is_active = false;
                    break;
                }

                $occurrenceDate = $occurrenceCarbon->toDateString();

                // Include soft-deleted occurrences so trashed tasks do not cause duplicate unique key errors.
                $todo = $recurringTask->todos()
                    ->withTrashed()
                    ->firstOrNew([
                        'occurrence_date' => $occurrenceDate,
                    ]);

                if (!$todo->exists) {
                    $todo->fill([
                        'title' => $recurringTask->title,
                        'description' => $recurringTask->description,
                        'priority' => $recurringTask->priority ?: 'medium',
                        'category' => $recurringTask->category,
                        'due_date' => $occurrenceDate,
                        'reminder_time' => $recurringTask->reminder_time,
                        'is_completed' => false,
                        'completed_at' => null,
                        'reminder_sent_at' => null,
                    ]);
                    $todo->user_id = $recurringTask->user_id;
                    $todo->save();
                    $generatedCount++;

                    ActivityLog::create([
                        'user_id' => $recurringTask->user_id,
                        'todo_id' => $todo->id,
                        'activity_type' => 'task_created',
                    ]);

                    try {
                        app(NotificationService::class)->evaluateDeadlineForTodo($todo);
                    } catch (Throwable) {
                        // Do not abort occurrence generation if notification evaluation fails.
                    }
                }

                $nextDate = $this->calculator->nextDate(
                    $recurringTask,
                    $occurrenceDate
                );

                $recurringTask->next_occurrence_date =
                    $nextDate?->toDateString();

                if (!$nextDate) {
                    $recurringTask->is_active = false;
                }
            }

            $recurringTask->save();
        });

        return $generatedCount;
    }
}
