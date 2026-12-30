<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\AdminAuditLog;
use App\Models\ApplicationErrorLog;
use App\Models\ContactMessage;
use App\Models\RecurringTask;
use App\Models\SecurityLog;
use App\Models\Todo;
use App\Models\User;
use App\Services\AdminUserDeletionService;
use App\Services\SystemHealthService;
use App\Services\SystemModuleMonitorService;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use RuntimeException;
use Tests\TestCase;
use ZipArchive;

class RoundTwoQaFixesTest extends TestCase
{
    use RefreshDatabase;

    private function createSuperAdmin(string $email = 'super-r2@taskflow.test'): User
    {
        $user = User::factory()->create([
            'name' => 'Super R2',
            'email' => $email,
            'password' => Hash::make('SuperSecret123!'),
        ]);
        $user->role = User::ROLE_SUPER_ADMIN;
        $user->role_assigned_at = now();
        $user->save();

        return $user;
    }

    private function createAdmin(string $email = 'admin-r2@taskflow.test'): User
    {
        $user = User::factory()->create([
            'name' => 'Admin R2',
            'email' => $email,
            'password' => Hash::make('AdminSecret123!'),
        ]);
        $user->role = User::ROLE_ADMIN;
        $user->role_assigned_at = now();
        $user->save();

        return $user;
    }

    public function test_regular_admin_cannot_see_target_ip_or_session_public_id_in_security_audit_logs(): void
    {
        $superAdmin = $this->createSuperAdmin();
        $admin = $this->createAdmin();
        $target = User::factory()->create(['name' => 'Target User']);
        $sessionUuid = (string) Str::uuid();

        AdminAuditLog::create([
            'actor_user_id' => $superAdmin->id,
            'target_user_id' => $target->id,
            'action' => AdminAuditLog::ACTION_SESSION_REVOKED,
            'metadata' => [
                'target_name' => $target->name,
                'target_ip' => '203.0.113.42',
                'session_public_id' => $sessionUuid,
            ],
        ]);

        // Regular admin must NOT see target_ip or session_public_id
        $adminResponse = $this->actingAs($admin)
            ->getJson('/api/admin/security-logs?filter=admin_actions')
            ->assertOk();

        $adminRow = collect($adminResponse->json('data'))->firstWhere('event_type', AdminAuditLog::ACTION_SESSION_REVOKED);
        $this->assertNotNull($adminRow);
        $this->assertSame('—', $adminRow['ip_address']);
        $this->assertArrayNotHasKey('target_ip', $adminRow['metadata']);
        $this->assertArrayNotHasKey('session_public_id', $adminRow['metadata']);

        // Super Admin retains operational visibility
        $superResponse = $this->actingAs($superAdmin)
            ->getJson('/api/admin/security-logs?filter=admin_actions')
            ->assertOk();

        $superRow = collect($superResponse->json('data'))->firstWhere('event_type', AdminAuditLog::ACTION_SESSION_REVOKED);
        $this->assertNotNull($superRow);
        $this->assertSame('203.0.113.42', $superRow['ip_address']);
        $this->assertSame($sessionUuid, $superRow['metadata']['session_public_id']);
    }

    public function test_health_diagnostics_viewed_audit_entry_uses_safe_target_label(): void
    {
        $superAdmin = $this->createSuperAdmin();

        AdminAuditLog::create([
            'actor_user_id' => $superAdmin->id,
            'target_user_id' => null,
            'action' => AdminAuditLog::ACTION_HEALTH_DIAGNOSTICS_VIEWED,
            'metadata' => ['section' => 'technical'],
        ]);

        $secResponse = $this->actingAs($superAdmin)
            ->getJson('/api/admin/security-logs?filter=admin_actions&severity=low')
            ->assertOk();

        $secRow = collect($secResponse->json('data'))
            ->firstWhere('event_type', AdminAuditLog::ACTION_HEALTH_DIAGNOSTICS_VIEWED);
        $this->assertNotNull($secRow);
        $this->assertSame('System Health Diagnostics Viewed', $secRow['event_label']);
        $this->assertStringContainsString('System Health Diagnostics', $secRow['user_name']);
        $this->assertStringNotContainsString('User Account', $secRow['user_name']);

        $overviewResponse = $this->actingAs($superAdmin)
            ->getJson('/api/admin/overview')
            ->assertOk();

        $overviewRow = collect($overviewResponse->json('recent_admin_actions'))
            ->firstWhere('action', AdminAuditLog::ACTION_HEALTH_DIAGNOSTICS_VIEWED);
        $this->assertNotNull($overviewRow);
        $this->assertSame('System Health Diagnostics', $overviewRow['target_label']);
    }

    public function test_feedback_store_note_rejects_array_payload_with_422(): void
    {
        $admin = $this->createAdmin();
        $user = User::factory()->create();
        $message = new ContactMessage([
            'category' => 'feedback',
            'subject' => 'Array note test',
            'message' => 'Testing array validation handling for admin notes.',
            'status' => ContactMessage::STATUS_NEW,
        ]);
        $message->user_id = $user->id;
        $message->save();

        $this->actingAs($admin)
            ->postJson("/api/admin/feedback/{$message->id}/notes", [
                'note' => ['not', 'a', 'string'],
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['note']);
    }

    public function test_legacy_mixed_case_email_user_can_log_in_and_duplicate_case_registration_fails(): void
    {
        $user = User::factory()->create([
            'email' => 'legacy-temp@example.com',
            'password' => Hash::make('StrongPass123!'),
        ]);
        // Simulate pre-existing mixed-case row directly in DB (bypassing model mutators).
        DB::table('users')->where('id', $user->id)->update(['email' => 'Legacy.User@Example.COM']);

        $this->postJson('/api/login', [
            'email' => 'legacy.user@example.com',
            'password' => 'StrongPass123!',
        ])
            ->assertOk()
            ->assertJsonPath('user.id', $user->id);

        $this->postJson('/api/register', [
            'name' => 'Duplicate Case',
            'email' => 'LEGACY.USER@EXAMPLE.COM',
            'password' => 'StrongPass123!',
            'password_confirmation' => 'StrongPass123!',
        ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['email']);
    }

    public function test_recurring_task_duplicate_submission_within_window_returns_409(): void
    {
        $user = User::factory()->create();
        $payload = [
            'title' => 'Morning Walk',
            'description' => '30 minutes walk',
            'priority' => 'medium',
            'category' => 'health',
            'frequency' => 'weekly',
            'repeat_interval' => 1,
            'days_of_week' => [1, 3, 5],
            'start_date' => today()->toDateString(),
        ];

        $this->actingAs($user)
            ->postJson('/api/recurring-tasks', $payload)
            ->assertStatus(201);

        $this->actingAs($user)
            ->postJson('/api/recurring-tasks', $payload)
            ->assertStatus(409);

        $this->assertSame(1, RecurringTask::query()->where('user_id', $user->id)->count());
    }

    public function test_fake_zip_renamed_to_docx_is_rejected_and_real_ooxml_docx_is_accepted(): void
    {
        Storage::fake('local');
        $user = User::factory()->create();
        $todo = $user->todos()->create([
            'title' => 'Attachment security task',
            'is_completed' => false,
        ]);

        // 1. Plain zip archive renamed to .docx must be rejected
        $fakePath = tempnam(sys_get_temp_dir(), 'tf_fake_') . '.docx';
        $fakeZip = new ZipArchive();
        $fakeZip->open($fakePath, ZipArchive::CREATE | ZipArchive::OVERWRITE);
        $fakeZip->addFromString('hello.txt', 'not a docx document');
        $fakeZip->close();

        try {
            $fakeUpload = new UploadedFile(
                $fakePath,
                'fake.docx',
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                null,
                true
            );

            $this->actingAs($user)
                ->post("/api/todos/{$todo->id}/attachments", ['files' => [$fakeUpload]], ['Accept' => 'application/json'])
                ->assertStatus(422);
        } finally {
            @unlink($fakePath);
        }

        // 2. Valid minimal OOXML .docx must be accepted
        $realPath = tempnam(sys_get_temp_dir(), 'tf_real_') . '.docx';
        $realZip = new ZipArchive();
        $realZip->open($realPath, ZipArchive::CREATE | ZipArchive::OVERWRITE);
        $realZip->addFromString('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>');
        $realZip->addFromString('word/document.xml', '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>');
        $realZip->close();

        try {
            $realUpload = new UploadedFile(
                $realPath,
                'real.docx',
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                null,
                true
            );

            $this->actingAs($user)
                ->post("/api/todos/{$todo->id}/attachments", ['files' => [$realUpload]], ['Accept' => 'application/json'])
                ->assertStatus(201);
        } finally {
            @unlink($realPath);
        }
    }

    public function test_permanent_user_deletion_scrubs_orphan_security_log_emails(): void
    {
        $superAdmin = $this->createSuperAdmin();
        $target = User::factory()->create([
            'email' => 'victim-scrub@example.com',
        ]);

        // Orphan failed-login log with user_id = null but matching email
        $orphanLog = SecurityLog::create([
            'user_id' => null,
            'email' => 'VICTIM-SCRUB@EXAMPLE.COM',
            'category' => SecurityLog::CATEGORY_AUTH,
            'event_type' => SecurityLog::EVENT_LOGIN_FAILED,
            'status' => 'failed',
            'severity' => SecurityLog::SEVERITY_LOW,
            'ip_address' => '198.51.100.10',
        ]);

        app(AdminUserDeletionService::class)->deleteUserPermanently(
            $superAdmin,
            $target->id,
            'victim-scrub@example.com'
        );

        $orphanLog->refresh();
        $this->assertNull($orphanLog->user_id);
        $this->assertSame('[deleted-user-' . $target->id . ']', $orphanLog->email);
    }

    public function test_focus_start_conflict_409_includes_server_now(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user)
            ->postJson('/api/focus/start', [
                'session_type' => 'focus',
                'duration_minutes' => 25,
            ])
            ->assertStatus(201);

        $conflict = $this->actingAs($user)
            ->postJson('/api/focus/start', [
                'session_type' => 'focus',
                'duration_minutes' => 25,
            ])
            ->assertStatus(409);

        $this->assertNotEmpty($conflict->json('server_now'));
    }

    public function test_system_health_error_insights_use_windowed_daily_buckets(): void
    {
        $health = app(SystemHealthService::class);
        $now = Carbon::now(config('app.timezone', 'Asia/Kolkata'));

        $oldError = ApplicationErrorLog::create([
            'fingerprint' => hash('sha256', 'old-40d-error'),
            'module_key' => 'task_management',
            'category' => 'Application Runtime',
            'exception_class' => 'RuntimeException',
            'friendly_title' => 'Old Recurring Error',
            'sanitized_summary' => 'Old summary',
            'severity' => ApplicationErrorLog::SEVERITY_MEDIUM,
            'occurrence_count' => 100,
            'first_seen_at' => $now->copy()->subDays(40),
            'last_seen_at' => $now,
        ]);

        DB::table('application_error_daily_counts')->insert([
            [
                'error_log_id' => $oldError->id,
                'bucket_date' => $now->copy()->subDays(40)->toDateString(),
                'occurrence_count' => 98,
                'created_at' => $now,
                'updated_at' => $now,
            ],
            [
                'error_log_id' => $oldError->id,
                'bucket_date' => $now->toDateString(),
                'occurrence_count' => 2,
                'created_at' => $now,
                'updated_at' => $now,
            ],
        ]);

        $insights24h = $health->buildErrorInsights($now, '24h', true);
        $this->assertSame(2, $insights24h['summary']['total_errors']);
        $this->assertSame(2, $insights24h['recent_errors'][0]['occurrence_count']);

        $modules = app(SystemModuleMonitorService::class)->evaluateModules($now, true);
        $taskMod = collect($modules)->firstWhere('key', 'task_management');
        $this->assertNotNull($taskMod);
        $this->assertSame(2, $taskMod['error_count']);
    }

    public function test_cron_commands_return_failure_when_item_processing_fails(): void
    {
        Mail::shouldReceive('to')->andThrow(new RuntimeException('Simulated SMTP outage'));

        $user = User::factory()->create();
        $todo = $user->todos()->create([
            'title' => 'Reminder failure test',
            'is_completed' => false,
            'due_date' => now()->toDateString(),
            'reminder_time' => now()->subMinute()->format('H:i:s'),
        ]);

        $exitCode = Artisan::call('app:send-todo-reminders');
        $this->assertSame(1, $exitCode);

        $todo->refresh();
        $this->assertNull($todo->reminder_sent_at);
    }

    public function test_sanctum_config_omits_localhost_defaults_in_production(): void
    {
        $prevEnvAppEnv = $_ENV['APP_ENV'] ?? null;
        $prevServerAppEnv = $_SERVER['APP_ENV'] ?? null;
        $prevGetenvAppEnv = getenv('APP_ENV');
        $prevEnvDomains = $_ENV['SANCTUM_STATEFUL_DOMAINS'] ?? null;
        $prevServerDomains = $_SERVER['SANCTUM_STATEFUL_DOMAINS'] ?? null;
        $prevGetenvDomains = getenv('SANCTUM_STATEFUL_DOMAINS');

        putenv('APP_ENV=production');
        $_ENV['APP_ENV'] = 'production';
        $_SERVER['APP_ENV'] = 'production';
        putenv('SANCTUM_STATEFUL_DOMAINS');
        unset($_ENV['SANCTUM_STATEFUL_DOMAINS'], $_SERVER['SANCTUM_STATEFUL_DOMAINS']);

        try {
            $sanctumConfig = require base_path('config/sanctum.php');
            $this->assertNotContains('localhost:5173', $sanctumConfig['stateful']);
            $this->assertNotContains('127.0.0.1:5173', $sanctumConfig['stateful']);
        } finally {
            if ($prevGetenvAppEnv !== false) {
                putenv("APP_ENV={$prevGetenvAppEnv}");
            } else {
                putenv('APP_ENV');
            }
            if ($prevEnvAppEnv !== null) {
                $_ENV['APP_ENV'] = $prevEnvAppEnv;
            } else {
                unset($_ENV['APP_ENV']);
            }
            if ($prevServerAppEnv !== null) {
                $_SERVER['APP_ENV'] = $prevServerAppEnv;
            } else {
                unset($_SERVER['APP_ENV']);
            }

            if ($prevGetenvDomains !== false) {
                putenv("SANCTUM_STATEFUL_DOMAINS={$prevGetenvDomains}");
            } else {
                putenv('SANCTUM_STATEFUL_DOMAINS');
            }
            if ($prevEnvDomains !== null) {
                $_ENV['SANCTUM_STATEFUL_DOMAINS'] = $prevEnvDomains;
            } else {
                unset($_ENV['SANCTUM_STATEFUL_DOMAINS']);
            }
            if ($prevServerDomains !== null) {
                $_SERVER['SANCTUM_STATEFUL_DOMAINS'] = $prevServerDomains;
            } else {
                unset($_SERVER['SANCTUM_STATEFUL_DOMAINS']);
            }
        }
    }

    public function test_activity_visit_deduplicates_within_window(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user)
            ->postJson('/api/activity/visit')
            ->assertOk()
            ->assertJsonPath('deduplicated', false);

        $this->actingAs($user)
            ->postJson('/api/activity/visit')
            ->assertOk()
            ->assertJsonPath('deduplicated', true);

        $this->assertSame(
            1,
            ActivityLog::query()
                ->where('user_id', $user->id)
                ->where('activity_type', 'app_visit')
                ->count()
        );
    }

    public function test_like_search_escapes_wildcards_cleanly(): void
    {
        $admin = $this->createAdmin();
        User::factory()->create(['name' => 'Percent_User', 'email' => 'percent_user@example.com']);
        User::factory()->create(['name' => 'PercentXUser', 'email' => 'percentxuser@example.com']);

        $res = $this->actingAs($admin)
            ->getJson('/api/admin/users?search=' . urlencode('Percent_'))
            ->assertOk();

        $names = collect($res->json('data'))->pluck('name')->all();
        $this->assertSame(['Percent_User'], $names);
    }
}
