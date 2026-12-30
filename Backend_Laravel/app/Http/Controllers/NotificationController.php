<?php

namespace App\Http\Controllers;

use App\Models\Todo;
use App\Models\UserNotification;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class NotificationController extends Controller
{
    // GET: Paginated notifications for the authenticated user with status & category filters
    public function index(Request $request)
    {
        $validated = $request->validate([
            'status' => ['nullable', Rule::in(['all', 'unread', 'read'])],
            'type' => ['nullable', Rule::in(array_merge(['all'], UserNotification::ALL_TYPES))],
            'per_page' => 'nullable|integer|min:1|max:50',
            'page' => 'nullable|integer|min:1',
        ]);

        $user = $request->user();
        $status = $validated['status'] ?? 'all';
        $type = $validated['type'] ?? 'all';
        $perPage = (int) ($validated['per_page'] ?? 20);

        $query = $user->appNotifications()
            ->orderByDesc('created_at')
            ->orderByDesc('id');

        if ($status === 'unread') {
            $query->unread();
        } elseif ($status === 'read') {
            $query->read();
        }

        if ($type !== 'all') {
            $query->forType($type);
        }

        $paginator = $query->paginate($perPage);
        $items = collect($paginator->items());

        // Batch-check related Todo status in a single query to avoid N+1 and handle trashed/deleted tasks gracefully.
        $todoIds = $items
            ->map(fn (UserNotification $n) => $n->data['todo_id'] ?? null)
            ->filter(fn ($id) => is_numeric($id))
            ->map(fn ($id) => (int) $id)
            ->unique()
            ->values()
            ->all();

        $todoStatusMap = [];
        if (!empty($todoIds)) {
            $todos = Todo::withTrashed()
                ->where('user_id', $user->id)
                ->whereIn('id', $todoIds)
                ->get(['id', 'deleted_at']);

            foreach ($todos as $todo) {
                $todoStatusMap[$todo->id] = $todo->deleted_at ? 'trashed' : 'active';
            }
        }

        $serialized = $items->map(function (UserNotification $notification) use ($todoStatusMap) {
            $payload = $notification->toArray();
            $todoId = $notification->data['todo_id'] ?? null;

            if (is_numeric($todoId)) {
                $payload['related_task_status'] = $todoStatusMap[(int) $todoId] ?? 'deleted';
            } else {
                $payload['related_task_status'] = null;
            }

            return $payload;
        })->values();

        $unreadCount = $user->appNotifications()->unread()->count();
        $unseenCount = $user->appNotifications()->unseen()->count();

        return response()->json([
            'data' => $serialized,
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'last_page' => $paginator->lastPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
            ],
            'unread_count' => $unreadCount,
            'unseen_count' => $unseenCount,
        ]);
    }

    // GET: Lightweight counts for header bell polling
    public function unreadCount(Request $request)
    {
        $user = $request->user();

        return response()->json([
            'unread_count' => $user->appNotifications()->unread()->count(),
            'unseen_count' => $user->appNotifications()->unseen()->count(),
        ]);
    }

    // POST: Mark all unseen notifications as seen when opening the bell (preserves read_at)
    public function markAllSeen(Request $request)
    {
        $user = $request->user();
        $now = now();

        $updatedCount = $user->appNotifications()
            ->unseen()
            ->update([
                'seen_at' => $now,
                'updated_at' => $now,
            ]);

        return response()->json([
            'message' => 'Notifications marked as seen.',
            'updated_count' => $updatedCount,
            'unseen_count' => $user->appNotifications()->unseen()->count(),
            'unread_count' => $user->appNotifications()->unread()->count(),
        ]);
    }

    // PATCH: Mark a single notification as read (also marks seen if not already seen)
    public function markAsRead(Request $request, int $notification)
    {
        $user = $request->user();
        $record = $user->appNotifications()->findOrFail($notification);
        $now = now();
        $updates = [];

        if ($record->read_at === null) {
            $updates['read_at'] = $now;
        }
        if ($record->seen_at === null) {
            $updates['seen_at'] = $now;
        }
        if (!empty($updates)) {
            $record->forceFill($updates)->save();
        }

        return response()->json([
            'message' => 'Notification marked as read.',
            'notification' => $record->fresh(),
            'unread_count' => $user->appNotifications()->unread()->count(),
            'unseen_count' => $user->appNotifications()->unseen()->count(),
        ]);
    }

    // PATCH: Mark a single notification as unread (must NOT reset seen_at)
    public function markAsUnread(Request $request, int $notification)
    {
        $user = $request->user();
        $record = $user->appNotifications()->findOrFail($notification);

        if ($record->read_at !== null) {
            $record->forceFill(['read_at' => null])->save();
        }

        return response()->json([
            'message' => 'Notification marked as unread.',
            'notification' => $record->fresh(),
            'unread_count' => $user->appNotifications()->unread()->count(),
            'unseen_count' => $user->appNotifications()->unseen()->count(),
        ]);
    }

    // POST: Mark all unread notifications for the authenticated user as read
    public function markAllRead(Request $request)
    {
        $user = $request->user();
        $now = now();

        $updatedCount = DB::transaction(function () use ($user, $now) {
            $user->appNotifications()
                ->unseen()
                ->update([
                    'seen_at' => $now,
                    'updated_at' => $now,
                ]);

            return $user->appNotifications()
                ->unread()
                ->update([
                    'read_at' => $now,
                    'updated_at' => $now,
                ]);
        });

        return response()->json([
            'message' => $updatedCount > 0
                ? 'All notifications marked as read.'
                : 'No unread notifications to mark.',
            'updated_count' => $updatedCount,
            'unread_count' => $user->appNotifications()->unread()->count(),
            'unseen_count' => $user->appNotifications()->unseen()->count(),
        ]);
    }

    // DELETE: Delete a single notification owned by the authenticated user
    public function destroy(Request $request, int $notification)
    {
        $user = $request->user();
        $record = $user->appNotifications()->findOrFail($notification);
        $record->delete();

        return response()->json([
            'message' => 'Notification deleted.',
            'deleted_id' => $notification,
            'unread_count' => $user->appNotifications()->unread()->count(),
            'unseen_count' => $user->appNotifications()->unseen()->count(),
        ]);
    }

    // DELETE: Clear all read notifications for the authenticated user
    public function clearRead(Request $request)
    {
        $user = $request->user();

        $deletedCount = $user->appNotifications()
            ->read()
            ->delete();

        return response()->json([
            'message' => $deletedCount > 0
                ? "Cleared {$deletedCount} read notification(s)."
                : 'No read notifications to clear.',
            'deleted_count' => $deletedCount,
            'unread_count' => $user->appNotifications()->unread()->count(),
            'unseen_count' => $user->appNotifications()->unseen()->count(),
        ]);
    }
}
