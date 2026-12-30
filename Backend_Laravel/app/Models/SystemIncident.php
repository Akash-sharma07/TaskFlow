<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class SystemIncident extends Model
{
    public const STATUS_ONGOING = 'ongoing';
    public const STATUS_RESOLVED = 'resolved';

    protected $fillable = [
        'component_key',
        'component_type',
        'component_name',
        'title',
        'severity',
        'status',
        'previous_status',
        'triggered_status',
        'user_impact',
        'resolution_summary',
        'started_at',
        'resolved_at',
    ];

    protected function casts(): array
    {
        return [
            'started_at' => 'datetime',
            'resolved_at' => 'datetime',
        ];
    }
}
