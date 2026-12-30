<?php

namespace Tests\Feature;

use App\Models\AdminAuditLog;
use App\Models\ApplicationErrorLog;
use App\Models\SchedulerHeartbeat;
use App\Models\SystemIncident;
use App\Models\User;
use App\Services\SystemHealthService;
use App\Services\SystemModuleMonitorService;
use Carbon\Carbon;
use Illuminate\Console\Events\ScheduledTaskFailed;
use Illuminate\Console\Events\ScheduledTaskFinished;
use Illuminate\Console\Events\ScheduledTaskStarting;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use RuntimeException;
use Tests\TestCase;

class AdminSystemHealthTest extends TestCase
{
    use RefreshDatabase;

    private function createSuperAdmin(string $email = 'super@taskflow.test'): User
    {
        $user = User::factory()->create(['name' => 'Super Owner', 'email' => $email]);
        $user->role = User::ROLE_SUPER_ADMIN;
        $user->role_assigned_at = now();
        $user->save();

        return $user;
    }

    private function createAdmin(string $email = 'admin@taskflow.test'): User
    {
        $user = User::factory()->create(['name' => 'Health Admin', 'email' => $email]);
        $user->role = User::ROLE_ADMIN;
        $user->role_assigned_at = now();
        $user->save();

        return $user;
    }

    public function test_role_based_access_and_technical_diagnostics_isolation(): void
    {
        $normalUser = User::factory()->create();
        $admin = $this->createAdmin();
        $superAdmin = $this->createSuperAdmin();

        // Regular users rejected on all system health endpoints
        $this->getJson('/api/admin/system-health')->assertUnauthorized();
        $this->actingAs($normalUser)->getJson('/api/admin/system-health')->assertForbidden();
        $this->actingAs($normalUser)->getJson('/api/admin/system-health/technical-diagnostics')->assertForbidden();

        // Regular Admin can access user-friendly view, CANNOT access restricted technical diagnostics
        $adminRes = $this->actingAs($admin)->getJson('/api/admin/system-health?refresh=1')->assertOk();
        $adminJson = $adminRes->getContent();

        $this->assertArrayNotHasKey('technical', $adminRes->json());
        $this->assertArrayNotHasKey('driver', $adminRes->json('services.database'));
        $this->assertArrayNotHasKey('laravel_version', $adminRes->json('services.application'));
        $this->assertStringNotContainsString('app:send-todo-reminders', $adminJson);
        $this->assertStringNotContainsString('PostgreSQL', $adminJson);

        $this->actingAs($admin)
            ->getJson('/api/admin/system-health/technical-diagnostics')
            ->assertForbidden();

        // Super Admin can access audited restricted technical diagnostics (without secrets)
        $techRes = $this->actingAs($superAdmin)
            ->getJson('/api/admin/system-health/technical-diagnostics?refresh=1')
            ->assertOk();

        $techRes->assertJsonPath('runtime.laravel_version', app()->version());
        $techRes->assertJsonPath('runtime.php_version', PHP_VERSION);
        $this->assertNotEmpty($techRes->json('scheduled_commands_technical'));
        $this->assertDatabaseHas('admin_audit_logs', [
            'actor_user_id' => $superAdmin->id,
            'action' => AdminAuditLog::ACTION_HEALTH_DIAGNOSTICS_VIEWED,
        ]);
    }

    public function test_database_storage_and_sync_queue_checks_report_accurately(): void
    {
        Storage::fake('local');
        config([
            'filesystems.default' => 'local',
            'queue.default' => 'sync',
        ]);

        $admin = $this->createAdmin();

        $res = $this->actingAs($admin)
            ->getJson('/api/admin/system-health?refresh=1')
            ->assertOk();

        $res->assertJsonPath('services.database.status', SystemHealthService::STATUS_HEALTHY);
        $res->assertJsonPath('services.storage.status', SystemHealthService::STATUS_HEALTHY);
        $res->assertJsonPath('services.queue.status', SystemHealthService::STATUS_NOT_APPLICABLE);
        $res->assertJsonPath('overview.queue_status', SystemHealthService::STATUS_NOT_APPLICABLE);
        $res->assertJsonPath('overview.queue_status_label', 'Not Applicable — Synchronous Processing');
        $res->assertJsonPath('services.scheduler.status', SystemHealthService::STATUS_UNKNOWN);
        $res->assertJsonPath('overview.application_status', SystemHealthService::STATUS_WARNING);

        $this->assertEmpty(Storage::disk('local')->allFiles('health-checks'));
    }

    public function test_database_failure_is_handled_gracefully_without_exposing_credentials(): void
    {
        $service = app(SystemHealthService::class);

        DB::shouldReceive('select')
            ->once()
            ->with('SELECT 1')
            ->andThrow(new RuntimeException(
                "SQLSTATE[08006] Connection refused in D:\\All Programs\\secret\\file.php (Connection: pgsql, SQL: select * from secret_table where token = 'Bearer xyz123')"
            ));

        $result = $service->checkDatabase(Carbon::now('Asia/Kolkata'));

        $this->assertSame(SystemHealthService::STATUS_CRITICAL, $result['status']);
        $this->assertStringNotContainsString('secret_table', $result['diagnostic']);
        $this->assertStringNotContainsString('D:\\All Programs', $result['diagnostic']);
        $this->assertStringNotContainsString('pgsql', $result['diagnostic']);
        $this->assertStringNotContainsString('SQLSTATE', $result['diagnostic']);
    }

    public function test_scheduler_thresholds_are_consistent_across_overview_and_jobs_list(): void
    {
        $admin = $this->createAdmin();
        $schedule = app(Schedule::class);
        $events = collect($schedule->events());

        $heartbeatEvent = $events->first(fn ($event) => str_contains((string) $event->command, 'app:scheduler-heartbeat'));
        $remindersEvent = $events->first(fn ($event) => str_contains((string) $event->command, 'app:send-todo-reminders'));
        $recurringEvent = $events->first(fn ($event) => str_contains((string) $event->command, 'app:generate-recurring-tasks'));
        $deadlinesEvent = $events->first(fn ($event) => str_contains((string) $event->command, 'app:check-task-deadlines'));

        foreach ([$heartbeatEvent, $remindersEvent, $recurringEvent, $deadlinesEvent] as $event) {
            Event::dispatch(new ScheduledTaskStarting($event));
            Event::dispatch(new ScheduledTaskFinished($event, 0.042));
        }

        // At 6 minutes ago (>4 warning, <=8 critical): BOTH overview & Automatic Background Loop must say warning
        SchedulerHeartbeat::query()
            ->where('command_name', 'app:scheduler-heartbeat')
            ->update([
                'last_started_at' => now()->subMinutes(6),
                'last_finished_at' => now()->subMinutes(6),
            ]);

        $resWarning = $this->actingAs($admin)
            ->getJson('/api/admin/system-health?refresh=1')
            ->assertOk();

        $resWarning->assertJsonPath('overview.scheduler_status', SystemHealthService::STATUS_WARNING);
        $loopCmdWarn = collect($resWarning->json('scheduled_commands'))
            ->firstWhere('display_name', 'Automatic Background Loop');
        $this->assertSame(SystemHealthService::STATUS_WARNING, $loopCmdWarn['health_status']);

        // At 9 minutes ago (>8 critical): BOTH overview & Automatic Background Loop must say critical
        SchedulerHeartbeat::query()
            ->where('command_name', 'app:scheduler-heartbeat')
            ->update([
                'last_started_at' => now()->subMinutes(9),
                'last_finished_at' => now()->subMinutes(9),
            ]);

        $resCritical = $this->actingAs($admin)
            ->getJson('/api/admin/system-health?refresh=1')
            ->assertOk();

        $resCritical->assertJsonPath('overview.scheduler_status', SystemHealthService::STATUS_CRITICAL);
        $loopCmdCrit = collect($resCritical->json('scheduled_commands'))
            ->firstWhere('display_name', 'Automatic Background Loop');
        $this->assertSame(SystemHealthService::STATUS_CRITICAL, $loopCmdCrit['health_status']);

        // Daily task without a run still safely shows unknown (no false alarm)
        $purgeCmd = collect($resCritical->json('scheduled_commands'))
            ->firstWhere('display_name', 'Expired Trash Cleanup');
        $this->assertSame(SystemHealthService::STATUS_UNKNOWN, $purgeCmd['health_status']);

        // Scheduled command failure sets critical without leaking paths/emails
        Event::dispatch(new ScheduledTaskFailed(
            $remindersEvent,
            new RuntimeException("SMTP failure for user@example.com in /var/www/app/Mail.php\nStack trace:\n#0 /var/www/app/Mail.php(12)"),
            0.12
        ));

        $resFailed = $this->actingAs($admin)
            ->getJson('/api/admin/system-health?refresh=1')
            ->assertOk();
        $this->assertStringNotContainsString('/var/www/app', $resFailed->getContent());
        $this->assertStringNotContainsString('user@example.com', $resFailed->getContent());
        $this->assertStringNotContainsString('Stack trace', $resFailed->getContent());
    }

    public function test_application_modules_health_distinguishes_evidence_validation_and_unmonitored(): void
    {
        $admin = $this->createAdmin();
        $user = User::factory()->create();

        // Mark focus_mode uninstrumented to verify not_monitored status
        config(['system_health.modules.focus_mode.instrumented' => false]);

        // Send a normal 422 validation error on Task Management -> must NOT become a system failure
        $this->actingAs($user)
            ->postJson('/api/todos', ['title' => ''])
            ->assertStatus(422);

        // Send a genuine successful request on Task Management -> proves real healthy evidence
        $this->actingAs($user)
            ->postJson('/api/todos', ['title' => 'Valid Health Check Task'])
            ->assertCreated();

        // Recurring tasks has 0 recorded events -> must show unknown (not healthy!)
        $res = $this->actingAs($admin)
            ->getJson('/api/admin/system-health?refresh=1')
            ->assertOk();

        $modules = collect($res->json('modules'))->keyBy('key');

        $this->assertSame(SystemModuleMonitorService::STATUS_HEALTHY, $modules['task_management']['status']);
        $this->assertSame(0, $modules['task_management']['error_count']);
        $this->assertGreaterThanOrEqual(1, $modules['task_management']['success_count']);

        $this->assertSame(SystemModuleMonitorService::STATUS_UNKNOWN, $modules['recurring_tasks']['status']);
        $this->assertSame(SystemModuleMonitorService::STATUS_NOT_MONITORED, $modules['focus_mode']['status']);
    }

    public function test_error_insights_and_incident_history_deduplication_and_recovery(): void
    {
        config([
            'queue.default' => 'database',
            'queue.failed.table' => 'failed_jobs',
        ]);

        $admin = $this->createAdmin();
        $superAdmin = $this->createSuperAdmin();

        // Seed failed_jobs row containing sensitive token & trace
        DB::table('failed_jobs')->insert([
            'uuid' => (string) Str::uuid(),
            'connection' => 'database',
            'queue' => 'emails',
            'payload' => json_encode([
                'displayName' => 'App\\Jobs\\SendImportantDigestJob',
                'data' => ['secret_token' => 'TOP_SECRET_JOB_PAYLOAD_TOKEN'],
            ]),
            'exception' => "RuntimeException: Failed connecting for admin@secret.com at /home/deploy/taskflow/Job.php\nStack trace:\n#0 /home/deploy/taskflow/Job.php(88): connect()",
            'failed_at' => now(),
        ]);

        // Record identical exceptions twice (grouped) while ignoring ValidationException
        $service = app(SystemHealthService::class);
        $service->recordException(ValidationException::withMessages(['email' => ['Required']]));
        $service->recordException(new RuntimeException('Failed reading Bearer supersecrettoken123 at C:\\Users\\Akash\\secret.php'), 'email_reminders');
        $service->recordException(new RuntimeException('Failed reading Bearer supersecrettoken123 at C:\\Users\\Akash\\secret.php'), 'email_reminders');

        $this->assertSame(1, ApplicationErrorLog::query()->count());
        $this->assertSame(2, ApplicationErrorLog::query()->first()->occurrence_count);

        // Regular admin view must hide job class, raw summary paths, tokens, and exception classes
        $res1 = $this->actingAs($admin)
            ->getJson('/api/admin/system-health?refresh=1&error_range=24h')
            ->assertOk();

        $res1->assertJsonPath('overview.failed_jobs_count', 1);
        $res1->assertJsonPath('error_insights.summary.total_errors', 2);
        $res1->assertJsonPath('error_insights.recent_errors.0.affected_module', 'Email Reminders');
        $res1->assertJsonPath('error_insights.recent_errors.0.occurrence_count', 2);

        $adminJson = $res1->getContent();
        $this->assertStringNotContainsString('TOP_SECRET_JOB_PAYLOAD_TOKEN', $adminJson);
        $this->assertStringNotContainsString('SendImportantDigestJob', $adminJson);
        $this->assertStringNotContainsString('RuntimeException', $adminJson);
        $this->assertStringNotContainsString('supersecrettoken123', $adminJson);
        $this->assertStringNotContainsString('admin@secret.com', $adminJson);

        // Repeated refreshes while degraded must NOT create duplicate queue incidents
        $this->actingAs($admin)->getJson('/api/admin/system-health?refresh=1')->assertOk();
        $queueIncidents = SystemIncident::query()->where('component_key', 'queue')->get();
        $this->assertCount(1, $queueIncidents);
        $this->assertSame(SystemIncident::STATUS_ONGOING, $queueIncidents->first()->status);

        // Clear failed_jobs -> Queue recovers -> same incident transitions cleanly to resolved
        DB::table('failed_jobs')->delete();
        $resRecovered = $this->actingAs($superAdmin)
            ->getJson('/api/admin/system-health?refresh=1')
            ->assertOk();

        $queueIncidentsAfter = SystemIncident::query()->where('component_key', 'queue')->get();
        $this->assertCount(1, $queueIncidentsAfter);
        $this->assertSame(SystemIncident::STATUS_RESOLVED, $queueIncidentsAfter->first()->status);
        $this->assertNotNull($queueIncidentsAfter->first()->resolved_at);
        $resRecovered->assertJsonPath('services.queue.status', SystemHealthService::STATUS_HEALTHY);
    }

    public function test_scheduler_metric_label_formats_whole_minutes_without_raw_floats(): void
    {
        $admin = $this->createAdmin('floatcheck-admin@taskflow.test');

        SchedulerHeartbeat::create([
            'command_name' => 'app:scheduler-heartbeat',
            'display_name' => 'Scheduler Heartbeat',
            'last_ran_at' => now()->subSeconds(20),
            'last_finished_at' => now()->subSeconds(20),
            'last_status' => SchedulerHeartbeat::STATUS_SUCCESS,
        ]);

        $res = $this->actingAs($admin)
            ->getJson('/api/admin/system-health?refresh=1')
            ->assertOk();

        $this->assertSame('Active (< 1 min ago)', $res->json('services.scheduler.metric_label'));
    }
}
