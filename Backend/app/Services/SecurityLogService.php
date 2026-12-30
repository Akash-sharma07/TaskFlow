<?php

namespace App\Services;

use App\Models\AdminAuditLog;
use App\Models\SecurityLog;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Throwable;

class SecurityLogService
{
    private const SENSITIVE_METADATA_KEYS = [
        'password',
        'password_confirmation',
        'current_password',
        'token',
        'access_token',
        'remember_token',
        'cookie',
        'cookies',
        'session_id',
        'payload',
        'csrf_token',
    ];

    public function recordLoginSuccess(Request $request, User $user): SecurityLog
    {
        $publicSessionId = $this->trackDatabaseSession($request, (int) $user->id);

        return $this->writeLog([
            'user_id' => $user->id,
            'email' => mb_strtolower((string) $user->email),
            'event_type' => SecurityLog::EVENT_LOGIN_SUCCESS,
            'category' => SecurityLog::CATEGORY_AUTH,
            'status' => SecurityLog::STATUS_SUCCESS,
            'severity' => SecurityLog::SEVERITY_LOW,
            'ip_address' => $request->ip(),
            'user_agent' => $this->truncateUserAgent($request->userAgent()),
            'device_info' => $this->parseDeviceInfo($request->userAgent()),
            'metadata' => $publicSessionId ? [
                'session_public_id' => $publicSessionId,
            ] : null,
        ]);
    }

    public function recordLoginFailed(Request $request, string $email, ?User $matchedUser = null, bool $throttled = false): SecurityLog
    {
        $normalizedEmail = mb_strtolower(trim($email));
        $ip = $request->ip();

        $log = $this->writeLog([
            'user_id' => $matchedUser?->id,
            'email' => $normalizedEmail !== '' ? $normalizedEmail : null,
            'event_type' => SecurityLog::EVENT_LOGIN_FAILED,
            'category' => SecurityLog::CATEGORY_AUTH,
            'status' => SecurityLog::STATUS_FAILED,
            'severity' => $throttled ? SecurityLog::SEVERITY_MEDIUM : SecurityLog::SEVERITY_LOW,
            'ip_address' => $ip,
            'user_agent' => $this->truncateUserAgent($request->userAgent()),
            'device_info' => $this->parseDeviceInfo($request->userAgent()),
            'metadata' => [
                'account_exists' => $matchedUser !== null,
                'throttled' => $throttled,
            ],
        ]);

        $this->evaluateFailedLoginThresholds($request, $normalizedEmail, $matchedUser, $ip);

        return $log;
    }

    public function recordSuspendedLoginAttempt(Request $request, User $user): SecurityLog
    {
        $ip = $request->ip();
        $normalizedEmail = mb_strtolower((string) $user->email);

        $log = $this->writeLog([
            'user_id' => $user->id,
            'email' => $normalizedEmail,
            'event_type' => SecurityLog::EVENT_SUSPENDED_LOGIN_ATTEMPT,
            'category' => SecurityLog::CATEGORY_AUTH,
            'status' => SecurityLog::STATUS_BLOCKED,
            'severity' => SecurityLog::SEVERITY_MEDIUM,
            'ip_address' => $ip,
            'user_agent' => $this->truncateUserAgent($request->userAgent()),
            'device_info' => $this->parseDeviceInfo($request->userAgent()),
            'metadata' => [
                'account_status' => User::STATUS_SUSPENDED,
            ],
        ]);

        $windowMinutes = max(1, (int) config('security.failed_login_window_minutes', 15));
        $threshold = max(2, (int) config('security.suspended_attempt_threshold', 2));
        $since = now()->subMinutes($windowMinutes);

        $attemptCount = SecurityLog::query()
            ->where('event_type', SecurityLog::EVENT_SUSPENDED_LOGIN_ATTEMPT)
            ->where('user_id', $user->id)
            ->where('created_at', '>=', $since)
            ->count();

        if ($attemptCount >= $threshold && !$this->hasRecentAlert(
            SecurityLog::EVENT_SUSPICIOUS_SUSPENDED_ATTEMPTS,
            $ip,
            $normalizedEmail
        )) {
            $this->writeLog([
                'user_id' => $user->id,
                'email' => $normalizedEmail,
                'event_type' => SecurityLog::EVENT_SUSPICIOUS_SUSPENDED_ATTEMPTS,
                'category' => SecurityLog::CATEGORY_SUSPICIOUS,
                'status' => SecurityLog::STATUS_DETECTED,
                'severity' => SecurityLog::SEVERITY_HIGH,
                'ip_address' => $ip,
                'user_agent' => $this->truncateUserAgent($request->userAgent()),
                'device_info' => $this->parseDeviceInfo($request->userAgent()),
                'metadata' => [
                    'attempts_in_window' => $attemptCount,
                    'window_minutes' => $windowMinutes,
                ],
            ]);
        }

        return $log;
    }

    public function recordLogout(Request $request, ?User $user): SecurityLog
    {
        return $this->writeLog([
            'user_id' => $user?->id,
            'email' => $user ? mb_strtolower((string) $user->email) : null,
            'event_type' => SecurityLog::EVENT_LOGOUT,
            'category' => SecurityLog::CATEGORY_AUTH,
            'status' => SecurityLog::STATUS_SUCCESS,
            'severity' => SecurityLog::SEVERITY_LOW,
            'ip_address' => $request->ip(),
            'user_agent' => $this->truncateUserAgent($request->userAgent()),
            'device_info' => $this->parseDeviceInfo($request->userAgent()),
            'metadata' => null,
        ]);
    }

    public function recordUnauthorizedAccess(Request $request, ?User $user, array $requiredRoles): SecurityLog
    {
        $ip = $request->ip();
        $email = $user ? mb_strtolower((string) $user->email) : null;

        $log = $this->writeLog([
            'user_id' => $user?->id,
            'email' => $email,
            'event_type' => SecurityLog::EVENT_UNAUTHORIZED_ACCESS,
            'category' => SecurityLog::CATEGORY_AUTH,
            'status' => SecurityLog::STATUS_BLOCKED,
            'severity' => SecurityLog::SEVERITY_MEDIUM,
            'ip_address' => $ip,
            'user_agent' => $this->truncateUserAgent($request->userAgent()),
            'device_info' => $this->parseDeviceInfo($request->userAgent()),
            'metadata' => [
                'path' => '/' . ltrim((string) $request->path(), '/'),
                'method' => $request->method(),
                'required_roles' => array_values($requiredRoles),
            ],
        ]);

        $windowMinutes = max(1, (int) config('security.unauthorized_window_minutes', 10));
        $threshold = max(2, (int) config('security.unauthorized_access_threshold', 4));
        $since = now()->subMinutes($windowMinutes);

        $hitCount = SecurityLog::query()
            ->where('event_type', SecurityLog::EVENT_UNAUTHORIZED_ACCESS)
            ->where('created_at', '>=', $since)
            ->where(function ($query) use ($user, $ip) {
                if ($user) {
                    $query->where('user_id', $user->id);
                } elseif ($ip) {
                    $query->where('ip_address', $ip);
                }
            })
            ->count();

        if ($hitCount >= $threshold && !$this->hasRecentAlert(
            SecurityLog::EVENT_SUSPICIOUS_UNAUTHORIZED_ACCESS,
            $ip,
            $email
        )) {
            $this->writeLog([
                'user_id' => $user?->id,
                'email' => $email,
                'event_type' => SecurityLog::EVENT_SUSPICIOUS_UNAUTHORIZED_ACCESS,
                'category' => SecurityLog::CATEGORY_SUSPICIOUS,
                'status' => SecurityLog::STATUS_DETECTED,
                'severity' => SecurityLog::SEVERITY_HIGH,
                'ip_address' => $ip,
                'user_agent' => $this->truncateUserAgent($request->userAgent()),
                'device_info' => $this->parseDeviceInfo($request->userAgent()),
                'metadata' => [
                    'attempts_in_window' => $hitCount,
                    'window_minutes' => $windowMinutes,
                    'last_path' => '/' . ltrim((string) $request->path(), '/'),
                ],
            ]);
        }

        return $log;
    }

    public function recordSessionRevoked(
        Request $request,
        User $actor,
        ?User $targetUser,
        string $publicSessionId,
        ?string $targetIp = null
    ): SecurityLog {
        AdminAuditLog::create([
            'actor_user_id' => $actor->id,
            'target_user_id' => $targetUser?->id,
            'action' => AdminAuditLog::ACTION_SESSION_REVOKED,
            'metadata' => [
                'target_name' => $targetUser?->name ?: 'User Account',
                'target_email' => $targetUser?->email,
                'session_public_id' => $publicSessionId,
                'target_ip' => $targetIp,
            ],
        ]);

        return $this->writeLog([
            'user_id' => $targetUser?->id,
            'email' => $targetUser ? mb_strtolower((string) $targetUser->email) : null,
            'event_type' => SecurityLog::EVENT_SESSION_REVOKED,
            'category' => SecurityLog::CATEGORY_SESSION,
            'status' => SecurityLog::STATUS_SUCCESS,
            'severity' => SecurityLog::SEVERITY_MEDIUM,
            'ip_address' => $targetIp ?: $request->ip(),
            'user_agent' => $this->truncateUserAgent($request->userAgent()),
            'device_info' => $this->parseDeviceInfo($request->userAgent()),
            'metadata' => [
                'session_public_id' => $publicSessionId,
                'revoked_by_user_id' => $actor->id,
                'revoked_by_name' => $actor->name,
            ],
        ]);
    }

    public function parseDeviceInfo(?string $userAgent): string
    {
        $ua = trim((string) $userAgent);
        if ($ua === '') {
            return 'Unknown Device';
        }

        $browser = 'Browser';
        if (str_contains($ua, 'Edg/')) {
            $browser = 'Edge';
        } elseif (str_contains($ua, 'OPR/') || str_contains($ua, 'Opera')) {
            $browser = 'Opera';
        } elseif (str_contains($ua, 'Chrome/') && !str_contains($ua, 'Edg/')) {
            $browser = 'Chrome';
        } elseif (str_contains($ua, 'Firefox/')) {
            $browser = 'Firefox';
        } elseif (str_contains($ua, 'Safari/') && !str_contains($ua, 'Chrome/')) {
            $browser = 'Safari';
        } elseif (stripos($ua, 'curl') !== false || stripos($ua, 'Postman') !== false || stripos($ua, 'Symfony') !== false) {
            $browser = 'API Client';
        }

        $os = 'Unknown OS';
        if (stripos($ua, 'Windows') !== false) {
            $os = 'Windows';
        } elseif (stripos($ua, 'iPhone') !== false || stripos($ua, 'iPad') !== false) {
            $os = 'iOS';
        } elseif (stripos($ua, 'Android') !== false) {
            $os = 'Android';
        } elseif (stripos($ua, 'Mac OS X') !== false || stripos($ua, 'Macintosh') !== false) {
            $os = 'macOS';
        } elseif (stripos($ua, 'Linux') !== false) {
            $os = 'Linux';
        }

        if ($browser === 'API Client' && $os === 'Unknown OS') {
            return 'API Client';
        }

        return "{$browser} on {$os}";
    }

    private function evaluateFailedLoginThresholds(
        Request $request,
        string $normalizedEmail,
        ?User $matchedUser,
        ?string $ip
    ): void {
        $windowMinutes = max(1, (int) config('security.failed_login_window_minutes', 15));
        $mediumThreshold = max(2, (int) config('security.failed_login_threshold', 5));
        $highThreshold = max($mediumThreshold, (int) config('security.failed_login_high_threshold', 8));
        $since = now()->subMinutes($windowMinutes);

        if ($normalizedEmail !== '') {
            $emailFailures = SecurityLog::query()
                ->where('event_type', SecurityLog::EVENT_LOGIN_FAILED)
                ->where('email', $normalizedEmail)
                ->where('created_at', '>=', $since)
                ->count();

            $severity = $emailFailures >= $highThreshold
                ? SecurityLog::SEVERITY_HIGH
                : SecurityLog::SEVERITY_MEDIUM;

            if ($emailFailures >= $mediumThreshold && !$this->hasRecentAlert(
                SecurityLog::EVENT_SUSPICIOUS_FAILED_LOGINS,
                null,
                $normalizedEmail,
                $severity
            )) {
                $this->writeLog([
                    'user_id' => $matchedUser?->id,
                    'email' => $normalizedEmail,
                    'event_type' => SecurityLog::EVENT_SUSPICIOUS_FAILED_LOGINS,
                    'category' => SecurityLog::CATEGORY_SUSPICIOUS,
                    'status' => SecurityLog::STATUS_DETECTED,
                    'severity' => $severity,
                    'ip_address' => $ip,
                    'user_agent' => $this->truncateUserAgent($request->userAgent()),
                    'device_info' => $this->parseDeviceInfo($request->userAgent()),
                    'metadata' => [
                        'attempts_in_window' => $emailFailures,
                        'window_minutes' => $windowMinutes,
                        'target_scope' => 'email',
                    ],
                ]);
            }
        }

        if ($ip !== null && $ip !== '') {
            $ipFailures = SecurityLog::query()
                ->where('event_type', SecurityLog::EVENT_LOGIN_FAILED)
                ->where('ip_address', $ip)
                ->where('created_at', '>=', $since)
                ->count();

            $severity = $ipFailures >= $highThreshold
                ? SecurityLog::SEVERITY_HIGH
                : SecurityLog::SEVERITY_MEDIUM;

            if ($ipFailures >= $mediumThreshold && !$this->hasRecentAlert(
                SecurityLog::EVENT_SUSPICIOUS_IP_FAILURES,
                $ip,
                null,
                $severity
            )) {
                $this->writeLog([
                    'user_id' => null,
                    'email' => $normalizedEmail !== '' ? $normalizedEmail : null,
                    'event_type' => SecurityLog::EVENT_SUSPICIOUS_IP_FAILURES,
                    'category' => SecurityLog::CATEGORY_SUSPICIOUS,
                    'status' => SecurityLog::STATUS_DETECTED,
                    'severity' => $severity,
                    'ip_address' => $ip,
                    'user_agent' => $this->truncateUserAgent($request->userAgent()),
                    'device_info' => $this->parseDeviceInfo($request->userAgent()),
                    'metadata' => [
                        'attempts_in_window' => $ipFailures,
                        'window_minutes' => $windowMinutes,
                        'target_scope' => 'ip_address',
                    ],
                ]);
            }
        }
    }

    private function hasRecentAlert(
        string $eventType,
        ?string $ip,
        ?string $email,
        ?string $requiredSeverity = null
    ): bool {
        $cooldownMinutes = max(1, (int) config('security.alert_cooldown_minutes', 15));
        $since = now()->subMinutes($cooldownMinutes);

        $query = SecurityLog::query()
            ->where('event_type', $eventType)
            ->where('created_at', '>=', $since);

        if ($email !== null && $email !== '') {
            $query->where('email', $email);
        } elseif ($ip !== null && $ip !== '') {
            $query->where('ip_address', $ip);
        }

        if ($requiredSeverity !== null) {
            $query->where('severity', $requiredSeverity);
        }

        return $query->exists();
    }

    private function trackDatabaseSession(Request $request, int $userId): ?string
    {
        if (config('session.driver') !== 'database' || !$request->hasSession()) {
            return null;
        }

        $sessionId = $request->session()->getId();
        if (!is_string($sessionId) || $sessionId === '') {
            return null;
        }

        $publicId = (string) Str::uuid();
        $createdAt = now();
        $ip = $request->ip();
        $ua = $this->truncateUserAgent($request->userAgent());

        $applyTracking = static function () use ($sessionId, $userId, $publicId, $createdAt, $ip, $ua): void {
            try {
                DB::table('sessions')
                    ->where('id', $sessionId)
                    ->update([
                        'user_id' => $userId,
                        'ip_address' => $ip,
                        'user_agent' => $ua,
                        'public_id' => $publicId,
                        'created_at' => $createdAt,
                    ]);
            } catch (Throwable) {
                // Session tracking failure must never break authentication.
            }
        };

        $applyTracking();
        app()->terminating($applyTracking);

        return $publicId;
    }

    private function writeLog(array $attributes): SecurityLog
    {
        $metadata = $attributes['metadata'] ?? null;
        if (is_array($metadata)) {
            $metadata = $this->sanitizeMetadata($metadata);
        }

        return SecurityLog::create([
            'user_id' => $attributes['user_id'] ?? null,
            'email' => $attributes['email'] ?? null,
            'event_type' => $attributes['event_type'],
            'category' => $attributes['category'],
            'status' => $attributes['status'],
            'severity' => $attributes['severity'] ?? SecurityLog::SEVERITY_LOW,
            'ip_address' => $attributes['ip_address'] ?? null,
            'user_agent' => $attributes['user_agent'] ?? null,
            'device_info' => $attributes['device_info'] ?? null,
            'metadata' => $metadata,
        ]);
    }

    private function sanitizeMetadata(array $metadata): array
    {
        $clean = [];
        foreach ($metadata as $key => $value) {
            if (in_array(strtolower((string) $key), self::SENSITIVE_METADATA_KEYS, true)) {
                continue;
            }
            $clean[$key] = is_array($value) ? $this->sanitizeMetadata($value) : $value;
        }
        return $clean;
    }

    private function truncateUserAgent(?string $userAgent): ?string
    {
        if (!is_string($userAgent) || trim($userAgent) === '') {
            return null;
        }
        return mb_substr(trim($userAgent), 0, 500);
    }
}
