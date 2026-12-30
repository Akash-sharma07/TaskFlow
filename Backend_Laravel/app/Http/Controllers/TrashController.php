<?php

namespace App\Http\Controllers;

use App\Models\Todo;
use App\Services\NotificationService;
use App\Services\TaskAttachmentService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class TrashController extends Controller
{
    public const RETENTION_DAYS = 30;

    public function __construct(
        private readonly TaskAttachmentService $attachmentService,
        private readonly NotificationService $notificationService
    ) {
    }

    // GET: Paginated list of authenticated user's soft-deleted tasks
    public function index(Request $request)
    {
        $validated = $request->validate([
            'search' => 'nullable|string|max:120',
            'category' => [
                'nullable',
                Rule::in(['all', 'none', 'work', 'personal', 'study', 'shopping', 'health', 'other']),
            ],
            'sort' => ['nullable', Rule::in(['deleted_desc', 'deleted_asc'])],
            'per_page' => 'nullable|integer|min:1|max:50',
            'page' => 'nullable|integer|min:1',
        ]);

        $user = $request->user();
        $now = now();

        $query = $user->todos()
            ->onlyTrashed()
            ->with([
                'subtasks:id,todo_id,title,is_completed',
                'recurringTask:id,title,frequency,repeat_interval',
            ])
            ->withCount('subtasks')
            ->withCount([
                'subtasks as completed_subtasks_count' => function ($subquery) {
                    $subquery->where('is_completed', true);
                },
            ]);

        $search = trim((string) ($validated['search'] ?? ''));
        if ($search !== '') {
            $escaped = addcslashes(mb_strtolower($search), '\\%_');
            $query->whereRaw("LOWER(title) LIKE ? ESCAPE '\\'", ['%' . $escaped . '%']);
        }

        $category = $validated['category'] ?? 'all';
        if ($category === 'none') {
            $query->whereNull('category');
        } elseif ($category !== 'all') {
            $query->where('category', $category);
        }

        $sort = $validated['sort'] ?? 'deleted_desc';
        if ($sort === 'deleted_asc') {
            $query->orderBy('deleted_at', 'asc')->orderBy('id', 'asc');
        } else {
            $query->orderBy('deleted_at', 'desc')->orderBy('id', 'desc');
        }

        $perPage = (int) ($validated['per_page'] ?? 20);
        $paginator = $query->paginate($perPage);

        $items = collect($paginator->items())->map(function (Todo $todo) use ($now) {
            $deletedAt = $todo->deleted_at;
            $purgeAt = $deletedAt ? $deletedAt->copy()->addDays(self::RETENTION_DAYS) : null;
            $daysRemaining = 0;

            if ($purgeAt && $purgeAt->gt($now)) {
                $daysRemaining = (int) ceil($now->diffInSeconds($purgeAt) / 86400);
            }

            $todo->days_until_purge = $daysRemaining;
            $todo->purge_at = $purgeAt?->toIso8601String();

            return $todo;
        })->values();

        $totalTrashCount = $user->todos()->onlyTrashed()->count();

        return response()->json([
            'data' => $items,
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'last_page' => $paginator->lastPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
            ],
            'trash_count' => $totalTrashCount,
            'retention_days' => self::RETENTION_DAYS,
        ]);
    }

    // GET: Authenticated user's Trash count
    public function count(Request $request)
    {
        return response()->json([
            'trash_count' => $request->user()->todos()->onlyTrashed()->count(),
        ]);
    }

    // POST: Restore a single trashed task
    public function restore(Request $request, int $id)
    {
        $user = $request->user();

        $restoredTodo = DB::transaction(function () use ($user, $id) {
            $todo = $user->todos()
                ->onlyTrashed()
                ->lockForUpdate()
                ->findOrFail($id);

            $todo->restore();
            $this->notificationService->notifyTaskRestored($todo);

            $todo->loadCount('subtasks');
            $todo->loadCount('attachments');
            $todo->loadCount([
                'subtasks as completed_subtasks_count' => function ($query) {
                    $query->where('is_completed', true);
                },
            ]);
            $todo->loadSum([
                'focusSessions as focused_seconds' => function ($query) {
                    $query->where('session_type', 'focus')
                        ->whereIn('status', ['completed', 'interrupted']);
                },
            ], 'actual_focused_seconds');
            $todo->focused_seconds = (int) ($todo->focused_seconds ?? 0);

            return $todo;
        });

        return response()->json([
            'message' => 'Task restored successfully.',
            'todo' => $restoredTodo,
            'trash_count' => $user->todos()->onlyTrashed()->count(),
        ]);
    }

    // POST: Restore multiple trashed tasks
    public function bulkRestore(Request $request)
    {
        $validated = $request->validate([
            'ids' => 'required|array|min:1|max:200',
            'ids.*' => 'required|integer|min:1',
        ]);

        $ids = array_values(array_unique(array_map('intval', $validated['ids'])));
        $user = $request->user();

        $result = DB::transaction(function () use ($user, $ids) {
            $todos = $user->todos()
                ->onlyTrashed()
                ->whereIn('id', $ids)
                ->lockForUpdate()
                ->get();

            $restoredIds = [];
            foreach ($todos as $todo) {
                $todo->restore();
                $this->notificationService->notifyTaskRestored($todo);
                $restoredIds[] = $todo->id;
            }

            return $restoredIds;
        });

        if (count($result) === 0) {
            return response()->json([
                'message' => 'No matching trashed tasks were found.',
            ], 404);
        }

        $skippedCount = count($ids) - count($result);
        $message = $skippedCount > 0
            ? count($result) . ' task(s) restored. ' . $skippedCount . ' item(s) could not be restored.'
            : count($result) . ' task(s) restored successfully.';

        return response()->json([
            'message' => $message,
            'restored_ids' => $result,
            'restored_count' => count($result),
            'skipped_count' => $skippedCount,
            'trash_count' => $user->todos()->onlyTrashed()->count(),
        ]);
    }

    // DELETE: Permanently delete a single trashed task
    public function forceDelete(Request $request, int $id)
    {
        $user = $request->user();

        $storedFiles = DB::transaction(function () use ($user, $id) {
            $todo = $user->todos()
                ->onlyTrashed()
                ->lockForUpdate()
                ->findOrFail($id);

            $files = $this->attachmentService->collectStoredFilesForTodoIds([$todo->id]);
            $todo->forceDelete();

            return $files;
        });

        $this->attachmentService->deleteStoredFiles($storedFiles);

        return response()->json([
            'message' => 'Task permanently deleted.',
            'deleted_id' => $id,
            'trash_count' => $user->todos()->onlyTrashed()->count(),
        ]);
    }

    // POST: Permanently delete multiple trashed tasks
    public function bulkForceDelete(Request $request)
    {
        $validated = $request->validate([
            'ids' => 'required|array|min:1|max:200',
            'ids.*' => 'required|integer|min:1',
        ]);

        $ids = array_values(array_unique(array_map('intval', $validated['ids'])));
        $user = $request->user();

        [$deletedIds, $storedFiles] = DB::transaction(function () use ($user, $ids) {
            $todos = $user->todos()
                ->onlyTrashed()
                ->whereIn('id', $ids)
                ->lockForUpdate()
                ->get();

            $todoIds = $todos->pluck('id')->all();
            $files = $this->attachmentService->collectStoredFilesForTodoIds($todoIds);

            $deleted = [];
            foreach ($todos as $todo) {
                $todoId = $todo->id;
                $todo->forceDelete();
                $deleted[] = $todoId;
            }

            return [$deleted, $files];
        });

        $this->attachmentService->deleteStoredFiles($storedFiles);

        if (count($deletedIds) === 0) {
            return response()->json([
                'message' => 'No matching trashed tasks were found.',
            ], 404);
        }

        $skippedCount = count($ids) - count($deletedIds);
        $message = $skippedCount > 0
            ? count($deletedIds) . ' task(s) permanently deleted. ' . $skippedCount . ' item(s) could not be deleted.'
            : count($deletedIds) . ' selected task(s) permanently deleted.';

        return response()->json([
            'message' => $message,
            'deleted_ids' => $deletedIds,
            'deleted_count' => count($deletedIds),
            'skipped_count' => $skippedCount,
            'trash_count' => $user->todos()->onlyTrashed()->count(),
        ]);
    }

    // DELETE: Empty all trashed tasks for the authenticated user
    public function empty(Request $request)
    {
        $user = $request->user();

        [$deletedCount, $storedFiles] = DB::transaction(function () use ($user) {
            $count = 0;
            $files = [];

            $user->todos()
                ->onlyTrashed()
                ->orderBy('id')
                ->chunkById(100, function ($todos) use (&$count, &$files, $user) {
                    $candidateIds = $todos->pluck('id')->all();
                    $lockedTodos = $user->todos()
                        ->onlyTrashed()
                        ->whereIn('id', $candidateIds)
                        ->whereNotNull('deleted_at')
                        ->lockForUpdate()
                        ->get();

                    if ($lockedTodos->isEmpty()) {
                        return;
                    }

                    $chunkIds = $lockedTodos->pluck('id')->all();
                    $chunkFiles = $this->attachmentService->collectStoredFilesForTodoIds($chunkIds);
                    $files = array_merge($files, $chunkFiles);

                    foreach ($lockedTodos as $todo) {
                        $todo->forceDelete();
                        $count++;
                    }
                });

            return [$count, $files];
        });

        $this->attachmentService->deleteStoredFiles($storedFiles);

        return response()->json([
            'message' => $deletedCount > 0
                ? "Trash emptied. {$deletedCount} task(s) permanently deleted."
                : 'Your Trash is already empty.',
            'deleted_count' => $deletedCount,
            'trash_count' => 0,
        ]);
    }
}
