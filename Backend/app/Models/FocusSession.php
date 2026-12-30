<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class FocusSession extends Model
{
    public const TYPE_FOCUS = 'focus';
    public const TYPE_SHORT_BREAK = 'short_break';
    public const TYPE_LONG_BREAK = 'long_break';

    public const STATUS_RUNNING = 'running';
    public const STATUS_PAUSED = 'paused';
    public const STATUS_COMPLETED = 'completed';
    public const STATUS_INTERRUPTED = 'interrupted';
    public const STATUS_CANCELLED = 'cancelled';

    protected $fillable = [
        'user_id',
        'todo_id',
        'session_type',
        'planned_duration_seconds',
        'accumulated_seconds',
        'actual_focused_seconds',
        'started_at',
        'last_resumed_at',
        'paused_at',
        'ended_at',
        'status',
        'cycle_position',
    ];

    protected function casts(): array
    {
        return [
            'planned_duration_seconds' => 'integer',
            'accumulated_seconds' => 'integer',
            'actual_focused_seconds' => 'integer',
            'cycle_position' => 'integer',
            'started_at' => 'datetime',
            'last_resumed_at' => 'datetime',
            'paused_at' => 'datetime',
            'ended_at' => 'datetime',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function todo(): BelongsTo
    {
        return $this->belongsTo(Todo::class);
    }

    public function isActive(): bool
    {
        return in_array($this->status, [self::STATUS_RUNNING, self::STATUS_PAUSED], true);
    }
}
