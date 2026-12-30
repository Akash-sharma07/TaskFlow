<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AdminAuditLog extends Model
{
    public const ACTION_ADMIN_GRANTED = 'admin_granted';
    public const ACTION_ADMIN_REVOKED = 'admin_revoked';
    public const ACTION_USER_SUSPENDED = 'user_suspended';
    public const ACTION_USER_RESTORED = 'user_restored';
    public const ACTION_USER_PERMANENTLY_DELETED = 'user_permanently_deleted';
    public const ACTION_SESSION_REVOKED = 'session_revoked';
    public const ACTION_HEALTH_DIAGNOSTICS_VIEWED = 'system_health_diagnostics_viewed';

    protected $fillable = [
        'actor_user_id',
        'target_user_id',
        'action',
        'metadata',
    ];

    protected function casts(): array
    {
        return [
            'actor_user_id' => 'integer',
            'target_user_id' => 'integer',
            'metadata' => 'array',
        ];
    }

    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_user_id');
    }

    public function target(): BelongsTo
    {
        return $this->belongsTo(User::class, 'target_user_id');
    }
}
