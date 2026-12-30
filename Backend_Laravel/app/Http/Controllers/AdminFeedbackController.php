<?php

namespace App\Http\Controllers;

use App\Models\ContactMessage;
use App\Models\ContactMessageNote;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class AdminFeedbackController extends Controller
{
    // GET: Actual PostgreSQL feedback counts across statuses
    public function statistics()
    {
        $counts = ContactMessage::query()
            ->selectRaw('status, COUNT(*) as total')
            ->groupBy('status')
            ->pluck('total', 'status');

        $newCount = (int) ($counts[ContactMessage::STATUS_NEW] ?? 0);
        $inProgressCount = (int) ($counts[ContactMessage::STATUS_IN_PROGRESS] ?? 0);
        $resolvedCount = (int) ($counts[ContactMessage::STATUS_RESOLVED] ?? 0);

        return response()->json([
            'total' => $newCount + $inProgressCount + $resolvedCount,
            'new' => $newCount,
            'in_progress' => $inProgressCount,
            'resolved' => $resolvedCount,
        ]);
    }

    // GET: Paginated Feedback Inbox with search, category, status, and date filters
    public function index(Request $request)
    {
        $validated = $request->validate([
            'search' => 'nullable|string|max:120',
            'category' => [
                'nullable',
                Rule::in(array_merge(['all'], array_keys(ContactMessage::CATEGORIES))),
            ],
            'status' => [
                'nullable',
                Rule::in(array_merge(['all'], ContactMessage::STATUSES)),
            ],
            'date_from' => 'nullable|date_format:Y-m-d',
            'date_to' => 'nullable|date_format:Y-m-d',
            'per_page' => 'nullable|integer|min:1|max:50',
            'page' => 'nullable|integer|min:1',
        ]);

        $query = ContactMessage::query()
            ->with('user:id,name,email,role')
            ->withCount('notes');

        $search = trim((string) ($validated['search'] ?? ''));
        if ($search !== '') {
            $escaped = addcslashes(mb_strtolower($search), '\\%_');
            $pattern = '%' . $escaped . '%';

            $query->where(function ($subQuery) use ($pattern) {
                $subQuery
                    ->whereRaw("LOWER(subject) LIKE ? ESCAPE '\\'", [$pattern])
                    ->orWhereRaw("LOWER(message) LIKE ? ESCAPE '\\'", [$pattern])
                    ->orWhereHas('user', function ($userQuery) use ($pattern) {
                        $userQuery
                            ->whereRaw("LOWER(name) LIKE ? ESCAPE '\\'", [$pattern])
                            ->orWhereRaw("LOWER(email) LIKE ? ESCAPE '\\'", [$pattern]);
                    });
            });
        }

        $category = $validated['category'] ?? 'all';
        if ($category !== 'all') {
            $query->where('category', $category);
        }

        $status = $validated['status'] ?? 'all';
        if ($status !== 'all') {
            $query->where('status', $status);
        }

        if (!empty($validated['date_from'])) {
            $from = Carbon::createFromFormat('Y-m-d', $validated['date_from'], config('app.timezone'))
                ->startOfDay();
            $query->where('created_at', '>=', $from);
        }

        if (!empty($validated['date_to'])) {
            $to = Carbon::createFromFormat('Y-m-d', $validated['date_to'], config('app.timezone'))
                ->endOfDay();
            $query->where('created_at', '<=', $to);
        }

        $perPage = (int) ($validated['per_page'] ?? 20);
        $paginator = $query
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->paginate($perPage);

        return response()->json([
            'data' => $paginator->items(),
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'last_page' => $paginator->lastPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
            ],
        ]);
    }

    // GET: Single submission details with submitter info & private admin notes
    public function show(ContactMessage $contactMessage)
    {
        $contactMessage->load([
            'user:id,name,email,role',
            'notes.adminUser:id,name,email,role',
        ]);

        return response()->json([
            'submission' => $contactMessage,
        ]);
    }

    // PATCH: Update submission status (new, in_progress, resolved)
    public function updateStatus(Request $request, ContactMessage $contactMessage)
    {
        $validated = $request->validate([
            'status' => ['required', 'string', Rule::in(ContactMessage::STATUSES)],
        ]);

        $contactMessage->status = $validated['status'];
        $contactMessage->save();

        $contactMessage->load([
            'user:id,name,email,role',
            'notes.adminUser:id,name,email,role',
        ]);

        return response()->json([
            'message' => 'Feedback status updated.',
            'submission' => $contactMessage,
        ]);
    }

    // GET: List private admin notes for a feedback submission
    public function notes(ContactMessage $contactMessage)
    {
        $notes = $contactMessage->notes()
            ->with('adminUser:id,name,email,role')
            ->get();

        return response()->json([
            'notes' => $notes,
        ]);
    }

    // POST: Add a private admin note to a feedback submission
    public function storeNote(Request $request, ContactMessage $contactMessage)
    {
        if (is_string($request->input('note'))) {
            $request->merge([
                'note' => trim($request->input('note')),
            ]);
        }

        $validated = $request->validate([
            'note' => 'required|string|min:2|max:2000',
        ]);

        $note = new ContactMessageNote([
            'note' => $validated['note'],
        ]);
        $note->contact_message_id = $contactMessage->id;
        $note->admin_user_id = $request->user()->id;
        $note->save();

        $note->load('adminUser:id,name,email,role');

        return response()->json([
            'message' => 'Private admin note added.',
            'note' => $note,
        ], 201);
    }
}
