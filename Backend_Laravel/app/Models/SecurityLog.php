<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SecurityLog extends Model
{
    public const EVENT_LOGIN_SUCCESS = 'login_success';
    public const EVENT_LOGIN_FAILED = 'login_failed';
    public const EVENT_LOGOUT = 'logout';
    public const EVENT_SUSPENDED_LOGIN_ATTEMPT = 'suspended_login_attempt';
    public const EVENT_UNAUTHORIZED_ACCESS = 'unauthorized_access';
    public const EVENT_SESSION_REVOKED = 'session_revoked';

    public const EVENT_SUSPICIOUS_FAILED_LOGINS = 'suspicious_failed_logins';
    public const EVENT_SUSPICIOUS_IP_FAILURES = 'suspicious_ip_failures';
    public const EVENT_SUSPICIOUS_SUSPENDED_ATTEMPTS = 'suspicious_suspended_attempts';
    public const EVENT_SUSPICIOUS_UNAUTHORIZED_ACCESS = 'suspicious_unauthorized_access';

    public const CATEGORY_AUTH = 'auth';
    public const CATEGORY_SUSPICIOUS = 'suspicious';
    public const CATEGORY_SESSION = 'session';

    public const STATUS_SUCCESS = 'success';
    public const STATUS_FAILED = 'failed';
    public const STATUS_BLOCKED = 'blocked';
    public const STATUS_DETECTED = 'detected';

    public const SEVERITY_LOW = 'low';
    public const SEVERITY_MEDIUM = 'medium';
    public const SEVERITY_HIGH = 'high';

    public const SEVERITIES = [
        self::SEVERITY_LOW,
        self::SEVERITY_MEDIUM,
        self::SEVERITY_HIGH,
    ];

    protected $fillable = [
        'user_id',
        'email',
        'event_type',
        'category',
        'status',
        'severity',
        'ip_address',
        'user_agent',
        'device_info',
        'metadata',
    ];

    protected function casts(): array
    {
        return [
            'user_id' => 'integer',
            'metadata' => 'array',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
