<?php

namespace App\Services;

use App\Models\ApplicationErrorLog;
use App\Models\SchedulerHeartbeat;
use App\Models\SystemIncident;
use Carbon\Carbon;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Console\Scheduling\Event as ScheduledEvent;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use PDOException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

class SystemHealthService
{
    public const STATUS_HEALTHY = 'healthy';
    public const STATUS_WARNING = 'warning';
    public const STATUS_CRITICAL = 'critical';
    public const STATUS_UNKNOWN = 'unknown';
    public const STATUS_NOT_MONITORED = 'not_monitored';
    public const STATUS_NOT_APPLICABLE = 'not_applicable';

    private const CACHE_KEY = 'tf:health:snapshot_v2';
    private const QUEUE_ACTIVITY_CACHE_KEY = 'tf:health:queue_last_activity';

    public function __construct(
        private readonly SystemModuleMonitorService $moduleMonitor
    ) {}

    /**
     * Build/retrieve the role-safe System Health response for Admin and Super Admin.
     * Sensitive technical internals are NEVER placed into the admin response.
     */
    public function getAdminSnapshot(
        bool $forceRefresh = false,
        string $errorRange = '24h',
        string $incidentRange = '30d',
        int $incidentPage = 1
    ): array {
        $core = $this->getCoreSnapshot($forceRefresh);
        $timezone = config('app.timezone', 'Asia/Kolkata');
        $now = Carbon::now($timezone);
        $dbHealthy = ($core['services']['database']['status'] ?? self::STATUS_CRITICAL) !== self::STATUS_CRITICAL;

        $errorInsights = $this->buildErrorInsights($now, $errorRange, $dbHealthy);
        $incidents = $this->buildIncidentHistory($now, $incidentRange, $incidentPage, $dbHealthy);

        return [
            'checked_at' => $core['checked_at'],
            'timezone' => $timezone,
            'cache_ttl_seconds' => (int) config('system_health.cache_ttl_seconds', 30),
            'overall_status' => $core['overall_status'],
            'overview' => [
                'application_status' => $core['overview']['application_status'],
                'database_status' => $core['overview']['database_status'],
                'storage_status' => $core['overview']['storage_status'],
                'scheduler_status' => $core['overview']['scheduler_status'],
                'queue_status' => $core['overview']['queue_status'],
                'queue_status_label' => $core['overview']['queue_status_label'],
                'failed_jobs_count' => $core['overview']['failed_jobs_count'],
                'recent_errors_count' => $errorInsights['summary']['total_errors'],
            ],
            'services' => $this->stripTechnicalServiceFields($core['services']),
            'scheduled_commands' => $this->stripTechnicalCommandFields($core['scheduled_commands']),
            'modules' => $core['modules'],
            'error_insights' => $errorInsights,
            'failed_jobs' => $this->stripTechnicalFailedJobFields($core['recent_failed_jobs']),
            'incidents' => $incidents,
        ];
    }

    /**
     * Super Admin only: safe technical diagnostics summary (zero secrets/credentials/payloads).
     */
    public function getTechnicalDiagnostics(bool $forceRefresh = false): array
    {
        $core = $this->getCoreSnapshot($forceRefresh);
        $tech = $core['technical'];

        return [
            'checked_at' => $core['checked_at'],
            'timezone' => $core['timezone'],
            'runtime' => [
                'laravel_version' => $tech['laravel_version'],
                'php_version' => $tech['php_version'],
                'timezone' => $core['timezone'],
                'uptime' => 'Not tracked by PHP request runtime',
            ],
            'infrastructure' => [
                'database_driver' => $tech['database_driver'],
                'database_latency_ms' => $tech['database_latency_ms'],
                'storage_disk' => $tech['storage_disk'],
                'storage_driver' => $tech['storage_driver'],
                'storage_latency_ms' => $tech['storage_latency_ms'],
                'storage_capacity' => $tech['storage_capacity'],
                'queue_driver' => $tech['queue_driver'],
                'queue_pending_jobs' => $tech['queue_pending_jobs'],
                'worker_last_activity_at' => $tech['worker_last_activity_at'],
            ],
            'scheduled_commands_technical' => collect($core['scheduled_commands'])
                ->map(fn (array $cmd) => [
                    'display_name' => $cmd['display_name'],
                    'command' => $cmd['command'],
                    'cadence' => $cmd['cadence'],
                    'health_status' => $cmd['health_status'],
                    'last_duration_ms' => $cmd['last_duration_ms'],
                    'run_count' => $cmd['run_count'],
                    'failure_count' => $cmd['failure_count'],
                ])
                ->values()
                ->all(),
            'recent_failed_jobs_technical' => collect($core['recent_failed_jobs'])
                ->map(fn (array $job) => [
                    'id' => $job['id'],
                    'job_class' => $job['job_name'],
                    'queue' => $job['queue'],
                    'error_summary' => $job['error_summary'],
                    'failed_at' => $job['failed_at'],
                ])
                ->values()
                ->all(),
            'recent_error_classes' => $this->getRecentErrorClassesForSuperAdmin(),
        ];
    }

    /**
     * Backward-compatible snapshot accessor returning sanitized admin-safe view.
     */
    public function getSnapshot(bool $forceRefresh = false): array
    {
        return $this->getAdminSnapshot($forceRefresh);
    }

    public function getCoreSnapshot(bool $forceRefresh = false): array
    {
        $ttl = max(5, (int) config('system_health.cache_ttl_seconds', 30));

        if (!$forceRefresh) {
            try {
                $cached = Cache::get(self::CACHE_KEY);
                if (is_array($cached) && isset($cached['checked_at'], $cached['technical'])) {
                    return $cached;
                }
            } catch (Throwable) {
                // Fall back to direct live evaluation if cache backend is unavailable.
            }
        }

        $snapshot = $this->buildCoreSnapshot();

        try {
            Cache::put(self::CACHE_KEY, $snapshot, now()->addSeconds($ttl));
        } catch (Throwable) {
            // Do not fail health reporting if cache write fails.
        }

        return $snapshot;
    }

    public function buildCoreSnapshot(): array
    {
        $timezone = config('app.timezone', 'Asia/Kolkata');
        $checkedAt = Carbon::now($timezone);

        $database = $this->checkDatabase($checkedAt);
        $dbHealthy = $database['status'] !== self::STATUS_CRITICAL;
        $storage = $this->checkStorage($checkedAt);
        $scheduler = $this->checkScheduler($checkedAt, $dbHealthy);
        $queue = $this->checkQueue($checkedAt, $dbHealthy);
        $modules = $this->moduleMonitor->evaluateModules($checkedAt, $dbHealthy);
        $errors24h = $this->getRecentErrorSummaryCounts($checkedAt, $dbHealthy);
        $application = $this->evaluateApplication($checkedAt, $database, $storage, $scheduler, $queue, $modules, $errors24h);

        if ($dbHealthy) {
            $incidentTargets = [
                [
                    'key' => 'database',
                    'type' => 'infrastructure',
                    'name' => 'Database Availability',
                    'status' => $database['status'],
                    'user_impact' => $database['user_impact'],
                ],
                [
                    'key' => 'storage',
                    'type' => 'infrastructure',
                    'name' => 'File Storage Availability',
                    'status' => $storage['status'],
                    'user_impact' => $storage['user_impact'],
                ],
                [
                    'key' => 'scheduler',
                    'type' => 'infrastructure',
                    'name' => 'Task Scheduler',
                    'status' => $scheduler['status'],
                    'user_impact' => $scheduler['service']['user_impact'],
                ],
                [
                    'key' => 'queue',
                    'type' => 'infrastructure',
                    'name' => 'Background Queue',
                    'status' => $queue['status'] === self::STATUS_NOT_APPLICABLE
                        ? self::STATUS_HEALTHY
                        : $queue['status'],
                    'user_impact' => $queue['service']['user_impact'],
                ],
            ];

            foreach ($modules as $mod) {
                if (in_array($mod['status'], [self::STATUS_HEALTHY, self::STATUS_WARNING, self::STATUS_CRITICAL], true)) {
                    $incidentTargets[] = [
                        'key' => 'module_' . $mod['key'],
                        'type' => 'module',
                        'name' => $mod['name'],
                        'status' => $mod['status'],
                        'user_impact' => $mod['user_impact'],
                    ];
                }
            }

            $this->moduleMonitor->syncIncidents($incidentTargets, $checkedAt);
        }

        return [
            'checked_at' => $checkedAt->toIso8601String(),
            'timezone' => $timezone,
            'overall_status' => $application['status'],
            'overview' => [
                'application_status' => $application['status'],
                'database_status' => $database['status'],
                'storage_status' => $storage['status'],
                'scheduler_status' => $scheduler['status'],
                'queue_status' => $queue['status'],
                'queue_status_label' => $queue['status'] === self::STATUS_NOT_APPLICABLE
                    ? 'Not Applicable — Synchronous Processing'
                    : ucwords(str_replace('_', ' ', $queue['status'])),
                'failed_jobs_count' => $queue['failed_jobs_count'],
            ],
            'services' => [
                'application' => $application,
                'database' => $database,
                'storage' => $storage,
                'scheduler' => $scheduler['service'],
                'queue' => $queue['service'],
            ],
            'scheduled_commands' => $scheduler['commands'],
            'modules' => $modules,
            'recent_failed_jobs' => $queue['recent_failed_jobs'],
            'technical' => [
                'laravel_version' => app()->version(),
                'php_version' => PHP_VERSION,
                'database_driver' => $database['driver'],
                'database_latency_ms' => $database['response_time_ms'],
                'storage_disk' => $storage['disk'],
                'storage_driver' => $storage['driver'],
                'storage_latency_ms' => $storage['response_time_ms'],
                'storage_capacity' => $storage['disk_space_supported'] ? [
                    'free_gb' => $storage['free_gb'],
                    'total_gb' => $storage['total_gb'],
                    'used_percent' => $storage['used_percent'],
                ] : null,
                'queue_driver' => $queue['service']['driver'],
                'queue_pending_jobs' => $queue['service']['pending_jobs'],
                'worker_last_activity_at' => $queue['service']['worker_last_activity_at'] ?? null,
            ],
        ];
    }

    public function checkDatabase(?Carbon $now = null): array
    {
        $timezone = config('app.timezone', 'Asia/Kolkata');
        $checkedAt = $now ?? Carbon::now($timezone);
        $driver = (string) config('database.default', 'pgsql');
        $driverLabel = match ($driver) {
            'pgsql' => 'PostgreSQL',
            'sqlite' => 'SQLite',
            'mysql' => 'MySQL',
            default => strtoupper($driver),
        };
        $warningMs = max(50, (int) config('system_health.database.warning_latency_ms', 500));

        $started = microtime(true);
        try {
            DB::select('SELECT 1');
            $latencyMs = (int) round((microtime(true) - $started) * 1000);

            $status = $latencyMs > $warningMs ? self::STATUS_WARNING : self::STATUS_HEALTHY;
            $diagnostic = $latencyMs > $warningMs
                ? "The database is reachable, but response speed is slower than normal ({$latencyMs} ms)."
                : "Database is connected and responding normally ({$latencyMs} ms).";

            return [
                'key' => 'database',
                'name' => 'Database Availability',
                'driver' => $driverLabel,
                'status' => $status,
                'last_checked_at' => $checkedAt->toIso8601String(),
                'response_time_ms' => $latencyMs,
                'metric_label' => "{$latencyMs} ms response time",
                'diagnostic' => $diagnostic,
                'user_impact' => 'Tasks, focus sessions, and user login require database availability.',
                'suggested_action' => $status === self::STATUS_WARNING
                    ? 'Monitor response speed after refreshing. Contact technical support if slowness persists.'
                    : 'No action required.',
                'guide_anchor' => 'database',
            ];
        } catch (Throwable) {
            $latencyMs = (int) round((microtime(true) - $started) * 1000);

            return [
                'key' => 'database',
                'name' => 'Database Availability',
                'driver' => $driverLabel,
                'status' => self::STATUS_CRITICAL,
                'last_checked_at' => $checkedAt->toIso8601String(),
                'response_time_ms' => $latencyMs,
                'metric_label' => 'Connection unavailable',
                'diagnostic' => 'TaskFlow could not reach the application database during the health probe.',
                'user_impact' => 'Users will be unable to sign in, load tasks, or save changes until database access is restored.',
                'suggested_action' => 'Immediately notify the technical team and provide the current time.',
                'guide_anchor' => 'database',
            ];
        }
    }

    public function checkStorage(?Carbon $now = null): array
    {
        $timezone = config('app.timezone', 'Asia/Kolkata');
        $checkedAt = $now ?? Carbon::now($timezone);

        $diskName = (string) config('filesystems.default', 'local');
        $driver = (string) config("filesystems.disks.{$diskName}.driver", 'local');
        $probePath = 'health-checks/.probe_' . Str::uuid() . '.txt';
        $probeContent = 'taskflow-health-' . $checkedAt->timestamp;

        $started = microtime(true);
        try {
            $disk = Storage::disk($diskName);
            $written = $disk->put($probePath, $probeContent);
            $readBack = $written ? $disk->get($probePath) : null;
            if ($disk->exists($probePath)) {
                $disk->delete($probePath);
            }

            if (!$written || $readBack !== $probeContent) {
                throw new \RuntimeException('Storage read/write verification mismatch.');
            }
        } catch (Throwable) {
            $latencyMs = (int) round((microtime(true) - $started) * 1000);

            return [
                'key' => 'storage',
                'name' => 'File Storage Availability',
                'disk' => $diskName,
                'driver' => $driver,
                'status' => self::STATUS_CRITICAL,
                'last_checked_at' => $checkedAt->toIso8601String(),
                'response_time_ms' => $latencyMs,
                'disk_space_supported' => false,
                'free_gb' => null,
                'total_gb' => null,
                'used_percent' => null,
                'metric_label' => 'Storage probe failed',
                'diagnostic' => 'File storage read/write verification failed during the health check.',
                'user_impact' => 'Users will not be able to upload or download task attachments or profile images.',
                'suggested_action' => 'Report the storage outage immediately to the technical team.',
                'guide_anchor' => 'storage',
            ];
        }

        $latencyMs = (int) round((microtime(true) - $started) * 1000);
        $diskSpaceSupported = false;
        $freeBytes = null;
        $totalBytes = null;
        $usedPercent = null;
        $status = self::STATUS_HEALTHY;
        $warningPct = (float) config('system_health.storage.warning_used_percent', 85);
        $criticalPct = (float) config('system_health.storage.critical_used_percent', 95);

        if ($driver === 'local') {
            $root = (string) config("filesystems.disks.{$diskName}.root", storage_path('app'));
            if ($root !== '' && is_dir($root) && function_exists('disk_free_space') && function_exists('disk_total_space')) {
                $free = @disk_free_space($root);
                $total = @disk_total_space($root);
                if (is_numeric($free) && is_numeric($total) && $total > 0) {
                    $diskSpaceSupported = true;
                    $freeBytes = (int) $free;
                    $totalBytes = (int) $total;
                    $usedPercent = round((($total - $free) / $total) * 100, 1);

                    if ($usedPercent >= $criticalPct) {
                        $status = self::STATUS_CRITICAL;
                    } elseif ($usedPercent >= $warningPct) {
                        $status = self::STATUS_WARNING;
                    }
                }
            }
        }

        $metricLabel = $diskSpaceSupported
            ? sprintf('%.1f%% capacity used (%.1f GB available)', $usedPercent, $freeBytes / 1073741824)
            : "Read & write verified ({$latencyMs} ms)";

        $diagnostic = $diskSpaceSupported
            ? ($status === self::STATUS_CRITICAL
                ? "Storage disk space is critically full ({$usedPercent}% used)."
                : ($status === self::STATUS_WARNING
                    ? "Storage usage is getting high ({$usedPercent}% used)."
                    : "File storage passed read/write verification with adequate free capacity."))
            : 'File storage passed read/write verification; capacity reporting is unavailable for remote storage.';

        return [
            'key' => 'storage',
            'name' => 'File Storage Availability',
            'disk' => $diskName,
            'driver' => $driver,
            'status' => $status,
            'last_checked_at' => $checkedAt->toIso8601String(),
            'response_time_ms' => $latencyMs,
            'disk_space_supported' => $diskSpaceSupported,
            'free_gb' => $freeBytes !== null ? round($freeBytes / 1073741824, 2) : null,
            'total_gb' => $totalBytes !== null ? round($totalBytes / 1073741824, 2) : null,
            'used_percent' => $usedPercent,
            'metric_label' => $metricLabel,
            'diagnostic' => $diagnostic,
            'user_impact' => 'Task attachments and profile photo uploads depend on available file storage.',
            'suggested_action' => $status === self::STATUS_HEALTHY
                ? 'No action required.'
                : 'Notify the technical team to free space or inspect storage permissions.',
            'guide_anchor' => 'storage',
        ];
    }

    public function checkScheduler(Carbon $now, bool $databaseHealthy): array
    {
        if (!$databaseHealthy) {
            return [
                'status' => self::STATUS_UNKNOWN,
                'service' => [
                    'key' => 'scheduler',
                    'name' => 'Task Scheduler',
                    'status' => self::STATUS_UNKNOWN,
                    'last_checked_at' => $now->toIso8601String(),
                    'last_heartbeat_at' => null,
                    'metric_label' => 'Unable to verify',
                    'diagnostic' => 'Scheduler history cannot be checked while the database is unreachable.',
                    'user_impact' => 'Automatic reminders and recurring tasks cannot be verified.',
                    'suggested_action' => 'Resolve Database Availability first, then refresh.',
                    'guide_anchor' => 'scheduler',
                ],
                'commands' => [],
            ];
        }

        $commandsConfig = config('system_health.scheduler.commands', []);
        $heartbeatKey = (string) config('system_health.scheduler.heartbeat_command', 'app:scheduler-heartbeat');
        $heartbeatCfg = $commandsConfig[$heartbeatKey] ?? [
            'warning_minutes' => 4,
            'critical_minutes' => 8,
        ];

        $records = SchedulerHeartbeat::query()
            ->get()
            ->keyBy('command_name');

        $heartbeat = $records->get($heartbeatKey);
        $lastHeartbeatAt = $heartbeat?->last_finished_at ?? $heartbeat?->last_started_at;

        // Shared interval evaluation used identically by both Overview and Background Jobs list
        if (!$heartbeat || !$lastHeartbeatAt) {
            $schedulerStatus = self::STATUS_UNKNOWN;
            $schedulerMetric = 'Not started yet';
            $schedulerDiagnostic = 'Background automation is configured, but no heartbeat has been recorded yet.';
        } elseif ($heartbeat->last_status === SchedulerHeartbeat::STATUS_FAILED) {
            $schedulerStatus = self::STATUS_CRITICAL;
            $schedulerMetric = 'Heartbeat failed';
            $schedulerDiagnostic = 'The latest automatic scheduler cycle failed.';
        } else {
            $minutesAgo = max(0, (int) floor($lastHeartbeatAt->diffInMinutes($now)));
            $warnThreshold = (int) ($heartbeatCfg['warning_minutes'] ?? 4);
            $critThreshold = (int) ($heartbeatCfg['critical_minutes'] ?? 8);

            if ($minutesAgo > $critThreshold) {
                $schedulerStatus = self::STATUS_CRITICAL;
                $schedulerMetric = "Stopped ({$minutesAgo} min since last run)";
                $schedulerDiagnostic = "No background scheduler heartbeat has occurred in the last {$minutesAgo} minutes.";
            } elseif ($minutesAgo > $warnThreshold) {
                $schedulerStatus = self::STATUS_WARNING;
                $schedulerMetric = "Delayed ({$minutesAgo} min ago)";
                $schedulerDiagnostic = "The background scheduler ran {$minutesAgo} minutes ago and is slightly behind schedule.";
            } else {
                $schedulerStatus = self::STATUS_HEALTHY;
                $schedulerMetric = $minutesAgo === 0 ? 'Active (< 1 min ago)' : "Active ({$minutesAgo} min ago)";
                $schedulerDiagnostic = 'Automatic background processes are running normally.';
            }
        }

        $commands = [];
        $hasFailedCommand = false;
        $hasCriticalDelay = false;
        $hasWarningDelay = false;

        foreach ($commandsConfig as $commandName => $meta) {
            $row = $records->get($commandName);
            $lastRun = $row?->last_finished_at ?? $row?->last_started_at;
            $lastSuccess = $row?->last_success_at;
            $lastStatus = $row?->last_status ?: SchedulerHeartbeat::STATUS_NEVER_RAN;

            $warnMinutes = (int) ($meta['warning_minutes'] ?? 5);
            $critMinutes = (int) ($meta['critical_minutes'] ?? ($warnMinutes * 2));

            $healthStatus = self::STATUS_HEALTHY;
            $healthNote = 'Running within its expected schedule.';

            if ($lastStatus === SchedulerHeartbeat::STATUS_FAILED) {
                $healthStatus = self::STATUS_CRITICAL;
                $healthNote = 'The most recent scheduled run encountered an error.';
                $hasFailedCommand = true;
            } elseif (!$row || !$lastRun) {
                if ((int) ($meta['expected_interval_minutes'] ?? 1) >= 1440) {
                    $healthStatus = self::STATUS_UNKNOWN;
                    $healthNote = 'Waiting for its first scheduled daily run.';
                } else {
                    $healthStatus = $lastHeartbeatAt ? self::STATUS_WARNING : self::STATUS_UNKNOWN;
                    $healthNote = $lastHeartbeatAt
                        ? 'Scheduler is active, waiting for this job to record a run.'
                        : 'No execution recorded yet.';
                }
            } else {
                $ageMinutes = max(0, (int) floor($lastRun->diffInMinutes($now)));
                if ($ageMinutes > $critMinutes) {
                    $healthStatus = self::STATUS_CRITICAL;
                    $healthNote = "Overdue (last run {$ageMinutes} minutes ago).";
                    $hasCriticalDelay = true;
                } elseif ($ageMinutes > $warnMinutes) {
                    $healthStatus = self::STATUS_WARNING;
                    $healthNote = "Delayed (last run {$ageMinutes} minutes ago).";
                    $hasWarningDelay = true;
                }
            }

            $commands[] = [
                'command' => $commandName,
                'display_name' => $meta['display_name'],
                'cadence' => $meta['cadence_label'],
                'expected_interval_minutes' => (int) ($meta['expected_interval_minutes'] ?? 1),
                'health_status' => $healthStatus,
                'health_note' => $healthNote,
                'last_status' => $lastStatus,
                'last_run_at' => $lastRun?->toIso8601String(),
                'last_success_at' => $lastSuccess?->toIso8601String(),
                'last_duration_ms' => $row?->last_duration_ms,
                'run_count' => (int) ($row?->run_count ?? 0),
                'failure_count' => (int) ($row?->failure_count ?? 0),
                'user_impact' => $meta['user_impact'] ?? 'Scheduled task automation may be delayed.',
                'suggested_action' => $meta['suggested_action'] ?? 'Report persistent delays to the technical team.',
                'guide_anchor' => 'scheduler',
            ];
        }

        // Keep top-level scheduler state consistent with individual command states
        if (($hasFailedCommand || $hasCriticalDelay) && $schedulerStatus !== self::STATUS_CRITICAL) {
            $schedulerStatus = self::STATUS_CRITICAL;
            $schedulerDiagnostic = $hasFailedCommand
                ? 'A required scheduled background process failed on its last run.'
                : 'One or more scheduled background processes are overdue.';
        } elseif ($hasWarningDelay && $schedulerStatus === self::STATUS_HEALTHY) {
            $schedulerStatus = self::STATUS_WARNING;
            $schedulerDiagnostic = 'Some scheduled operations are slightly delayed.';
        }

        return [
            'status' => $schedulerStatus,
            'service' => [
                'key' => 'scheduler',
                'name' => 'Task Scheduler',
                'status' => $schedulerStatus,
                'last_checked_at' => $now->toIso8601String(),
                'last_heartbeat_at' => $lastHeartbeatAt?->toIso8601String(),
                'metric_label' => $schedulerMetric,
                'diagnostic' => $schedulerDiagnostic,
                'user_impact' => 'Task reminders, recurring task creation, and Trash cleanup depend on the scheduler.',
                'suggested_action' => $schedulerStatus === self::STATUS_HEALTHY
                    ? 'No action required.'
                    : 'Report the scheduler status and current time to the technical team if it persists.',
                'guide_anchor' => 'scheduler',
            ],
            'commands' => $commands,
        ];
    }

    public function checkQueue(Carbon $now, bool $databaseHealthy): array
    {
        $driver = (string) config('queue.default', 'sync');

        if ($driver === 'sync') {
            return [
                'status' => self::STATUS_NOT_APPLICABLE,
                'failed_jobs_count' => 0,
                'recent_failed_jobs' => [],
                'service' => [
                    'key' => 'queue',
                    'name' => 'Background Queue',
                    'driver' => 'sync',
                    'status' => self::STATUS_NOT_APPLICABLE,
                    'last_checked_at' => $now->toIso8601String(),
                    'pending_jobs' => null,
                    'metric_label' => 'Not Applicable — Synchronous Processing',
                    'diagnostic' => 'Background tasks currently run immediately during requests rather than using a separate queue worker.',
                    'user_impact' => 'No background queue worker is required while synchronous processing is active.',
                    'suggested_action' => 'No action needed; this status is normal for synchronous configuration.',
                    'guide_anchor' => 'queue',
                ],
            ];
        }

        if (!$databaseHealthy && $driver === 'database') {
            return [
                'status' => self::STATUS_UNKNOWN,
                'failed_jobs_count' => 0,
                'recent_failed_jobs' => [],
                'service' => [
                    'key' => 'queue',
                    'name' => 'Background Queue',
                    'driver' => $driver,
                    'status' => self::STATUS_UNKNOWN,
                    'last_checked_at' => $now->toIso8601String(),
                    'pending_jobs' => null,
                    'metric_label' => 'Unable to verify',
                    'diagnostic' => 'Queue health cannot be inspected while database connectivity is unavailable.',
                    'user_impact' => 'Queued background work cannot be inspected until database access returns.',
                    'suggested_action' => 'Resolve Database Availability first, then refresh.',
                    'guide_anchor' => 'queue',
                ],
            ];
        }

        $pendingCount = 0;
        $oldestAvailableAt = null;
        $failedCount = 0;
        $recentFailed = [];
        $workerLastActivity = null;

        try {
            $workerIso = Cache::get(self::QUEUE_ACTIVITY_CACHE_KEY);
            if (is_string($workerIso) && $workerIso !== '') {
                $workerLastActivity = $workerIso;
            }
        } catch (Throwable) {
            // Optional metadata
        }

        try {
            if ($driver === 'database') {
                $jobsTable = (string) config('queue.connections.database.table', 'jobs');
                $pendingCount = (int) DB::table($jobsTable)->count();
                $oldestTs = DB::table($jobsTable)->min('available_at');
                if (is_numeric($oldestTs) && (int) $oldestTs > 0) {
                    $oldestAvailableAt = Carbon::createFromTimestamp((int) $oldestTs, $now->getTimezone());
                }
            }

            $failedTable = (string) config('queue.failed.table', 'failed_jobs');
            $failedCount = (int) DB::table($failedTable)->count();

            $recentFailed = DB::table($failedTable)
                ->orderByDesc('failed_at')
                ->orderByDesc('id')
                ->limit(10)
                ->get(['id', 'queue', 'payload', 'exception', 'failed_at'])
                ->map(function ($row) use ($now) {
                    return [
                        'id' => (int) $row->id,
                        'queue' => (string) ($row->queue ?: 'default'),
                        'job_name' => $this->extractSafeJobName($row->payload),
                        'friendly_summary' => 'A queued background job failed to complete cleanly.',
                        'error_summary' => $this->sanitizeMessage((string) $row->exception),
                        'failed_at' => Carbon::parse($row->failed_at, $now->getTimezone())->toIso8601String(),
                    ];
                })
                ->values()
                ->all();
        } catch (Throwable) {
            return [
                'status' => self::STATUS_WARNING,
                'failed_jobs_count' => 0,
                'recent_failed_jobs' => [],
                'service' => [
                    'key' => 'queue',
                    'name' => 'Background Queue',
                    'driver' => $driver,
                    'status' => self::STATUS_WARNING,
                    'last_checked_at' => $now->toIso8601String(),
                    'pending_jobs' => null,
                    'metric_label' => 'Inspection incomplete',
                    'diagnostic' => 'Background queue status could not be completely verified.',
                    'user_impact' => 'Queued operations may not be reporting accurately.',
                    'suggested_action' => 'Refresh the check and inform technical support if warnings persist.',
                    'guide_anchor' => 'queue',
                ],
            ];
        }

        $staleMinutes = $oldestAvailableAt ? max(0, (int) floor($oldestAvailableAt->diffInMinutes($now))) : 0;
        $critFailed = (int) config('system_health.queue.critical_failed_count', 5);
        $warnFailed = (int) config('system_health.queue.warning_failed_count', 1);
        $critStale = (int) config('system_health.queue.critical_stale_minutes', 15);
        $warnStale = (int) config('system_health.queue.warning_stale_minutes', 5);

        $status = self::STATUS_HEALTHY;
        if ($failedCount >= $critFailed || ($pendingCount > 0 && $staleMinutes >= $critStale)) {
            $status = self::STATUS_CRITICAL;
        } elseif ($failedCount >= $warnFailed || ($pendingCount > 0 && $staleMinutes >= $warnStale)) {
            $status = self::STATUS_WARNING;
        }

        if ($pendingCount > 0 && $staleMinutes >= $warnStale) {
            $diagnostic = "{$pendingCount} background job(s) are waiting to be processed (oldest waiting {$staleMinutes} minutes).";
        } elseif ($failedCount > 0) {
            $diagnostic = "{$failedCount} failed background job(s) require technical review.";
        } elseif ($workerLastActivity) {
            $diagnostic = 'Background queue is clear with 0 pending jobs and 0 failed jobs.';
        } else {
            $diagnostic = 'Queue is clear with 0 pending jobs and 0 failed jobs.';
        }

        return [
            'status' => $status,
            'failed_jobs_count' => $failedCount,
            'recent_failed_jobs' => $recentFailed,
            'service' => [
                'key' => 'queue',
                'name' => 'Background Queue',
                'driver' => $driver,
                'status' => $status,
                'last_checked_at' => $now->toIso8601String(),
                'pending_jobs' => $pendingCount,
                'worker_last_activity_at' => $workerLastActivity,
                'metric_label' => "{$pendingCount} waiting · {$failedCount} failed",
                'diagnostic' => $diagnostic,
                'user_impact' => $status === self::STATUS_HEALTHY
                    ? 'Background tasks are not backed up.'
                    : 'Delayed or failed background jobs may delay notifications or processing.',
                'suggested_action' => $status === self::STATUS_HEALTHY
                    ? 'No action required.'
                    : 'Report queue delays or failed jobs to the technical team.',
                'guide_anchor' => 'queue',
            ],
        ];
    }

    public function buildErrorInsights(Carbon $now, string $range, bool $databaseHealthy): array
    {
        $days = match ($range) {
            '7d' => 7,
            '30d' => 30,
            default => 1,
        };
        $since = $range === '24h' ? $now->copy()->subHours(24) : $now->copy()->subDays($days);
        $modulesConfig = config('system_health.modules', []);

        if (!$databaseHealthy) {
            return [
                'range' => $range,
                'summary' => [
                    'total_errors' => 0,
                    'affected_modules_count' => 0,
                    'critical_errors' => 0,
                    'high_errors' => 0,
                    'medium_errors' => 0,
                    'low_errors' => 0,
                    'warning_errors' => 0,
                    'most_affected_module' => null,
                ],
                'recent_errors' => [],
            ];
        }

        $rows = ApplicationErrorLog::query()
            ->where('last_seen_at', '>=', $since)
            ->orderByDesc('last_seen_at')
            ->orderByDesc('id')
            ->get();

        $bucketStart = $range === '24h'
            ? $now->copy()->subHours(24)->toDateString()
            : ($range === '7d'
                ? $now->copy()->subDays(6)->toDateString()
                : $now->copy()->subDays(29)->toDateString());

        $errorIds = $rows->pluck('id')->all();
        $windowCountsByErrorId = collect();
        $errorsWithBuckets = [];

        if (!empty($errorIds)) {
            $errorsWithBuckets = DB::table('application_error_daily_counts')
                ->whereIn('error_log_id', $errorIds)
                ->distinct()
                ->pluck('error_log_id')
                ->map(fn ($id) => (int) $id)
                ->flip()
                ->all();

            $windowCountsByErrorId = DB::table('application_error_daily_counts')
                ->whereIn('error_log_id', $errorIds)
                ->where('bucket_date', '>=', $bucketStart)
                ->selectRaw('error_log_id, SUM(occurrence_count) as window_total')
                ->groupBy('error_log_id')
                ->pluck('window_total', 'error_log_id');
        }

        $resolveWindowCount = function (ApplicationErrorLog $row) use ($windowCountsByErrorId, $errorsWithBuckets, $since): int {
            if (isset($errorsWithBuckets[(int) $row->id])) {
                return max(0, (int) ($windowCountsByErrorId[$row->id] ?? 0));
            }
            // Fallback for rows inserted without bucket tracking: never attribute old multi-day lifetime counts to a short window.
            if ($row->first_seen_at && $row->first_seen_at->lt($since)) {
                return 1;
            }
            return max(1, (int) $row->occurrence_count);
        };

        $totalErrors = 0;
        $criticalCount = 0;
        $highCount = 0;
        $mediumCount = 0;
        $lowCount = 0;
        $moduleTotals = [];

        foreach ($rows as $row) {
            $occ = $resolveWindowCount($row);
            $totalErrors += $occ;

            match ($row->severity) {
                ApplicationErrorLog::SEVERITY_CRITICAL => $criticalCount += $occ,
                ApplicationErrorLog::SEVERITY_HIGH => $highCount += $occ,
                ApplicationErrorLog::SEVERITY_MEDIUM => $mediumCount += $occ,
                default => $lowCount += $occ,
            };

            if ($row->module_key && $occ > 0) {
                $moduleTotals[$row->module_key] = ($moduleTotals[$row->module_key] ?? 0) + $occ;
            }
        }

        arsort($moduleTotals);
        $topModuleKey = array_key_first($moduleTotals);
        $mostAffectedModule = $topModuleKey
            ? ($modulesConfig[$topModuleKey]['display_name'] ?? ucwords(str_replace('_', ' ', $topModuleKey)))
            : null;

        $recentErrors = $rows->take(15)->map(function (ApplicationErrorLog $item) use ($modulesConfig, $resolveWindowCount) {
            $moduleName = $item->module_key
                ? ($modulesConfig[$item->module_key]['display_name'] ?? ucwords(str_replace('_', ' ', $item->module_key)))
                : 'General Application';

            return [
                'id' => $item->id,
                'friendly_title' => $item->friendly_title ?: ($item->category . ' Issue'),
                'affected_module' => $moduleName,
                'module_key' => $item->module_key,
                'category' => $item->category,
                'severity' => $item->severity ?: ApplicationErrorLog::SEVERITY_MEDIUM,
                'occurrence_count' => $resolveWindowCount($item),
                'first_seen_at' => $item->first_seen_at?->toIso8601String(),
                'last_seen_at' => $item->last_seen_at?->toIso8601String(),
                'sanitized_summary' => $item->user_impact ?: $this->sanitizeFriendlyCopy($item->sanitized_summary),
                'user_impact' => $item->user_impact ?: 'Users interacting with this area may see a temporary error.',
                'suggested_action' => $item->suggested_action ?: 'Monitor whether errors repeat; escalate to the technical team if ongoing.',
            ];
        })->values()->all();

        return [
            'range' => $range,
            'summary' => [
                'total_errors' => $totalErrors,
                'affected_modules_count' => count($moduleTotals),
                'critical_errors' => $criticalCount,
                'high_errors' => $highCount,
                'medium_errors' => $mediumCount,
                'low_errors' => $lowCount,
                'warning_errors' => $highCount + $mediumCount + $lowCount,
                'most_affected_module' => $mostAffectedModule,
            ],
            'recent_errors' => $recentErrors,
        ];
    }

    public function buildIncidentHistory(
        Carbon $now,
        string $range,
        int $page,
        bool $databaseHealthy
    ): array {
        if (!$databaseHealthy) {
            return [
                'data' => [],
                'meta' => [
                    'current_page' => 1,
                    'last_page' => 1,
                    'per_page' => 10,
                    'total' => 0,
                ],
            ];
        }

        $query = SystemIncident::query();

        if ($range === '24h') {
            $query->where('started_at', '>=', $now->copy()->subHours(24));
        } elseif ($range === '7d') {
            $query->where('started_at', '>=', $now->copy()->subDays(7));
        } elseif ($range === '30d') {
            $query->where('started_at', '>=', $now->copy()->subDays(30));
        }

        $paginator = $query
            ->orderByDesc('started_at')
            ->orderByDesc('id')
            ->paginate(10, ['*'], 'incident_page', max(1, $page));

        $items = collect($paginator->items())->map(fn (SystemIncident $inc) => [
            'id' => $inc->id,
            'title' => $inc->title,
            'component_name' => $inc->component_name,
            'component_type' => $inc->component_type,
            'severity' => $inc->severity,
            'status' => $inc->status,
            'started_at' => $inc->started_at?->toIso8601String(),
            'resolved_at' => $inc->resolved_at?->toIso8601String(),
            'user_impact' => $inc->user_impact,
            'resolution_summary' => $inc->resolution_summary,
        ])->values()->all();

        return [
            'data' => $items,
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'last_page' => $paginator->lastPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
            ],
        ];
    }

    public function recordException(Throwable $exception, ?string $explicitModule = null): void
    {
        if (
            $exception instanceof ValidationException ||
            $exception instanceof AuthenticationException ||
            $exception instanceof AuthorizationException ||
            $exception instanceof ModelNotFoundException
        ) {
            return;
        }

        if ($exception instanceof HttpExceptionInterface && $exception->getStatusCode() < 500) {
            return;
        }

        try {
            $request = app()->bound('request') ? request() : null;
            $shortClass = class_basename($exception);
            $translated = $this->moduleMonitor->translateException($exception, $explicitModule, $request);
            $rawSummary = $this->sanitizeMessage($exception->getMessage());
            if ($rawSummary === '') {
                $rawSummary = $translated['friendly_summary'];
            }

            $fingerprint = hash('sha256', implode('|', [
                $translated['module_key'] ?? 'general',
                $translated['category'],
                $shortClass,
                $rawSummary,
            ]));

            $now = now();
            $incrementExisting = function () use ($fingerprint, $now, $translated): bool {
                return DB::transaction(function () use ($fingerprint, $now, $translated): bool {
                    $existing = ApplicationErrorLog::query()
                        ->where('fingerprint', $fingerprint)
                        ->lockForUpdate()
                        ->first();

                    if (!$existing) {
                        return false;
                    }

                    $newOccurrences = ((int) $existing->occurrence_count) + 1;
                    $existing->occurrence_count = $newOccurrences;
                    $existing->last_seen_at = $now;
                    $existing->severity = $this->escalateSeverityByOccurrences(
                        $existing->severity ?: $translated['severity'],
                        $newOccurrences
                    );
                    if (!$existing->module_key && $translated['module_key']) {
                        $existing->module_key = $translated['module_key'];
                    }
                    if (!$existing->friendly_title) {
                        $existing->friendly_title = $translated['friendly_title'];
                        $existing->user_impact = $translated['user_impact'];
                        $existing->suggested_action = $translated['suggested_action'];
                    }
                    $existing->save();
                    $this->incrementDailyErrorBucket((int) $existing->id, $now);

                    return true;
                });
            };

            if (!$incrementExisting()) {
                try {
                    $created = ApplicationErrorLog::create([
                        'fingerprint' => $fingerprint,
                        'module_key' => $translated['module_key'],
                        'category' => $translated['category'],
                        'exception_class' => mb_substr($shortClass, 0, 120),
                        'friendly_title' => $translated['friendly_title'],
                        'sanitized_summary' => $rawSummary,
                        'user_impact' => $translated['user_impact'],
                        'suggested_action' => $translated['suggested_action'],
                        'severity' => $translated['severity'],
                        'occurrence_count' => 1,
                        'first_seen_at' => $now,
                        'last_seen_at' => $now,
                    ]);
                    $this->incrementDailyErrorBucket((int) $created->id, $now);
                } catch (\Illuminate\Database\UniqueConstraintViolationException) {
                    $incrementExisting();
                }
            }

            if ($translated['module_key'] && !$request) {
                $this->moduleMonitor->recordFailure($translated['module_key'], $translated['friendly_summary']);
            }
        } catch (Throwable) {
            // Never allow error persistence to crash or recurse.
        }
    }

    public function recordScheduledTaskStarting(ScheduledEvent $task): void
    {
        $commandName = $this->resolveScheduledCommandName($task);
        if (!$commandName) {
            return;
        }

        $meta = config("system_health.scheduler.commands.{$commandName}", []);

        try {
            $record = SchedulerHeartbeat::query()->firstOrNew(['command_name' => $commandName]);
            $record->display_name = $meta['display_name'] ?? $commandName;
            $record->expected_interval_minutes = (int) ($meta['expected_interval_minutes'] ?? 1);
            $record->last_started_at = now();
            $record->last_status = SchedulerHeartbeat::STATUS_RUNNING;
            $record->save();
        } catch (Throwable) {
            // Non-critical telemetry
        }
    }

    public function recordScheduledTaskFinished(ScheduledEvent $task, float $runtimeSeconds): void
    {
        $commandName = $this->resolveScheduledCommandName($task);
        if (!$commandName) {
            return;
        }

        $meta = config("system_health.scheduler.commands.{$commandName}", []);
        $now = now();

        try {
            $record = SchedulerHeartbeat::query()->firstOrNew(['command_name' => $commandName]);
            $record->display_name = $meta['display_name'] ?? $commandName;
            $record->expected_interval_minutes = (int) ($meta['expected_interval_minutes'] ?? 1);
            if (!$record->last_started_at) {
                $record->last_started_at = $now;
            }
            $record->last_finished_at = $now;
            $record->last_success_at = $now;
            $record->last_duration_ms = max(0, (int) round($runtimeSeconds * 1000));
            $record->last_status = SchedulerHeartbeat::STATUS_SUCCESS;
            $record->sanitized_error = null;
            $record->run_count = ((int) $record->run_count) + 1;
            $record->save();
        } catch (Throwable) {
            // Non-critical telemetry
        }
    }

    public function recordScheduledTaskFailed(
        ScheduledEvent $task,
        Throwable $exception,
        ?float $runtimeSeconds = null
    ): void {
        $commandName = $this->resolveScheduledCommandName($task);
        if (!$commandName) {
            return;
        }

        $meta = config("system_health.scheduler.commands.{$commandName}", []);
        $now = now();

        try {
            $record = SchedulerHeartbeat::query()->firstOrNew(['command_name' => $commandName]);
            $record->display_name = $meta['display_name'] ?? $commandName;
            $record->expected_interval_minutes = (int) ($meta['expected_interval_minutes'] ?? 1);
            if (!$record->last_started_at) {
                $record->last_started_at = $now;
            }
            $record->last_finished_at = $now;
            $record->last_failure_at = $now;
            if ($runtimeSeconds !== null) {
                $record->last_duration_ms = max(0, (int) round($runtimeSeconds * 1000));
            }
            $record->last_status = SchedulerHeartbeat::STATUS_FAILED;
            $record->sanitized_error = $this->sanitizeMessage($exception->getMessage());
            $record->run_count = ((int) $record->run_count) + 1;
            $record->failure_count = ((int) $record->failure_count) + 1;
            $record->save();
        } catch (Throwable) {
            // Non-critical telemetry
        }
    }

    public function recordQueueWorkerActivity(): void
    {
        try {
            Cache::put(
                self::QUEUE_ACTIVITY_CACHE_KEY,
                now()->toIso8601String(),
                now()->addHours(24)
            );
        } catch (Throwable) {
            // Non-critical telemetry
        }
    }

    public function sanitizeMessage(string $raw): string
    {
        $trimmed = trim($raw);
        if ($trimmed === '') {
            return '';
        }

        $parts = preg_split('/\R(?:Stack trace:|#\d+\s)/', $trimmed, 2);
        $firstLine = trim((string) strtok($parts[0] ?? $trimmed, "\r\n"));

        $sanitized = preg_replace('/\s*\(Connection:\s*[^)]*SQL:\s*.*\)$/i', '', $firstLine);
        $sanitized = preg_replace('/\s*\(SQL:\s*.*\)$/i', '', (string) $sanitized);
        $sanitized = preg_replace('/[A-Za-z]:\\\\[^\s\'"()]+/', '[path]', (string) $sanitized);
        $sanitized = preg_replace('/\/(?:var|home|srv|app|usr|etc|Users|mnt|opt|tmp)\/[^\s\'"()]+/', '[path]', (string) $sanitized);
        $sanitized = preg_replace('/(https?:\/\/)[^@\s]+@/i', '$1[redacted]@', (string) $sanitized);
        $sanitized = preg_replace('/Bearer\s+[A-Za-z0-9\-._~+\/]+=*/i', 'Bearer [redacted]', (string) $sanitized);
        $sanitized = preg_replace('/[\w.\-+]+@[\w.\-]+\.[A-Za-z]{2,}/', '[email]', (string) $sanitized);

        return mb_substr(trim((string) $sanitized), 0, 280);
    }

    private function evaluateApplication(
        Carbon $checkedAt,
        array $database,
        array $storage,
        array $scheduler,
        array $queue,
        array $modules,
        array $errors24h
    ): array {
        $infraStatuses = [
            $database['status'],
            $storage['status'],
            $scheduler['status'],
            $queue['status'] === self::STATUS_NOT_APPLICABLE ? self::STATUS_HEALTHY : $queue['status'],
        ];

        $moduleStatuses = array_column($modules, 'status');
        $allStatuses = array_merge($infraStatuses, $moduleStatuses);

        $overall = self::STATUS_HEALTHY;
        if (in_array(self::STATUS_CRITICAL, $allStatuses, true)) {
            $overall = self::STATUS_CRITICAL;
        } elseif (
            in_array(self::STATUS_WARNING, $allStatuses, true) ||
            in_array(self::STATUS_UNKNOWN, $infraStatuses, true) ||
            ($errors24h['recent_hour_count'] ?? 0) > 0
        ) {
            $overall = self::STATUS_WARNING;
        }

        $diagnostic = match ($overall) {
            self::STATUS_CRITICAL => 'One or more critical TaskFlow services or modules need immediate attention.',
            self::STATUS_WARNING => 'TaskFlow is online, with warnings or delayed background checks detected.',
            default => 'All core TaskFlow services are operating normally.',
        };

        return [
            'key' => 'application',
            'name' => 'Application Health',
            'status' => $overall,
            'last_checked_at' => $checkedAt->toIso8601String(),
            'metric_label' => match ($overall) {
                self::STATUS_CRITICAL => 'Action needed',
                self::STATUS_WARNING => 'Warnings present',
                default => 'Operational',
            },
            'diagnostic' => $diagnostic,
            'user_impact' => $overall === self::STATUS_HEALTHY
                ? 'Users can access TaskFlow normally.'
                : 'Some features may experience delays or temporary errors depending on the affected service.',
            'suggested_action' => $overall === self::STATUS_HEALTHY
                ? 'No action required.'
                : 'Inspect the highlighted service, module, or Incident History below.',
            'guide_anchor' => 'application',
        ];
    }

    private function stripTechnicalServiceFields(array $services): array
    {
        $clean = [];
        foreach ($services as $key => $item) {
            $clean[$key] = [
                'key' => $item['key'],
                'name' => $item['name'],
                'status' => $item['status'],
                'last_checked_at' => $item['last_checked_at'],
                'metric_label' => $item['metric_label'],
                'diagnostic' => $item['diagnostic'],
                'user_impact' => $item['user_impact'] ?? null,
                'suggested_action' => $item['suggested_action'] ?? null,
                'guide_anchor' => $item['guide_anchor'] ?? $key,
                'disk_space_supported' => $item['disk_space_supported'] ?? null,
                'used_percent' => $item['used_percent'] ?? null,
                'free_gb' => $item['free_gb'] ?? null,
                'total_gb' => $item['total_gb'] ?? null,
            ];
        }
        return $clean;
    }

    private function stripTechnicalCommandFields(array $commands): array
    {
        return array_map(fn (array $cmd) => [
            'display_name' => $cmd['display_name'],
            'cadence' => $cmd['cadence'],
            'health_status' => $cmd['health_status'],
            'health_note' => $cmd['health_note'],
            'last_run_at' => $cmd['last_run_at'],
            'last_success_at' => $cmd['last_success_at'],
            'user_impact' => $cmd['user_impact'],
            'suggested_action' => $cmd['suggested_action'],
            'guide_anchor' => $cmd['guide_anchor'],
        ], $commands);
    }

    private function stripTechnicalFailedJobFields(array $jobs): array
    {
        return array_map(fn (array $job) => [
            'id' => $job['id'],
            'summary' => $job['friendly_summary'] ?? 'A background task could not be completed.',
            'failed_at' => $job['failed_at'],
            'user_impact' => 'Some background processing may be delayed.',
            'suggested_action' => 'Report the timestamp of failed background jobs to the technical team.',
        ], $jobs);
    }

    private function getRecentErrorSummaryCounts(Carbon $now, bool $databaseHealthy): array
    {
        if (!$databaseHealthy) {
            return ['recent_hour_count' => 0];
        }

        return [
            'recent_hour_count' => (int) ApplicationErrorLog::query()
                ->where('last_seen_at', '>=', $now->copy()->subHour())
                ->count(),
        ];
    }

    private function getRecentErrorClassesForSuperAdmin(): array
    {
        try {
            return ApplicationErrorLog::query()
                ->orderByDesc('last_seen_at')
                ->limit(10)
                ->get(['id', 'module_key', 'category', 'exception_class', 'sanitized_summary', 'severity', 'occurrence_count', 'last_seen_at'])
                ->map(fn (ApplicationErrorLog $e) => [
                    'id' => $e->id,
                    'module_key' => $e->module_key,
                    'category' => $e->category,
                    'exception_class' => $e->exception_class,
                    'sanitized_summary' => $e->sanitized_summary,
                    'severity' => $e->severity,
                    'occurrence_count' => $e->occurrence_count,
                    'last_seen_at' => $e->last_seen_at?->toIso8601String(),
                ])
                ->values()
                ->all();
        } catch (Throwable) {
            return [];
        }
    }

    private function escalateSeverityByOccurrences(string $currentSeverity, int $occurrences): string
    {
        $crit = (int) config('system_health.errors.severity_thresholds.critical_occurrences', 10);
        $high = (int) config('system_health.errors.severity_thresholds.high_occurrences', 5);
        $med = (int) config('system_health.errors.severity_thresholds.medium_occurrences', 3);

        $order = [
            ApplicationErrorLog::SEVERITY_LOW => 1,
            ApplicationErrorLog::SEVERITY_MEDIUM => 2,
            ApplicationErrorLog::SEVERITY_HIGH => 3,
            ApplicationErrorLog::SEVERITY_CRITICAL => 4,
        ];

        $escalated = $currentSeverity;
        if ($occurrences >= $crit) {
            $escalated = ApplicationErrorLog::SEVERITY_CRITICAL;
        } elseif ($occurrences >= $high) {
            $escalated = ApplicationErrorLog::SEVERITY_HIGH;
        } elseif ($occurrences >= $med) {
            $escalated = ApplicationErrorLog::SEVERITY_MEDIUM;
        }

        return ($order[$escalated] ?? 2) >= ($order[$currentSeverity] ?? 2)
            ? $escalated
            : $currentSeverity;
    }

    private function sanitizeFriendlyCopy(?string $text): string
    {
        if (!is_string($text) || trim($text) === '') {
            return 'An unexpected system processing issue occurred.';
        }
        return 'A system processing error was safely captured and summarized for review.';
    }

    private function resolveScheduledCommandName(ScheduledEvent $task): ?string
    {
        $commandString = (string) ($task->command ?? '');
        foreach (array_keys(config('system_health.scheduler.commands', [])) as $name) {
            if (str_contains($commandString, $name)) {
                return $name;
            }
        }
        return null;
    }

    private function extractSafeJobName(?string $payloadJson): string
    {
        if (!is_string($payloadJson) || $payloadJson === '') {
            return 'Queued Job';
        }

        $decoded = json_decode($payloadJson, true);
        if (!is_array($decoded)) {
            return 'Queued Job';
        }

        $displayName = (string) ($decoded['displayName'] ?? $decoded['job'] ?? 'Queued Job');
        return class_basename($displayName) ?: 'Queued Job';
    }

    private function incrementDailyErrorBucket(int $errorLogId, Carbon $now): void
    {
        $bucketDate = $now->toDateString();

        DB::table('application_error_daily_counts')->insertOrIgnore([
            'error_log_id' => $errorLogId,
            'bucket_date' => $bucketDate,
            'occurrence_count' => 0,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        DB::table('application_error_daily_counts')
            ->where('error_log_id', $errorLogId)
            ->where('bucket_date', $bucketDate)
            ->update([
                'occurrence_count' => DB::raw('occurrence_count + 1'),
                'updated_at' => $now,
            ]);
    }
}
