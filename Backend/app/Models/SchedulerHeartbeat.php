<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class SchedulerHeartbeat extends Model
{
    public const STATUS_NEVER_RAN = 'never_ran';
    public const STATUS_RUNNING = 'running';
    public const STATUS_SUCCESS = 'success';
    public const STATUS_FAILED = 'failed';

    protected $fillable = [
        'command_name',
        'display_name',
        'expected_interval_minutes',
        'last_started_at',
        'last_finished_at',
        'last_success_at',
        'last_failure_at',
        'last_duration_ms',
        'last_status',
        'sanitized_error',
        'run_count',
        'failure_count',
    ];

    protected function casts(): array
    {
        return [
            'expected_interval_minutes' => 'integer',
            'last_started_at' => 'datetime',
            'last_finished_at' => 'datetime',
            'last_success_at' => 'datetime',
            'last_failure_at' => 'datetime',
            'last_duration_ms' => 'integer',
            'run_count' => 'integer',
            'failure_count' => 'integer',
        ];
    }
}
