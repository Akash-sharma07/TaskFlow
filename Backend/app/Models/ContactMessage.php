<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class ContactMessage extends Model
{
    public const CATEGORY_GENERAL = 'general';
    public const CATEGORY_FEEDBACK = 'feedback';
    public const CATEGORY_BUG = 'bug';
    public const CATEGORY_FEATURE = 'feature';

    public const CATEGORIES = [
        self::CATEGORY_GENERAL => 'General Inquiry',
        self::CATEGORY_FEEDBACK => 'Feedback',
        self::CATEGORY_BUG => 'Bug Report',
        self::CATEGORY_FEATURE => 'Feature Request',
    ];

    public const STATUS_NEW = 'new';
    public const STATUS_IN_PROGRESS = 'in_progress';
    public const STATUS_RESOLVED = 'resolved';

    public const STATUSES = [
        self::STATUS_NEW,
        self::STATUS_IN_PROGRESS,
        self::STATUS_RESOLVED,
    ];

    protected $fillable = [
        'category',
        'subject',
        'message',
    ];

    protected function casts(): array
    {
        return [
            'user_id' => 'integer',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function notes(): HasMany
    {
        return $this->hasMany(ContactMessageNote::class)
            ->orderByDesc('created_at')
            ->orderByDesc('id');
    }
}
