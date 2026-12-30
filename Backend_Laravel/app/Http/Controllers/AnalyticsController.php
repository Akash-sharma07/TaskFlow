<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use App\Models\ActivityLog;
use Carbon\Carbon;

class AnalyticsController extends Controller
{
    public function index(Request $request)
    {
        // Fetch only the logged-in user's tasks
        $todos = $request->user()
            ->todos()
            ->select([
                'id',
                'category',
                'due_date',
                'is_completed',
                'completed_at',
            ])
            ->withCount('subtasks')
            ->withCount([
                'subtasks as completed_subtasks_count' => function ($query) {
                    $query->where('is_completed', true);
                },
            ])
            ->get();

        // Basic task statistics
        $totalTasks = $todos->count();

        $completedTasks = $todos->where('is_completed', true)->count();

        $pendingTasks = $totalTasks - $completedTasks;

        $overdueTasks = $todos->filter(function ($todo) {
            return !$todo->is_completed
                && $todo->due_date
                && $todo->due_date < today()->toDateString();
        })->count();

        $completionRate = $totalTasks > 0
            ? round(($completedTasks / $totalTasks) * 100, 1)
            : 0;

        // Weekly productivity: last 7 days
        $today = today();

        $weeklyProductivity = [];

        for ($i = 6; $i >= 0; $i--) {
            $date = $today->copy()->subDays($i);
            $dateString = $date->toDateString();

            $count = $todos->filter(function ($todo) use ($dateString) {
                return $todo->completed_at
                    && $todo->completed_at->toDateString() === $dateString;
            })->count();

            $weeklyProductivity[] = [
                'date' => $dateString,
                'day' => $date->format('D'),
                'completed' => $count,
            ];
        }

        // Monthly productivity: last 6 months
        $monthlyProductivity = [];

        for ($i = 5; $i >= 0; $i--) {
            $month = $today->copy()->startOfMonth()->subMonths($i);
            $monthKey = $month->format('Y-m');

            $count = $todos->filter(function ($todo) use ($monthKey) {
                return $todo->completed_at
                    && $todo->completed_at->format('Y-m') === $monthKey;
            })->count();

            $monthlyProductivity[] = [
                'month' => $month->format('M Y'),
                'completed' => $count,
            ];
        }

        // Category-wise task distribution
        $categoryLabels = [
            'work' => 'Work',
            'personal' => 'Personal',
            'study' => 'Study',
            'shopping' => 'Shopping',
            'health' => 'Health',
            'other' => 'Other',
            'none' => 'No Category',
        ];

        $categoryDistribution = [];

        foreach ($categoryLabels as $key => $label) {
            $categoryDistribution[] = [
                'category' => $label,
                'count' => $todos->filter(function ($todo) use ($key) {
                    return ($todo->category ?: 'none') === $key;
                })->count(),
            ];
        }

        // On-time vs late task completion
        $completedWithDeadline = $todos->filter(function ($todo) {
            return $todo->is_completed
                && $todo->due_date
                && $todo->completed_at;
        });

        $onTimeTasks = $completedWithDeadline->filter(function ($todo) {
            return $todo->completed_at->toDateString()
                <= $todo->due_date;
        })->count();

        $lateTasks = $completedWithDeadline->count() - $onTimeTasks;

        // Subtask statistics
        $totalSubtasks = (int) $todos->sum('subtasks_count');

        $completedSubtasks = (int) $todos->sum('completed_subtasks_count');

        $pendingSubtasks = $totalSubtasks - $completedSubtasks;

        $subtaskCompletionRate = $totalSubtasks > 0
            ? round(($completedSubtasks / $totalSubtasks) * 100, 1)
            : 0;

        return response()->json([
            'summary' => [
                'total_tasks' => $totalTasks,
                'completed_tasks' => $completedTasks,
                'pending_tasks' => $pendingTasks,
                'overdue_tasks' => $overdueTasks,
                'completion_rate' => $completionRate,
            ],

            'weekly_productivity' => $weeklyProductivity,

            'monthly_productivity' => $monthlyProductivity,

            'category_distribution' => $categoryDistribution,

            'deadline_performance' => [
                'on_time' => $onTimeTasks,
                'late' => $lateTasks,
                'total_with_deadline' => $completedWithDeadline->count(),
            ],

            'subtask_statistics' => [
                'total' => $totalSubtasks,
                'completed' => $completedSubtasks,
                'pending' => $pendingSubtasks,
                'completion_rate' => $subtaskCompletionRate,
            ],
        ]);
    }

    // GET: Activities for a selected date
    public function activityByDate(Request $request)
    {
        $validated = $request->validate([
            'date' => 'required|date_format:Y-m-d',
        ]);

        $date = $validated['date'];
        $startOfDay = Carbon::createFromFormat('Y-m-d', $date)
            ->startOfDay();

        $endOfDay = $startOfDay->copy()->endOfDay();

        $activities = ActivityLog::with([
            'todo' => fn ($query) => $query->withTrashed()->select('id', 'title'),
        ])
            ->where('user_id', $request->user()->id)
            ->whereBetween('created_at', [$startOfDay, $endOfDay])
            ->latest()
            ->paginate(10)
            ->through(function ($activity) {
                return [
                    'id' => $activity->id,
                    'activity_type' => $activity->activity_type,
                    'todo_title' => $activity->todo?->title,
                    'created_at' => $activity->created_at,
                ];
            });
        return response()->json([
            'date' => $date,
            'total_activities' => $activities->total(),

            'activities' => $activities->items(),

            'pagination' => [
                'current_page' => $activities->currentPage(),
                'last_page' => $activities->lastPage(),
                'per_page' => $activities->perPage(),
                'total' => $activities->total(),
                'has_more_pages' => $activities->hasMorePages(),
            ],
        ]);
    }

        // GET: Monthly activity heatmap
    public function activityHeatmap(Request $request)
    {
        $validated = $request->validate([
            'month' => 'sometimes|integer|min:1|max:12',
            'year' => 'sometimes|integer|min:2000|max:2100',
        ]);

        $month = (int) ($validated['month'] ?? now()->month);
        $year = (int) ($validated['year'] ?? now()->year);

        $startDate = Carbon::create($year, $month, 1)->startOfMonth();
        $endDate = $startDate->copy()->endOfMonth();

        $dailyActivities = ActivityLog::where(
            'user_id',
            $request->user()->id
        )
            ->whereBetween('created_at', [$startDate, $endDate])
            ->selectRaw(
                'DATE(created_at) as activity_date, COUNT(*) as activity_count'
            )
            ->groupByRaw('DATE(created_at)')
            ->orderBy('activity_date')
            ->get()
            ->map(function ($activity) {
                return [
                    'date' => Carbon::parse($activity->activity_date)->toDateString(),
                    'count' => (int) $activity->activity_count,
                ];
            });
        
        $activityBreakdown = ActivityLog::where(
            'user_id',
            $request->user()->id
        )
            ->whereBetween('created_at', [$startDate, $endDate])
            ->selectRaw('activity_type, COUNT(*) as total')
            ->groupBy('activity_type')
            ->get()
            ->mapWithKeys(function ($activity) {
                return [
                    $activity->activity_type => (int) $activity->total,
                ];
            });
        
        // Calculate current activity streak
        $activityDates = ActivityLog::where(
            'user_id',
            $request->user()->id
        )
            ->selectRaw('DATE(created_at) as activity_date')
            ->distinct()
            ->orderByDesc('activity_date')
            ->pluck('activity_date')
            ->map(fn ($date) => (string) $date)
            ->toArray();

        // Create a lookup for active dates
        $activityDateSet = array_fill_keys($activityDates, true);

        $streakDate = Carbon::today();

        // Allow yesterday as the starting point if today has no activity
        if (!isset($activityDateSet[$streakDate->toDateString()])) {
            $streakDate->subDay();
        }

        $currentStreak = 0;

        while (isset($activityDateSet[$streakDate->toDateString()])) {
            $currentStreak++;

            $streakDate->subDay();
        }

        // Calculate previous month's activity
        $previousStartDate = $startDate->copy()
            ->subMonth()
            ->startOfMonth();

        $previousEndDate = $previousStartDate->copy()
            ->endOfMonth();

        // Previous month's total activities
        $previousTotalActivities = ActivityLog::where(
            'user_id',
            $request->user()->id
        )
            ->whereBetween('created_at', [
                $previousStartDate,
                $previousEndDate
            ])
            ->count();

        // Previous month's active days
        $previousActiveDays = ActivityLog::where(
            'user_id',
            $request->user()->id
        )
            ->whereBetween('created_at', [
                $previousStartDate,
                $previousEndDate
            ])
            ->selectRaw('DATE(created_at) as activity_date')
            ->distinct()
            ->pluck('activity_date')
            ->count();

        // Current month's metrics
        $currentTotalActivities = $dailyActivities->sum('count');
        $currentActiveDays = $dailyActivities->count();

        // Calculate percentage changes
        $activityChangePercent = $previousTotalActivities > 0
            ? round(
                (($currentTotalActivities - $previousTotalActivities)
                / $previousTotalActivities) * 100,
                1
            )
            : null;

        $activeDaysChangePercent = $previousActiveDays > 0
            ? round(
                (($currentActiveDays - $previousActiveDays)
                / $previousActiveDays) * 100,
                1
            )
            : null;

        return response()->json([
            'month' => $month,
            'year' => $year,
            'total_activities' => $dailyActivities->sum('count'),
            'active_days' => $dailyActivities->count(),
            'daily_activities' => $dailyActivities,
            'activity_breakdown' => $activityBreakdown,
            'current_streak' => $currentStreak,
            'monthly_comparison' => [
                'previous_month' => $previousStartDate->format('F Y'),
                'previous_total_activities' => $previousTotalActivities,
                'previous_active_days' => $previousActiveDays,
                'activity_change_percent' => $activityChangePercent,
                'active_days_change_percent' => $activeDaysChangePercent,
            ],
        ]);
    }
}
