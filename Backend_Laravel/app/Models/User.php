<?php

namespace App\Models;

use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use RuntimeException;

class User extends Authenticatable
{
    /** @use HasFactory<UserFactory> */
    use HasFactory, Notifiable;

    public const ROLE_USER = 'user';
    public const ROLE_ADMIN = 'admin';
    public const ROLE_SUPER_ADMIN = 'super_admin';

    public const STATUS_ACTIVE = 'active';
    public const STATUS_SUSPENDED = 'suspended';

    public const STATUSES = [
        self::STATUS_ACTIVE,
        self::STATUS_SUSPENDED,
    ];

    public const ROLES = [
        self::ROLE_USER,
        self::ROLE_ADMIN,
        self::ROLE_SUPER_ADMIN,
    ];

    protected $fillable = [
        'name',
        'email',
        'password',
    ];

    protected $hidden = [
        'password',
        'remember_token',
    ];

    protected static function booted(): void
    {
        static::updating(function (User $user) {
            if (
                $user->getOriginal('role') === self::ROLE_SUPER_ADMIN &&
                $user->isDirty('role') &&
                $user->role !== self::ROLE_SUPER_ADMIN
            ) {
                throw new RuntimeException('The Super Admin role is permanent and cannot be downgraded.');
            }

            if (
                ($user->getOriginal('role') === self::ROLE_SUPER_ADMIN || $user->role === self::ROLE_SUPER_ADMIN) &&
                $user->isDirty('status') &&
                $user->status === self::STATUS_SUSPENDED
            ) {
                throw new RuntimeException('The Super Admin account is permanently protected and cannot be suspended.');
            }
        });

        static::deleting(function (User $user) {
            if (
                $user->getOriginal('role') === self::ROLE_SUPER_ADMIN ||
                $user->role === self::ROLE_SUPER_ADMIN
            ) {
                throw new RuntimeException('The Super Admin account is permanently protected and cannot be deleted.');
            }
        });
    }

    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'role_assigned_at' => 'datetime',
            'suspended_at' => 'datetime',
            'restored_at' => 'datetime',
            'password' => 'hashed',
        ];
    }

    public function isAdmin(): bool
    {
        return in_array($this->role, [self::ROLE_ADMIN, self::ROLE_SUPER_ADMIN], true);
    }

    public function isSuperAdmin(): bool
    {
        return $this->role === self::ROLE_SUPER_ADMIN;
    }

    public function isSuspended(): bool
    {
        return $this->status === self::STATUS_SUSPENDED;
    }

    public function toAuthPayload(): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'email' => $this->email,
            'role' => $this->role ?: self::ROLE_USER,
            'status' => $this->status ?: self::STATUS_ACTIVE,
            'role_assigned_at' => $this->role_assigned_at?->toIso8601String(),
            'suspended_at' => $this->suspended_at?->toIso8601String(),
            'profile_image' => $this->profile_image,
            'profile_image_url' => $this->profile_image
                ? asset('storage/' . $this->profile_image)
                : null,
        ];
    }

    public function suspendedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'suspended_by');
    }

    public function todos(): HasMany
    {
        return $this->hasMany(Todo::class);
    }

    public function recurringTasks(): HasMany
    {
        return $this->hasMany(RecurringTask::class);
    }

    public function focusSessions(): HasMany
    {
        return $this->hasMany(FocusSession::class);
    }

    public function focusPreference(): HasOne
    {
        return $this->hasOne(FocusPreference::class);
    }

    public function appNotifications(): HasMany
    {
        return $this->hasMany(UserNotification::class);
    }

    public function contactMessages(): HasMany
    {
        return $this->hasMany(ContactMessage::class);
    }

    public function contactMessageNotes(): HasMany
    {
        return $this->hasMany(ContactMessageNote::class, 'admin_user_id');
    }
}
