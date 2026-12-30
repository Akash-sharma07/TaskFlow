<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class ApplicationErrorLog extends Model
{
    public const SEVERITY_LOW = 'low';
    public const SEVERITY_MEDIUM = 'medium';
    public const SEVERITY_HIGH = 'high';
    public const SEVERITY_CRITICAL = 'critical';

    public const SEVERITIES = [
        self::SEVERITY_LOW,
        self::SEVERITY_MEDIUM,
        self::SEVERITY_HIGH,
        self::SEVERITY_CRITICAL,
    ];

    protected $fillable = [
        'fingerprint',
        'module_key',
        'category',
        'exception_class',
        'friendly_title',
        'sanitized_summary',
        'user_impact',
        'suggested_action',
        'severity',
        'occurrence_count',
        'first_seen_at',
        'last_seen_at',
    ];

    protected function casts(): array
    {
        return [
            'occurrence_count' => 'integer',
            'first_seen_at' => 'datetime',
            'last_seen_at' => 'datetime',
        ];
    }
}
