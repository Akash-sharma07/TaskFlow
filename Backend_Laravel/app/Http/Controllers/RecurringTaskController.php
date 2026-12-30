<?php

namespace App\Http\Controllers;

use App\Models\RecurringTask;
use App\Models\User;
use App\Services\RecurringTaskDateCalculator;
use App\Services\RecurringTaskGenerator;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class RecurringTaskController extends Controller
{
    // GET: Fetch logged-in user's recurring schedules
    public function index(Request $request)
    {
        $recurringTasks = $request->user()
            ->recurringTasks()
            ->withCount('todos')
            ->latest()
            ->get();

        return response()->json([
            'recurring_tasks' => $recurringTasks,
        ]);
    }

    // GET: Project upcoming recurring occurrences within a calendar date range
    public function projections(
        Request $request,
        RecurringTaskDateCalculator $calculator
    ) {
        $validated = $request->validate([
            'start' => 'required|date_format:Y-m-d',
            'end' => 'required|date_format:Y-m-d|after_or_equal:start',
        ]);

        $startDate = Carbon::createFromFormat('Y-m-d', $validated['start'])->startOfDay();
        $endDate = Carbon::createFromFormat('Y-m-d', $validated['end'])->startOfDay();

        if ($startDate->diffInDays($endDate) > 93) {
            throw ValidationException::withMessages([
                'end' => ['The requested calendar range cannot exceed 93 days.'],
            ]);
        }

        $start = $startDate->toDateString();
        $end = $endDate->toDateString();
        $today = today()->startOfDay();

        $schedules = $request->user()
            ->recurringTasks()
            ->where('is_active', true)
            ->whereNotNull('next_occurrence_date')
            ->where('start_date', '<=', $end)
            ->where(function ($query) use ($start) {
                $query->whereNull('end_date')
                    ->orWhere('end_date', '>=', $start);
            })
            ->get();

        $existingOccurrences = $request->user()
            ->todos()
            ->withTrashed()
            ->whereNotNull('recurring_task_id')
            ->whereBetween('occurrence_date', [$start, $end])
            ->get(['recurring_task_id', 'occurrence_date']);

        $existingLookup = [];
        foreach ($existingOccurrences as $todo) {
            if ($todo->occurrence_date) {
                $existingLookup[$todo->recurring_task_id . ':' . $todo->occurrence_date->format('Y-m-d')] = true;
            }
        }

        $projections = [];

        foreach ($schedules as $schedule) {
            $dates = $calculator->occurrencesInRange(
                $schedule,
                $start,
                $end,
                $today
            );

            foreach ($dates as $dateString) {
                if (isset($existingLookup[$schedule->id . ':' . $dateString])) {
                    continue;
                }

                $projections[] = [
                    'recurring_task_id' => $schedule->id,
                    'title' => $schedule->title,
                    'description' => $schedule->description,
                    'priority' => $schedule->priority ?: 'medium',
                    'category' => $schedule->category,
                    'reminder_time' => $schedule->reminder_time,
                    'frequency' => $schedule->frequency,
                    'repeat_interval' => $schedule->repeat_interval,
                    'days_of_week' => $schedule->days_of_week,
                    'start_date' => $schedule->start_date?->format('Y-m-d'),
                    'end_date' => $schedule->end_date?->format('Y-m-d'),
                    'occurrence_date' => $dateString,
                ];
            }
        }

        usort($projections, fn (array $a, array $b) => strcmp($a['occurrence_date'], $b['occurrence_date']));

        return response()->json([
            'start' => $start,
            'end' => $end,
            'projections' => $projections,
        ]);
    }

    // POST: Create a recurring schedule
    public function store(
        Request $request,
        RecurringTaskDateCalculator $calculator,
        RecurringTaskGenerator $generator
    ) {
        $validated = $request->validate([
            'title' => 'required|string|max:255',
            'description' => 'nullable|string|max:5000',
            'priority' => ['nullable', Rule::in(['high', 'medium', 'low'])],
            'category' => [
                'nullable',
                Rule::in(['work', 'personal', 'study', 'shopping', 'health', 'other']),
            ],
            'reminder_time' => 'nullable|date_format:H:i',

            'frequency' => [
                'required',
                Rule::in(['daily', 'weekly', 'monthly']),
            ],

            'repeat_interval' => 'nullable|integer|min:1|max:365',

            'days_of_week' => 'nullable|array|max:7',
            'days_of_week.*' => 'integer|between:0,6',

            'start_date' => 'required|date_format:Y-m-d',

            'end_date' => [
                'nullable',
                'date_format:Y-m-d',
                'after_or_equal:start_date',
            ],
        ]);

        $daysOfWeek = null;

        if ($validated['frequency'] === 'weekly') {
            $daysOfWeek = array_values(array_unique(
                array_map('intval', $validated['days_of_week'] ?? [])
            ));
            sort($daysOfWeek);

            if (empty($daysOfWeek)) {
                $daysOfWeek = [
                    Carbon::createFromFormat('Y-m-d', $validated['start_date'])->dayOfWeek,
                ];
            }
        }

        $generatedCount = 0;

        $result = DB::transaction(function () use (
            $request,
            $validated,
            $daysOfWeek,
            $calculator,
            $generator,
            &$generatedCount
        ) {
            // Serialize recurring schedule creation per user to stop double-submit races.
            User::query()->lockForUpdate()->findOrFail($request->user()->id);

            $recentMatches = RecurringTask::query()
                ->where('user_id', $request->user()->id)
                ->where('is_active', true)
                ->where('title', $validated['title'])
                ->where('frequency', $validated['frequency'])
                ->where('repeat_interval', $validated['repeat_interval'] ?? 1)
                ->whereDate('start_date', $validated['start_date'])
                ->where('created_at', '>=', now()->subSeconds(10))
                ->get();

            $incomingDescription = $validated['description'] ?? null;
            $incomingPriority = $validated['priority'] ?? 'medium';
            $incomingCategory = $validated['category'] ?? null;
            $incomingReminder = $validated['reminder_time'] ?? null;
            $incomingEndDate = $validated['end_date'] ?? null;

            foreach ($recentMatches as $candidate) {
                $candidateDays = is_array($candidate->days_of_week)
                    ? array_values(array_map('intval', $candidate->days_of_week))
                    : null;
                if ($candidateDays !== null) {
                    sort($candidateDays);
                }

                $candidateReminder = $candidate->reminder_time
                    ? substr((string) $candidate->reminder_time, 0, 5)
                    : null;
                $candidateEndDate = $candidate->end_date?->format('Y-m-d');

                if (
                    $candidate->description === $incomingDescription &&
                    ($candidate->priority ?: 'medium') === $incomingPriority &&
                    $candidate->category === $incomingCategory &&
                    $candidateReminder === $incomingReminder &&
                    $candidateEndDate === $incomingEndDate &&
                    $candidateDays === $daysOfWeek
                ) {
                    return null;
                }
            }

            $recurringTask = RecurringTask::create([
                'user_id' => $request->user()->id,

                'title' => $validated['title'],
                'description' => $incomingDescription,
                'priority' => $incomingPriority,
                'category' => $incomingCategory,
                'reminder_time' => $incomingReminder,

                'frequency' => $validated['frequency'],

                'repeat_interval' =>
                    $validated['repeat_interval'] ?? 1,

                'days_of_week' => $daysOfWeek,

                'start_date' => $validated['start_date'],
                'end_date' => $incomingEndDate,

                'is_active' => true,
                'next_occurrence_date' => null,
            ]);

            // Find the first occurrence on or after today.
            $searchAfter = today()->subDay();

            $firstDate = $calculator->nextDate(
                $recurringTask,
                $searchAfter
            );

            if (!$firstDate) {
                throw ValidationException::withMessages([
                    'end_date' => [
                        'No valid occurrence falls within the selected schedule dates.',
                    ],
                ]);
            }

            $recurringTask->next_occurrence_date = $firstDate->toDateString();
            $recurringTask->save();

            // Immediately generate today's occurrence if due today.
            $generatedCount = $generator->generateDueForTask(
                $recurringTask->id
            );

            return $recurringTask->fresh()->loadCount('todos');
        });

        if ($result === null) {
            return response()->json([
                'message' => 'A matching recurring schedule was just created. Please refresh your list.',
            ], 409);
        }

        return response()->json([
            'message' => 'Recurring task created successfully.',
            'recurring_task' => $result,
            'generated_count' => $generatedCount,
        ], 201);
    }

    // PATCH: Pause or resume a recurring schedule
    public function updateStatus(
        Request $request,
        RecurringTask $recurringTask,
        RecurringTaskDateCalculator $calculator,
        RecurringTaskGenerator $generator
    ) {
        // Ensure the schedule belongs to the logged-in user.
        abort_unless(
            (int) $recurringTask->user_id === (int) $request->user()->id,
            404
        );

        $validated = $request->validate([
            'is_active' => 'required|boolean',
        ]);

        // Pause the recurring schedule.
        if (!$validated['is_active']) {
            $recurringTask->update([
                'is_active' => false,
            ]);

            return response()->json([
                'message' => 'Recurring schedule paused successfully.',
                'recurring_task' => $recurringTask->fresh()->loadCount('todos'),
            ]);
        }

        $generatedCount = 0;

        $updatedTask = DB::transaction(function () use (
            $recurringTask,
            $calculator,
            $generator,
            &$generatedCount
        ) {
            $lockedTask = RecurringTask::query()
                ->lockForUpdate()
                ->findOrFail($recurringTask->id);

            // Resume from the next valid date, skipping paused occurrences.
            $nextDate = $calculator->nextDate(
                $lockedTask,
                today()->subDay()
            );

            $lockedTask->update([
                'is_active' => $nextDate !== null,
                'next_occurrence_date' => $nextDate?->toDateString(),
            ]);

            if ($nextDate !== null) {
                $generatedCount = $generator->generateDueForTask(
                    $lockedTask->id
                );
            }

            return $lockedTask->fresh()->loadCount('todos');
        });

        return response()->json([
            'message' => $updatedTask->is_active || $generatedCount > 0
                ? 'Recurring schedule resumed successfully.'
                : 'No future occurrence is available. Schedule remains inactive.',
            'recurring_task' => $updatedTask,
            'generated_count' => $generatedCount,
        ]);
    }

    // DELETE: Delete a recurring schedule
    public function destroy(
        Request $request,
        RecurringTask $recurringTask
    ) {
        // Ensure the schedule belongs to the logged-in user.
        abort_unless(
            (int) $recurringTask->user_id === (int) $request->user()->id,
            404
        );

        $recurringTask->delete();

        return response()->json([
            'message' => 'Recurring schedule deleted successfully.',
        ]);
    }
}
