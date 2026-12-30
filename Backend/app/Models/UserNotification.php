<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class UserNotification extends Model
{
    public const TYPE_REMINDER = 'reminder';
    public const TYPE_OVERDUE = 'overdue';
    public const TYPE_UPCOMING = 'upcoming';
    public const TYPE_FOCUS = 'focus';
    public const TYPE_TASK_UPDATE = 'task_update';
    public const TYPE_SYSTEM = 'system';

    public const ALL_TYPES = [
        self::TYPE_REMINDER,
        self::TYPE_OVERDUE,
        self::TYPE_UPCOMING,
        self::TYPE_FOCUS,
        self::TYPE_TASK_UPDATE,
        self::TYPE_SYSTEM,
    ];

    protected $table = 'notifications';

    protected $fillable = [
        'user_id',
        'type',
        'title',
        'message',
        'data',
        'event_key',
        'seen_at',
        'read_at',
    ];

    protected $hidden = [
        'event_key',
    ];

    protected $appends = [
        'is_seen',
        'is_read',
    ];

    protected function casts(): array
    {
        return [
            'user_id' => 'integer',
            'data' => 'array',
            'seen_at' => 'datetime',
            'read_at' => 'datetime',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function getIsSeenAttribute(): bool
    {
        return $this->seen_at !== null;
    }

    public function getIsReadAttribute(): bool
    {
        return $this->read_at !== null;
    }

    public function scopeUnseen(Builder $query): Builder
    {
        return $query->whereNull('seen_at');
    }

    public function scopeUnread(Builder $query): Builder
    {
        return $query->whereNull('read_at');
    }

    public function scopeRead(Builder $query): Builder
    {
        return $query->whereNotNull('read_at');
    }

    public function scopeForType(Builder $query, string $type): Builder
    {
        return $query->where('type', $type);
    }
}
