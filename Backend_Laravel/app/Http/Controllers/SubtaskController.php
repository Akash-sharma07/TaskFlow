<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;

class SubtaskController extends Controller
{
    // GET: Fetch subtasks of a specific Todo
    public function index(Request $request, $todoId)
    {
        $todo = $request->user()
            ->todos()
            ->findOrFail($todoId);

        return response()->json($todo->subtasks);
    }

    // POST: Create a subtask
    public function store(Request $request, $todoId)
    {
        $validated = $request->validate([
            'title' => 'required|string|max:255',
            'sort_order' => 'sometimes|integer|min:0|max:2147483647',
        ]);

        $todo = $request->user()
            ->todos()
            ->findOrFail($todoId);

        $subtask = $todo->subtasks()->create($validated);

        return response()->json([
            'message' => 'Subtask created successfully.',
            'subtask' => $subtask,
        ], 201);
    }

    // PUT: Update a subtask
    public function update(Request $request, $todoId, $subtaskId)
    {
        $validated = $request->validate([
            'title' => 'sometimes|required|string|max:255',
            'is_completed' => 'sometimes|boolean',
            'sort_order' => 'sometimes|integer|min:0|max:2147483647',
        ]);

        $todo = $request->user()
            ->todos()
            ->findOrFail($todoId);

        $subtask = $todo->subtasks()
            ->findOrFail($subtaskId);

        $subtask->update($validated);

        return response()->json([
            'message' => 'Subtask updated successfully.',
            'subtask' => $subtask,
        ]);
    }

    // DELETE: Delete a subtask
    public function delete(Request $request, $todoId, $subtaskId)
    {
        $todo = $request->user()
            ->todos()
            ->findOrFail($todoId);

        $subtask = $todo->subtasks()
            ->findOrFail($subtaskId);

        $subtask->delete();

        return response()->json([
            'message' => 'Subtask deleted successfully.',
        ]);
    }
}
