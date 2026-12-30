<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class RecurringTask extends Model
{
    protected $fillable = [
        'user_id',
        'title',
        'description',
        'priority',
        'category',
        'reminder_time',
        'frequency',
        'repeat_interval',
        'days_of_week',
        'start_date',
        'end_date',
        'is_active',
        'next_occurrence_date',
    ];

    protected function casts(): array
    {
        return [
            'days_of_week' => 'array',
            'start_date' => 'date:Y-m-d',
            'end_date' => 'date:Y-m-d',
            'is_active' => 'boolean',
            'repeat_interval' => 'integer',
            'next_occurrence_date' => 'date:Y-m-d',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function todos(): HasMany
    {
        return $this->hasMany(Todo::class);
    }
}
