<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class SystemModuleMetric extends Model
{
    protected $fillable = [
        'module_key',
        'metric_date',
        'attempt_count',
        'success_count',
        'system_error_count',
        'last_attempt_at',
        'last_success_at',
        'last_error_at',
        'last_friendly_error',
    ];

    protected function casts(): array
    {
        return [
            'metric_date' => 'date:Y-m-d',
            'attempt_count' => 'integer',
            'success_count' => 'integer',
            'system_error_count' => 'integer',
            'last_attempt_at' => 'datetime',
            'last_success_at' => 'datetime',
            'last_error_at' => 'datetime',
        ];
    }
}
