<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class FocusPreference extends Model
{
    protected $fillable = [
        'user_id',
        'focus_duration_minutes',
        'short_break_minutes',
        'long_break_minutes',
        'daily_goal_minutes',
        'completed_focus_in_cycle',
        'sound_enabled',
        'reminder_enabled',
        'reminder_time',
    ];

    protected function casts(): array
    {
        return [
            'focus_duration_minutes' => 'integer',
            'short_break_minutes' => 'integer',
            'long_break_minutes' => 'integer',
            'daily_goal_minutes' => 'integer',
            'completed_focus_in_cycle' => 'integer',
            'sound_enabled' => 'boolean',
            'reminder_enabled' => 'boolean',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
