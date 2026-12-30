<?php

namespace App\Services;

use App\Models\SystemIncident;
use App\Models\SystemModuleMetric;
use Carbon\Carbon;
use Illuminate\Database\QueryException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use PDOException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

class SystemModuleMonitorService
{
    public const STATUS_HEALTHY = 'healthy';
    public const STATUS_WARNING = 'warning';
    public const STATUS_CRITICAL = 'critical';
    public const STATUS_UNKNOWN = 'unknown';
    public const STATUS_NOT_MONITORED = 'not_monitored';

    public function recordSuccess(string $moduleKey): void
    {
        $this->recordOutcome($moduleKey, true, null);
    }

    public function recordFailure(string $moduleKey, ?string $friendlyError = null): void
    {
        $this->recordOutcome($moduleKey, false, $friendlyError);
    }

    public function recordOutcome(string $moduleKey, bool $succeeded, ?string $friendlyError = null): void
    {
        $config = config("system_health.modules.{$moduleKey}");
        if (!is_array($config) || empty($config['instrumented'])) {
            return;
        }

        try {
            $timezone = config('app.timezone', 'Asia/Kolkata');
            $now = Carbon::now($timezone);
            $today = $now->toDateString();

            DB::table('system_module_metrics')->insertOrIgnore([
                'module_key' => $moduleKey,
                'metric_date' => $today,
                'attempt_count' => 0,
                'success_count' => 0,
                'system_error_count' => 0,
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            $updates = [
                'attempt_count' => DB::raw('attempt_count + 1'),
                'last_attempt_at' => $now,
                'updated_at' => $now,
            ];

            if ($succeeded) {
                $updates['success_count'] = DB::raw('success_count + 1');
                $updates['last_success_at'] = $now;
            } else {
                $updates['system_error_count'] = DB::raw('system_error_count + 1');
                $updates['last_error_at'] = $now;
                if (is_string($friendlyError) && trim($friendlyError) !== '') {
                    $updates['last_friendly_error'] = mb_substr(trim($friendlyError), 0, 280);
                }
            }

            DB::table('system_module_metrics')
                ->where('module_key', $moduleKey)
                ->where('metric_date', $today)
                ->update($updates);
        } catch (Throwable) {
            // Telemetry must never break normal application requests.
        }
    }

    public function resolveModuleFromRequest(?Request $request): ?string
    {
        if (!$request) {
            return null;
        }

        $path = ltrim($request->path(), '/');

        if (!str_starts_with($path, 'api/')) {
            return null;
        }

        if (str_starts_with($path, 'api/admin/system-health')) {
            return null;
        }

        if (
            str_starts_with($path, 'api/login') ||
            str_starts_with($path, 'api/register') ||
            str_starts_with($path, 'api/logout') ||
            str_starts_with($path, 'api/forgot-password') ||
            str_starts_with($path, 'api/reset-password') ||
            $path === 'api/user' ||
            str_starts_with($path, 'api/profile')
        ) {
            return 'authentication';
        }

        if (
            preg_match('#^api/todos/\d+/attachments#', $path) === 1 ||
            str_starts_with($path, 'api/attachments')
        ) {
            return 'attachments';
        }

        if (str_starts_with($path, 'api/recurring-tasks')) {
            return 'recurring_tasks';
        }

        if (str_starts_with($path, 'api/notifications')) {
            return 'notifications';
        }

        if (str_starts_with($path, 'api/focus')) {
            return 'focus_mode';
        }

        if (str_starts_with($path, 'api/admin')) {
            return 'admin_panel';
        }

        if (
            str_starts_with($path, 'api/todos') ||
            str_starts_with($path, 'api/trash')
        ) {
            return 'task_management';
        }

        return null;
    }

    /**
     * Convert an internal exception into a non-technical admin-safe summary.
     *
     * @return array{module_key: ?string, category: string, friendly_title: string, friendly_summary: string, user_impact: string, suggested_action: string, severity: string}
     */
    public function translateException(Throwable $exception, ?string $explicitModule = null, ?Request $request = null): array
    {
        $class = get_class($exception);
        $moduleKey = $explicitModule ?: $this->resolveModuleFromRequest($request);

        if ($exception instanceof QueryException || $exception instanceof PDOException) {
            return [
                'module_key' => $moduleKey,
                'category' => 'Database',
                'friendly_title' => 'Database Service Interruption',
                'friendly_summary' => 'A database query could not be completed reliably.',
                'user_impact' => 'Users may experience delays or temporary failures saving or loading data.',
                'suggested_action' => 'Check Database Health status first and escalate to the technical team if it remains Critical.',
                'severity' => 'critical',
            ];
        }

        if (str_contains($class, 'Mail') || str_contains($class, 'Transport')) {
            return [
                'module_key' => $moduleKey ?: 'email_reminders',
                'category' => 'Email Delivery',
                'friendly_title' => 'Email Reminder Delivery Issue',
                'friendly_summary' => 'An automated email reminder could not be handed off to the mail service.',
                'user_impact' => 'Scheduled reminder emails may be delayed or unsent; in-app notifications still appear.',
                'suggested_action' => 'Monitor Email Reminders status and report recurring failures to the technical team.',
                'severity' => 'high',
            ];
        }

        if (str_contains($class, 'Filesystem') || str_contains($class, 'Storage')) {
            return [
                'module_key' => $moduleKey ?: 'attachments',
                'category' => 'File Storage',
                'friendly_title' => 'File Storage Access Error',
                'friendly_summary' => 'TaskFlow could not read from or write to file storage as expected.',
                'user_impact' => 'Users may be unable to upload or download attachments or profile images.',
                'suggested_action' => 'Check Storage Health capacity and permissions, then notify technical support if unresolved.',
                'severity' => 'critical',
            ];
        }

        if ($exception instanceof HttpExceptionInterface) {
            return [
                'module_key' => $moduleKey,
                'category' => 'Application Server',
                'friendly_title' => 'Unexpected Server Response Error',
                'friendly_summary' => 'A server operation stopped unexpectedly while handling a request.',
                'user_impact' => 'The affected feature may show an error message until retried.',
                'suggested_action' => 'Check whether the affected module recovers automatically; report repeated occurrences.',
                'severity' => 'high',
            ];
        }

        $moduleConfig = $moduleKey ? config("system_health.modules.{$moduleKey}") : null;
        $moduleLabel = $moduleConfig['display_name'] ?? 'Application';

        return [
            'module_key' => $moduleKey,
            'category' => 'Application Runtime',
            'friendly_title' => "{$moduleLabel} Processing Error",
            'friendly_summary' => "An unexpected processing issue occurred inside {$moduleLabel}.",
            'user_impact' => $moduleConfig['user_impact'] ?? 'Users using this feature may encounter an unexpected error.',
            'suggested_action' => $moduleConfig['suggested_action'] ?? 'Review Error Insights trends and notify the technical team if errors repeat.',
            'severity' => 'medium',
        ];
    }

    /**
     * Evaluate status and operational telemetry for all configured application modules.
     *
     * @return list<array<string, mixed>>
     */
    public function evaluateModules(Carbon $now, bool $databaseHealthy): array
    {
        $modulesConfig = config('system_health.modules', []);
        $since24h = $now->copy()->subHours(24);
        $todayDate = $now->toDateString();
        $yesterdayDate = $now->copy()->subDay()->toDateString();

        $metricsByModule = collect();
        $errorsByModule = collect();

        if ($databaseHealthy) {
            $metricsRows = SystemModuleMetric::query()
                ->whereIn('metric_date', [$todayDate, $yesterdayDate])
                ->get()
                ->groupBy('module_key');
            $metricsByModule = $metricsRows;

            $recentErrorRows = DB::table('application_error_logs')
                ->whereNotNull('module_key')
                ->where('last_seen_at', '>=', $since24h)
                ->get(['id', 'module_key', 'occurrence_count', 'first_seen_at']);

            if ($recentErrorRows->isNotEmpty()) {
                $errorIds = $recentErrorRows->pluck('id')->all();
                $errorsWithBuckets = DB::table('application_error_daily_counts')
                    ->whereIn('error_log_id', $errorIds)
                    ->distinct()
                    ->pluck('error_log_id')
                    ->map(fn ($id) => (int) $id)
                    ->flip()
                    ->all();

                $bucketSums = DB::table('application_error_daily_counts')
                    ->whereIn('error_log_id', $errorIds)
                    ->where('bucket_date', '>=', $yesterdayDate)
                    ->selectRaw('error_log_id, SUM(occurrence_count) as window_total')
                    ->groupBy('error_log_id')
                    ->pluck('window_total', 'error_log_id');

                $totals = [];
                foreach ($recentErrorRows as $errRow) {
                    if (isset($errorsWithBuckets[(int) $errRow->id])) {
                        $occ = max(0, (int) ($bucketSums[$errRow->id] ?? 0));
                    } else {
                        $firstSeen = $errRow->first_seen_at
                            ? Carbon::parse($errRow->first_seen_at, $now->getTimezone())
                            : null;
                        $occ = ($firstSeen && $firstSeen->lt($since24h))
                            ? 1
                            : max(1, (int) $errRow->occurrence_count);
                    }
                    $modKey = (string) $errRow->module_key;
                    $totals[$modKey] = ($totals[$modKey] ?? 0) + $occ;
                }
                $errorsByModule = collect($totals);
            }
        }

        $results = [];

        foreach ($modulesConfig as $key => $cfg) {
            $instrumented = (bool) ($cfg['instrumented'] ?? false);

            if (!$instrumented) {
                $results[] = [
                    'key' => $key,
                    'name' => $cfg['display_name'],
                    'description' => $cfg['description'],
                    'status' => self::STATUS_NOT_MONITORED,
                    'error_count' => null,
                    'attempt_count' => 0,
                    'success_count' => 0,
                    'last_success_at' => null,
                    'last_error_at' => null,
                    'last_error_summary' => null,
                    'user_impact' => $cfg['user_impact'],
                    'suggested_action' => 'Module telemetry is not enabled for this component yet.',
                    'guide_anchor' => $cfg['guide_anchor'] ?? 'modules',
                ];
                continue;
            }

            if (!$databaseHealthy) {
                $results[] = [
                    'key' => $key,
                    'name' => $cfg['display_name'],
                    'description' => $cfg['description'],
                    'status' => self::STATUS_UNKNOWN,
                    'error_count' => null,
                    'attempt_count' => 0,
                    'success_count' => 0,
                    'last_success_at' => null,
                    'last_error_at' => null,
                    'last_error_summary' => 'Database connectivity is required to read module status.',
                    'user_impact' => $cfg['user_impact'],
                    'suggested_action' => $cfg['suggested_action'],
                    'guide_anchor' => $cfg['guide_anchor'] ?? 'modules',
                ];
                continue;
            }

            $rows = $metricsByModule->get($key, collect());
            $attemptCount = (int) $rows->sum('attempt_count');
            $successCount = (int) $rows->sum('success_count');
            $metricErrors = (int) $rows->sum('system_error_count');
            $loggedErrors = (int) ($errorsByModule[$key] ?? 0);
            $errorCount = max($metricErrors, $loggedErrors);

            $lastSuccess = $rows->pluck('last_success_at')->filter()->sortDesc()->first();
            $lastErrorAt = $rows->pluck('last_error_at')->filter()->sortDesc()->first();
            $latestErrorRow = $rows->filter(fn ($r) => !empty($r->last_friendly_error))
                ->sortByDesc('last_error_at')
                ->first();
            $lastErrorSummary = $latestErrorRow?->last_friendly_error;

            // Evidence rule: never mark Healthy merely because 0 errors occurred.
            $warningErrors = (int) ($cfg['warning_errors'] ?? 1);
            $criticalErrors = (int) ($cfg['critical_errors'] ?? 5);

            if ($attemptCount === 0 && $errorCount === 0) {
                $status = self::STATUS_UNKNOWN;
                $diagnostic = 'No recent monitored operations have been recorded yet.';
            } elseif ($errorCount >= $criticalErrors) {
                $status = self::STATUS_CRITICAL;
                $diagnostic = "{$errorCount} system error(s) recorded recently in {$cfg['display_name']}.";
            } elseif ($errorCount >= $warningErrors) {
                $status = self::STATUS_WARNING;
                $diagnostic = "{$errorCount} recent issue(s) detected alongside successful operations.";
            } elseif ($successCount > 0) {
                $status = self::STATUS_HEALTHY;
                $diagnostic = "Verified {$successCount} successful operation(s) in the active window with 0 system errors.";
            } else {
                $status = self::STATUS_UNKNOWN;
                $diagnostic = 'Insufficient successful operation evidence to confirm health.';
            }

            $results[] = [
                'key' => $key,
                'name' => $cfg['display_name'],
                'description' => $cfg['description'],
                'status' => $status,
                'diagnostic' => $diagnostic,
                'error_count' => $errorCount,
                'attempt_count' => $attemptCount,
                'success_count' => $successCount,
                'last_success_at' => $lastSuccess ? Carbon::parse($lastSuccess, $now->getTimezone())->toIso8601String() : null,
                'last_error_at' => $lastErrorAt ? Carbon::parse($lastErrorAt, $now->getTimezone())->toIso8601String() : null,
                'last_error_summary' => $lastErrorSummary,
                'user_impact' => $cfg['user_impact'],
                'suggested_action' => $cfg['suggested_action'],
                'guide_anchor' => $cfg['guide_anchor'] ?? 'modules',
            ];
        }

        return $results;
    }

    /**
     * Record meaningful health state transitions without duplicating ongoing incidents.
     *
     * @param list<array{key: string, type: string, name: string, status: string, user_impact?: ?string}> $components
     */
    public function syncIncidents(array $components, Carbon $now): void
    {
        foreach ($components as $component) {
            $key = $component['key'];
            $type = $component['type'];
            $name = $component['name'];
            $status = $component['status'];
            $impact = $component['user_impact'] ?? null;

            try {
                $ongoing = SystemIncident::query()
                    ->where('component_key', $key)
                    ->where('status', SystemIncident::STATUS_ONGOING)
                    ->orderByDesc('id')
                    ->first();

                if (in_array($status, [self::STATUS_WARNING, self::STATUS_CRITICAL], true)) {
                    if (!$ongoing) {
                        SystemIncident::create([
                            'component_key' => $key,
                            'component_type' => $type,
                            'component_name' => $name,
                            'title' => $status === self::STATUS_CRITICAL
                                ? "{$name} became Critical"
                                : "{$name} entered Warning state",
                            'severity' => $status,
                            'status' => SystemIncident::STATUS_ONGOING,
                            'previous_status' => self::STATUS_HEALTHY,
                            'triggered_status' => $status,
                            'user_impact' => $impact ? mb_substr($impact, 0, 295) : null,
                            'started_at' => $now,
                        ]);
                    } elseif ($ongoing->severity === self::STATUS_WARNING && $status === self::STATUS_CRITICAL) {
                        $ongoing->severity = self::STATUS_CRITICAL;
                        $ongoing->triggered_status = self::STATUS_CRITICAL;
                        $ongoing->title = "{$name} escalated to Critical";
                        $ongoing->save();
                    }
                } elseif ($ongoing && $status === self::STATUS_HEALTHY) {
                    $ongoing->status = SystemIncident::STATUS_RESOLVED;
                    $ongoing->resolved_at = $now;
                    $ongoing->resolution_summary = "{$name} recovered and returned to Healthy.";
                    $ongoing->save();
                }
            } catch (Throwable) {
                // Never break health checks if incident logging encounters an error.
            }
        }
    }
}
