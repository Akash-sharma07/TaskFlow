<?php

namespace App\Http\Controllers;

use App\Models\Todo;
use App\Services\NotificationService;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use App\Models\ActivityLog;

class TodoController extends Controller
{
    // GET: Fetch logged-in user's Todos
    
    public function index(Request $request)
    {
        $todos = $request->user()
            ->todos()
            ->withCount('subtasks')
            ->withCount('attachments')
            ->withCount([
                'subtasks as completed_subtasks_count' => function ($query) {
                    $query->where('is_completed', true);
                },
            ])
            ->withSum([
                'focusSessions as focused_seconds' => function ($query) {
                    $query->where('session_type', 'focus')
                        ->whereIn('status', ['completed', 'interrupted']);
                },
            ], 'actual_focused_seconds')
            ->latest()
            ->get()
            ->map(function (Todo $todo) {
                $todo->focused_seconds = (int) ($todo->focused_seconds ?? 0);
                return $todo;
            });

        return response()->json($todos);
    }

    // POST: Create Todo
    public function store(Request $request)
    {
        $validated = $request->validate([
            'title' => 'required|string|max:255',
            'description' => 'nullable|string|max:5000',
            'priority' => 'sometimes|in:high,medium,low',
            'due_date' => 'nullable|date',
            'reminder_time' => 'nullable|date_format:H:i',
            'category' => 'nullable|in:work,personal,study,shopping,health,other',
            'estimated_minutes' => 'nullable|integer|min:1|max:10080',
        ]);

        $todo = $request->user()
                        ->todos()
                        ->create($validated);

        $todo->focused_seconds = 0;
        $todo->attachments_count = 0;
        $todo->subtasks_count = 0;
        $todo->completed_subtasks_count = 0;
        
        ActivityLog::create([
            'user_id' => $request->user()->id,
            'todo_id' => $todo->id,
            'activity_type' => 'task_created',
        ]);

        app(NotificationService::class)->evaluateDeadlineForTodo($todo);

        return response()->json([
            'message' => 'Todo created successfully',
            'todo' => $todo
        ], 201);
    }

    // PUT: Update Todo
    public function update(Request $request, $id)
    {
        $validated = $request->validate([
            'title' => 'required|string|max:255',
            'description' => 'nullable|string|max:5000',
            'is_completed' => 'sometimes|boolean',
            'priority' => 'sometimes|in:high,medium,low',
            'due_date' => 'sometimes|nullable|date',
            'reminder_time' => 'sometimes|nullable|date_format:H:i',
            'category' => 'sometimes|nullable|in:work,personal,study,shopping,health,other',
            'estimated_minutes' => 'sometimes|nullable|integer|min:1|max:10080',
        ]);

        [$todo, $activityType, $dueDateChanged, $reopened] = DB::transaction(function () use ($request, $id, $validated) {
            $todo = $request->user()
                ->todos()
                ->lockForUpdate()
                ->findOrFail($id);

            $wasCompleted = (bool) $todo->is_completed;
            $originalDueDate = $todo->due_date?->format('Y-m-d');
            $reopened = false;

            // Track when a task is completed or reopened
            if (array_key_exists('is_completed', $validated)) {
                if ((bool) $validated['is_completed'] !== $wasCompleted) {
                    $validated['completed_at'] = $validated['is_completed']
                        ? now()
                        : null;
                    if (!$validated['is_completed'] && $wasCompleted) {
                        $reopened = true;
                    }
                }
            }

            // Check whether the reminder schedule has changed
            $scheduleChanged = false;
            $dueDateChanged = false;

            if (array_key_exists('due_date', $validated)) {
                $newDueDate = $validated['due_date']
                    ? Carbon::parse($validated['due_date'])->toDateString()
                    : null;

                if ($originalDueDate !== $newDueDate) {
                    $scheduleChanged = true;
                    $dueDateChanged = true;
                }
            }

            if (array_key_exists('reminder_time', $validated)) {
                $oldReminderTime = $todo->reminder_time
                    ? substr($todo->reminder_time, 0, 5)
                    : null;

                $newReminderTime = $validated['reminder_time'];

                if ($oldReminderTime !== $newReminderTime) {
                    $scheduleChanged = true;
                }
            }

            // Reset reminder when schedule changes or task is reopened
            if ($scheduleChanged || $reopened) {
                $validated['reminder_sent_at'] = null;
            }

            $todo->fill($validated);
            $dirtyKeys = array_keys($todo->getDirty());
            $todo->save();

            $activityType = null;
            if (
                array_key_exists('is_completed', $validated) &&
                (bool) $validated['is_completed'] === true &&
                !$wasCompleted
            ) {
                $activityType = 'task_completed';
            } elseif (!empty(array_diff($dirtyKeys, ['updated_at']))) {
                $activityType = 'task_updated';
            }

            if ($activityType !== null) {
                ActivityLog::create([
                    'user_id' => $request->user()->id,
                    'todo_id' => $todo->id,
                    'activity_type' => $activityType,
                ]);
            }

            return [$todo, $activityType, $dueDateChanged, $reopened];
        });

        $todo->loadSum([
            'focusSessions as focused_seconds' => function ($query) {
                $query->where('session_type', 'focus')
                    ->whereIn('status', ['completed', 'interrupted']);
            },
        ], 'actual_focused_seconds');
        $todo->loadCount(['attachments', 'subtasks']);
        $todo->loadCount([
            'subtasks as completed_subtasks_count' => function ($query) {
                $query->where('is_completed', true);
            },
        ]);
        $todo->focused_seconds = (int) ($todo->focused_seconds ?? 0);

        if ($activityType === 'task_completed') {
            app(NotificationService::class)->notifyTaskCompleted($todo);
        }

        if (($dueDateChanged || $reopened) && !$todo->is_completed) {
            app(NotificationService::class)->evaluateDeadlineForTodo($todo);
        }

        return response()->json([
            'message' => 'Todo updated successfully',
            'todo' => $todo
        ]);
    }

    // DELETE: Delete Todo
    public function delete(Request $request, $id)
    {
        DB::transaction(function () use ($request, $id) {
            $todo = $request->user()
                ->todos()
                ->lockForUpdate()
                ->findOrFail($id);

            $todo->delete();

            ActivityLog::create([
                'user_id' => $request->user()->id,
                'todo_id' => $todo->id,
                'activity_type' => 'task_deleted',
            ]);
        });

        return response()->json([
            'message' => 'Todo deleted successfully'
        ]);
    }
}
