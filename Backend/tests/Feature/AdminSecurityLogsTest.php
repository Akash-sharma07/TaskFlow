<?php

namespace Tests\Feature;

use App\Models\AdminAuditLog;
use App\Models\SecurityLog;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Tests\TestCase;

class AdminSecurityLogsTest extends TestCase
{
    use RefreshDatabase;

    private function createSuperAdmin(string $email = 'super@taskflow.test'): User
    {
        $user = User::factory()->create([
            'name' => 'Super Owner',
            'email' => $email,
            'password' => Hash::make('SuperSecret123!'),
        ]);
        $user->role = User::ROLE_SUPER_ADMIN;
        $user->role_assigned_at = now();
        $user->save();

        return $user;
    }

    private function createAdmin(string $email = 'admin@taskflow.test'): User
    {
        $user = User::factory()->create([
            'name' => 'Security Admin',
            'email' => $email,
            'password' => Hash::make('AdminSecret123!'),
        ]);
        $user->role = User::ROLE_ADMIN;
        $user->role_assigned_at = now();
        $user->save();

        return $user;
    }

    public function test_login_success_failed_unknown_email_and_logout_record_safe_security_logs(): void
    {
        $user = User::factory()->create([
            'name' => 'Neha Patel',
            'email' => 'neha@example.com',
            'password' => Hash::make('CorrectPass123!'),
        ]);

        // 1. Failed login for nonexistent user
        $this->withHeaders(['Referer' => 'http://localhost:5173', 'User-Agent' => 'Mozilla/5.0 (Windows NT 10.0) Chrome/126.0.0.0'])
            ->postJson('/api/login', [
                'email' => 'ghost@example.com',
                'password' => 'SuperWrongPassword999!',
            ])
            ->assertStatus(422);

        $ghostLog = SecurityLog::query()->where('email', 'ghost@example.com')->first();
        $this->assertNotNull($ghostLog);
        $this->assertNull($ghostLog->user_id);
        $this->assertSame(SecurityLog::EVENT_LOGIN_FAILED, $ghostLog->event_type);
        $this->assertSame('failed', $ghostLog->status);
        $this->assertStringNotContainsString('SuperWrongPassword999!', json_encode($ghostLog->toArray()));

        // 2. Successful login
        $this->withHeaders(['Referer' => 'http://localhost:5173', 'User-Agent' => 'Mozilla/5.0 (Windows NT 10.0) Chrome/126.0.0.0'])
            ->postJson('/api/login', [
                'email' => 'neha@example.com',
                'password' => 'CorrectPass123!',
            ])
            ->assertOk();

        $loginLog = SecurityLog::query()
            ->where('user_id', $user->id)
            ->where('event_type', SecurityLog::EVENT_LOGIN_SUCCESS)
            ->first();
        $this->assertNotNull($loginLog);
        $this->assertSame('success', $loginLog->status);
        $this->assertSame('Chrome on Windows', $loginLog->device_info);
        $this->assertStringNotContainsString('CorrectPass123!', json_encode($loginLog->toArray()));

        // 3. Logout captures user before invalidation
        $this->actingAs($user)
            ->withHeaders(['Referer' => 'http://localhost:5173'])
            ->postJson('/api/logout')
            ->assertOk();

        $logoutLog = SecurityLog::query()
            ->where('user_id', $user->id)
            ->where('event_type', SecurityLog::EVENT_LOGOUT)
            ->first();
        $this->assertNotNull($logoutLog);
        $this->assertSame('neha@example.com', $logoutLog->email);
    }

    public function test_multiple_failed_logins_and_suspended_attempts_trigger_deduplicated_suspicious_alerts(): void
    {
        $target = User::factory()->create([
            'email' => 'target@example.com',
            'password' => Hash::make('RealPass123!'),
        ]);

        // 6 failed attempts from same IP/email (threshold = 5 triggers medium alert once; 6th hits throttle)
        for ($i = 0; $i < 6; $i++) {
            $this->withHeaders(['Referer' => 'http://localhost:5173'])
                ->postJson('/api/login', [
                    'email' => 'target@example.com',
                    'password' => 'WrongPass!',
                ]);
        }

        // 2 more attempts push total >= 8 -> high severity escalation
        for ($i = 0; $i < 2; $i++) {
            $this->withHeaders(['Referer' => 'http://localhost:5173'])
                ->postJson('/api/login', [
                    'email' => 'target@example.com',
                    'password' => 'WrongPass!',
                ]);
        }

        $emailAlerts = SecurityLog::query()
            ->where('event_type', SecurityLog::EVENT_SUSPICIOUS_FAILED_LOGINS)
            ->where('email', 'target@example.com')
            ->get();

        // Expect deduplicated alerts: at most 1 medium + 1 high (never 4 alerts across 5,6,7,8!)
        $this->assertCount(2, $emailAlerts);
        $this->assertTrue($emailAlerts->contains('severity', SecurityLog::SEVERITY_MEDIUM));
        $this->assertTrue($emailAlerts->contains('severity', SecurityLog::SEVERITY_HIGH));

        $ipAlerts = SecurityLog::query()
            ->where('event_type', SecurityLog::EVENT_SUSPICIOUS_IP_FAILURES)
            ->get();
        $this->assertCount(2, $ipAlerts);

        // Repeated unauthorized attempts trigger suspicious_unauthorized_access once inside cooldown
        $unauthorized = User::factory()->create(['email' => 'intruder@example.com']);
        for ($i = 0; $i < 5; $i++) {
            $this->actingAs($unauthorized)
                ->getJson('/api/admin/security-logs')
                ->assertForbidden();
        }

        $this->assertSame(
            5,
            SecurityLog::query()
                ->where('event_type', SecurityLog::EVENT_UNAUTHORIZED_ACCESS)
                ->where('user_id', $unauthorized->id)
                ->count()
        );
        $this->assertSame(
            1,
            SecurityLog::query()
                ->where('event_type', SecurityLog::EVENT_SUSPICIOUS_UNAUTHORIZED_ACCESS)
                ->where('user_id', $unauthorized->id)
                ->count()
        );

        // Suspended account login attempts (fresh client IP) trigger blocked + suspicious alert
        $suspended = User::factory()->create([
            'email' => 'suspended@example.com',
            'password' => Hash::make('ValidPass123!'),
        ]);
        $suspended->status = User::STATUS_SUSPENDED;
        $suspended->suspended_at = now();
        $suspended->suspension_reason = 'Locked account';
        $suspended->save();

        for ($i = 0; $i < 2; $i++) {
            $this->withServerVariables(['REMOTE_ADDR' => '10.10.10.55'])
                ->withHeaders(['Referer' => 'http://localhost:5173'])
                ->postJson('/api/login', [
                    'email' => 'suspended@example.com',
                    'password' => 'ValidPass123!',
                ])
                ->assertForbidden();
        }

        $this->assertSame(
            2,
            SecurityLog::query()
                ->where('event_type', SecurityLog::EVENT_SUSPENDED_LOGIN_ATTEMPT)
                ->where('user_id', $suspended->id)
                ->count()
        );
        $this->assertSame(
            1,
            SecurityLog::query()
                ->where('event_type', SecurityLog::EVENT_SUSPICIOUS_SUSPENDED_ATTEMPTS)
                ->where('user_id', $suspended->id)
                ->count()
        );
    }

    public function test_role_permissions_filters_search_and_immutability_on_security_logs(): void
    {
        $superAdmin = $this->createSuperAdmin();
        $admin = $this->createAdmin();
        $normalUser = User::factory()->create(['email' => 'normal@taskflow.test']);

        // Normal user blocked
        $this->actingAs($normalUser)->getJson('/api/admin/security-logs/statistics')->assertForbidden();
        $this->actingAs($normalUser)->getJson('/api/admin/security-logs')->assertForbidden();

        // Populate mixed security & admin audit logs
        SecurityLog::create([
            'user_id' => $normalUser->id,
            'email' => 'normal@taskflow.test',
            'event_type' => SecurityLog::EVENT_LOGIN_SUCCESS,
            'category' => SecurityLog::CATEGORY_AUTH,
            'status' => SecurityLog::STATUS_SUCCESS,
            'severity' => SecurityLog::SEVERITY_LOW,
            'ip_address' => '192.168.1.10',
            'device_info' => 'Chrome on Windows',
        ]);

        SecurityLog::create([
            'user_id' => null,
            'email' => 'attacker@evil.test',
            'event_type' => SecurityLog::EVENT_SUSPICIOUS_FAILED_LOGINS,
            'category' => SecurityLog::CATEGORY_SUSPICIOUS,
            'status' => SecurityLog::STATUS_DETECTED,
            'severity' => SecurityLog::SEVERITY_HIGH,
            'ip_address' => '203.0.113.42',
            'device_info' => 'Firefox on Linux',
        ]);

        AdminAuditLog::create([
            'actor_user_id' => $superAdmin->id,
            'target_user_id' => null,
            'action' => AdminAuditLog::ACTION_USER_PERMANENTLY_DELETED,
            'metadata' => [
                'account_label' => 'User #99',
                'email_hash' => 'secret_hash_must_not_leak',
            ],
        ]);

        // Admin can read stats & filtered logs
        $stats = $this->actingAs($admin)
            ->getJson('/api/admin/security-logs/statistics')
            ->assertOk();
        $stats->assertJsonPath('successful_logins', 1);
        $stats->assertJsonPath('suspicious_events', 1);
        $stats->assertJsonPath('admin_actions', 1);

        $allLogs = $this->actingAs($admin)
            ->getJson('/api/admin/security-logs?filter=all')
            ->assertOk();
        // 2 unauthorized_access events from $normalUser's 403 checks above + 3 seeded records = 5
        $this->assertSame(5, $allLogs->json('meta.total'));
        $this->assertStringNotContainsString('secret_hash_must_not_leak', $allLogs->getContent());

        // Filter by suspicious & IP search
        $suspiciousRes = $this->actingAs($admin)
            ->getJson('/api/admin/security-logs?filter=suspicious&search=203.0.113.42&severity=high')
            ->assertOk();
        $this->assertCount(1, $suspiciousRes->json('data'));
        $this->assertSame('attacker@evil.test', $suspiciousRes->json('data.0.email'));

        // Filter by admin actions
        $auditRes = $this->actingAs($admin)
            ->getJson('/api/admin/security-logs?filter=admin_actions')
            ->assertOk();
        $this->assertCount(1, $auditRes->json('data'));
        $this->assertSame('User Permanently Deleted', $auditRes->json('data.0.event_label'));

        // Logs cannot be deleted or modified via API even by Super Admin
        $this->actingAs($superAdmin)->deleteJson('/api/admin/security-logs/1')->assertStatus(404);
    }

    public function test_session_management_is_super_admin_only_and_revokes_server_session_safely(): void
    {
        config([
            'session.driver' => 'database',
            'session.lifetime' => 120,
        ]);

        $superAdmin = $this->createSuperAdmin();
        $admin = $this->createAdmin();
        $member = User::factory()->create(['name' => 'Member User', 'email' => 'member@taskflow.test']);

        $memberRawSessionId = 'secret_session_cookie_id_12345';
        $memberPublicId = (string) Str::uuid();
        DB::table('sessions')->insert([
            'id' => $memberRawSessionId,
            'public_id' => $memberPublicId,
            'user_id' => $member->id,
            'ip_address' => '198.51.100.25',
            'user_agent' => 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15',
            'payload' => base64_encode('super_secret_payload'),
            'last_activity' => now()->timestamp,
            'created_at' => now()->subMinutes(10),
        ]);

        // Normal user & regular admin cannot access session management
        $this->actingAs($member)->getJson('/api/admin/security-sessions')->assertForbidden();
        $this->actingAs($admin)->getJson('/api/admin/security-sessions')->assertForbidden();
        $this->actingAs($admin)->deleteJson("/api/admin/security-sessions/{$memberPublicId}")->assertForbidden();

        // Super Admin can list sessions without seeing raw session ID or payload
        $listRes = $this->actingAs($superAdmin)
            ->getJson('/api/admin/security-sessions')
            ->assertOk();

        $listRes->assertJsonPath('supported', true);
        $this->assertCount(1, $listRes->json('data'));
        $this->assertSame($memberPublicId, $listRes->json('data.0.public_id'));
        $this->assertSame('Safari on macOS', $listRes->json('data.0.device_info'));
        $this->assertStringNotContainsString($memberRawSessionId, $listRes->getContent());
        $this->assertStringNotContainsString('super_secret_payload', $listRes->getContent());

        // Revoke member's database session
        $this->actingAs($superAdmin)
            ->deleteJson("/api/admin/security-sessions/{$memberPublicId}")
            ->assertOk();

        $this->assertDatabaseMissing('sessions', ['id' => $memberRawSessionId]);
        $this->assertDatabaseHas('admin_audit_logs', [
            'actor_user_id' => $superAdmin->id,
            'target_user_id' => $member->id,
            'action' => AdminAuditLog::ACTION_SESSION_REVOKED,
        ]);
        $this->assertDatabaseHas('security_logs', [
            'user_id' => $member->id,
            'event_type' => SecurityLog::EVENT_SESSION_REVOKED,
        ]);
    }
}
