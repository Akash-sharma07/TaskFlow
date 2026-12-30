<?php

namespace App\Services;

use App\Models\RecurringTask;
use Carbon\Carbon;
use Carbon\CarbonInterface;

class RecurringTaskDateCalculator
{
    /**
     * Get the next scheduled date after the supplied date.
     */
    public function nextDate(
        RecurringTask $recurringTask,
        CarbonInterface|string $afterDate
    ): ?Carbon {
        if (!in_array(
            $recurringTask->frequency,
            ['daily', 'weekly', 'monthly'],
            true
        )) {
            return null;
        }

        $startDate = Carbon::parse($recurringTask->start_date)->startOfDay();

        $candidate = Carbon::parse($afterDate)
            ->startOfDay()
            ->addDay();

        // Never return a date before the schedule starts.
        if ($candidate->lt($startDate)) {
            $candidate = $startDate->copy();
        }

        $endDate = $recurringTask->end_date
            ? Carbon::parse($recurringTask->end_date)->startOfDay()
            : null;

        $interval = max(1, (int) $recurringTask->repeat_interval);

        $daysOfWeek = $recurringTask->days_of_week ?? [];

        $daysOfWeek = array_values(array_unique(array_filter(
            array_map('intval', is_array($daysOfWeek) ? $daysOfWeek : []),
            fn (int $day) => $day >= 0 && $day <= 6
        )));

        // If no weekdays are selected, use the start date's weekday.
        if ($recurringTask->frequency === 'weekly' && empty($daysOfWeek)) {
            $daysOfWeek = [$startDate->dayOfWeek];
        }

        while (true) {
            if ($endDate && $candidate->gt($endDate)) {
                return null;
            }

            if ($this->matchesSchedule(
                $candidate,
                $startDate,
                $recurringTask->frequency,
                $interval,
                $daysOfWeek
            )) {
                return $candidate->copy();
            }

            $candidate->addDay();
        }
    }

    /**
     * Project future scheduled occurrence dates within [rangeStart, rangeEnd]
     * without persisting any Todo records.
     *
     * @return array<int, string>
     */
    public function occurrencesInRange(
        RecurringTask $recurringTask,
        CarbonInterface|string $rangeStart,
        CarbonInterface|string $rangeEnd,
        CarbonInterface|string|null $minDate = null
    ): array {
        if (
            !$recurringTask->is_active ||
            !$recurringTask->next_occurrence_date ||
            !in_array(
                $recurringTask->frequency,
                ['daily', 'weekly', 'monthly'],
                true
            )
        ) {
            return [];
        }

        $start = Carbon::parse($rangeStart)->startOfDay();
        $end = Carbon::parse($rangeEnd)->startOfDay();
        $nextDue = Carbon::parse($recurringTask->next_occurrence_date)->startOfDay();

        $effectiveMin = $minDate
            ? Carbon::parse($minDate)->startOfDay()
            : $nextDue->copy();

        if ($nextDue->gt($effectiveMin)) {
            $effectiveMin = $nextDue->copy();
        }

        if ($start->gt($effectiveMin)) {
            $effectiveMin = $start->copy();
        }

        if ($effectiveMin->gt($end)) {
            return [];
        }

        $dates = [];
        $cursor = $this->nextDate($recurringTask, $effectiveMin->copy()->subDay());

        while ($cursor && $cursor->lte($end)) {
            $dates[] = $cursor->toDateString();
            $cursor = $this->nextDate($recurringTask, $cursor);
        }

        return $dates;
    }

    private function matchesSchedule(
        Carbon $date,
        Carbon $startDate,
        string $frequency,
        int $interval,
        array $daysOfWeek
    ): bool {
        return match ($frequency) {
            'daily' => $this->matchesDaily(
                $date,
                $startDate,
                $interval
            ),

            'weekly' => $this->matchesWeekly(
                $date,
                $startDate,
                $interval,
                $daysOfWeek
            ),

            'monthly' => $this->matchesMonthly(
                $date,
                $startDate,
                $interval
            ),

            default => false,
        };
    }

    private function matchesDaily(
        Carbon $date,
        Carbon $startDate,
        int $interval
    ): bool {
        $daysDifference = (int) round($startDate->diffInDays($date));

        return $daysDifference % $interval === 0;
    }

    private function matchesWeekly(
        Carbon $date,
        Carbon $startDate,
        int $interval,
        array $daysOfWeek
    ): bool {
        // Sunday is the first day of the week (0).
        $startWeek = $startDate->copy()->startOfWeek(Carbon::SUNDAY);
        $currentWeek = $date->copy()->startOfWeek(Carbon::SUNDAY);

        $weeksDifference = intdiv(
            (int) round($startWeek->diffInDays($currentWeek)),
            7
        );

        return $weeksDifference % $interval === 0
            && in_array($date->dayOfWeek, $daysOfWeek, true);
    }

    private function matchesMonthly(
        Carbon $date,
        Carbon $startDate,
        int $interval
    ): bool {
        $monthsDifference =
            (($date->year - $startDate->year) * 12)
            + ($date->month - $startDate->month);

        if ($monthsDifference < 0 || $monthsDifference % $interval !== 0) {
            return false;
        }

        // For a schedule starting on the 31st, use the last day
        // of shorter months, such as February.
        $targetDay = min(
            $startDate->day,
            $date->daysInMonth
        );

        return $date->day === $targetDay;
    }
}
