<?php

namespace App\Http\Controllers;

use App\Models\ActivityLog;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class ActivityController extends Controller
{
    public function storeVisit(Request $request)
    {
        $userId = (int) $request->user()->id;

        // Deduplicate rapid reloads and multi-tab visits atomically within a 15-minute window
        $recentVisitExists = DB::transaction(function () use ($userId) {
            User::query()->lockForUpdate()->findOrFail($userId);

            $exists = ActivityLog::query()
                ->where('user_id', $userId)
                ->where('activity_type', 'app_visit')
                ->where('created_at', '>=', now()->subMinutes(15))
                ->exists();

            if (!$exists) {
                ActivityLog::create([
                    'user_id' => $userId,
                    'todo_id' => null,
                    'activity_type' => 'app_visit',
                ]);
            }

            return $exists;
        });

        return response()->json([
            'message' => 'App visit recorded successfully',
            'deduplicated' => $recentVisitExists,
        ]);
    }
}