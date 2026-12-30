<?php

namespace App\Http\Controllers;

use App\Models\FocusSession;
use App\Services\FocusSessionService;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class FocusController extends Controller
{
    public function __construct(
        private readonly FocusSessionService $focusService
    ) {}

    // GET: Active focus session, preferences, break suggestion & daily summary
    public function active(Request $request)
    {
        return response()->json(
            $this->focusService->getStatePayload($request->user())
        );
    }

    // POST: Start a focus or break session
    public function start(Request $request)
    {
        $validated = $request->validate([
            'session_type' => [
                'required',
                Rule::in([
                    FocusSession::TYPE_FOCUS,
                    FocusSession::TYPE_SHORT_BREAK,
                    FocusSession::TYPE_LONG_BREAK,
                ]),
            ],
            'todo_id' => 'nullable|integer|min:1',
            'duration_minutes' => 'nullable|integer|min:1|max:240',
        ]);

        return response()->json(
            $this->focusService->startSession($request->user(), $validated),
            201
        );
    }

    // PATCH: Pause a running session
    public function pause(Request $request, int $focusSession)
    {
        return response()->json(
            $this->focusService->pauseSession($request->user(), $focusSession)
        );
    }

    // PATCH: Resume a paused session
    public function resume(Request $request, int $focusSession)
    {
        return response()->json(
            $this->focusService->resumeSession($request->user(), $focusSession)
        );
    }

    // PATCH: Confirm completion of a running session
    public function complete(Request $request, int $focusSession)
    {
        return response()->json(
            $this->focusService->completeSession($request->user(), $focusSession)
        );
    }

    // PATCH: End a running or paused session early (interrupt/cancel)
    public function end(Request $request, int $focusSession)
    {
        return response()->json(
            $this->focusService->endSession($request->user(), $focusSession)
        );
    }

    // GET: Focus session history & recent daily totals
    public function history(Request $request)
    {
        $validated = $request->validate([
            'limit' => 'nullable|integer|min:1|max:100',
            'offset' => 'nullable|integer|min:0',
        ]);

        return response()->json(
            $this->focusService->getHistory(
                $request->user(),
                (int) ($validated['limit'] ?? 30),
                (int) ($validated['offset'] ?? 0)
            )
        );
    }

    // GET: Weekly focus productivity report
    public function weeklyReport(Request $request)
    {
        return response()->json(
            $this->focusService->getWeeklyReport($request->user())
        );
    }

    // PUT: Update focus durations, daily goal, sound, and reminder preferences
    public function updatePreferences(Request $request)
    {
        $validated = $request->validate([
            'focus_duration_minutes' => 'sometimes|integer|min:1|max:240',
            'short_break_minutes' => 'sometimes|integer|min:1|max:60',
            'long_break_minutes' => 'sometimes|integer|min:1|max:90',
            'daily_goal_minutes' => 'sometimes|integer|min:5|max:720',
            'sound_enabled' => 'sometimes|boolean',
            'reminder_enabled' => 'sometimes|boolean',
            'reminder_time' => 'sometimes|date_format:H:i',
        ]);

        return response()->json(
            $this->focusService->updatePreferences($request->user(), $validated)
        );
    }
}
