<?php

namespace App\Providers;

use App\Models\User;
use App\Services\SecurityLogService;
use App\Services\SystemHealthService;
use App\Services\SystemModuleMonitorService;
use Illuminate\Console\Events\ScheduledTaskFailed;
use Illuminate\Console\Events\ScheduledTaskFinished;
use Illuminate\Console\Events\ScheduledTaskStarting;
use Illuminate\Queue\Events\JobFailed;
use Illuminate\Queue\Events\JobProcessed;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\ServiceProvider;
use Illuminate\Auth\Notifications\ResetPassword;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Http\Request;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        //
    }

    public function boot(): void
    {
        // Custom login rate limiter
        RateLimiter::for('login', function (Request $request) {
            return Limit::perMinute(5)
                ->by($request->ip())
                ->response(function (Request $request, array $headers) {
                    $retryAfter = max(
                        1,
                        (int) ($headers['Retry-After'] ?? 60)
                    );

                    $rawEmail = $request->input('email', '');
                    $email = is_string($rawEmail) ? strtolower(trim($rawEmail)) : '';
                    $matchedUser = $email !== ''
                        ? User::query()->whereRaw('LOWER(email) = ?', [$email])->first()
                        : null;
                    app(SecurityLogService::class)->recordLoginFailed($request, $email, $matchedUser, true);

                    return response()->json([
                        'message' => 'Too many login attempts. Please try again after the countdown.',
                        'retry_after' => $retryAfter,
                    ], 429, $headers);
                });
        });

        // Rate limiter for contact & feedback submissions
        RateLimiter::for('contact', function (Request $request) {
            return Limit::perMinute(5)
                ->by((string) ($request->user()?->id ?: $request->ip()))
                ->response(function (Request $request, array $headers) {
                    $retryAfter = max(
                        1,
                        (int) ($headers['Retry-After'] ?? 60)
                    );

                    return response()->json([
                        'message' => "Too many submissions. Please wait {$retryAfter} seconds before trying again.",
                        'retry_after' => $retryAfter,
                    ], 429, $headers);
                });
        });

        // Custom React password reset URL
        ResetPassword::createUrlUsing(function ($user, string $token) {
            $frontendUrl = rtrim((string) config('app.frontend_url', 'http://localhost:5173'), '/');

            return $frontendUrl . '/reset-password?token='
                . $token
                . '&email=' . urlencode($user->email);
        });

        // System Health: record scheduler command executions & queue worker activity
        Event::listen(ScheduledTaskStarting::class, function (ScheduledTaskStarting $event) {
            app(SystemHealthService::class)->recordScheduledTaskStarting($event->task);
        });

        Event::listen(ScheduledTaskFinished::class, function (ScheduledTaskFinished $event) {
            if (($event->task->exitCode ?? 0) !== 0) {
                return;
            }
            app(SystemHealthService::class)->recordScheduledTaskFinished($event->task, $event->runtime);
            $cmd = (string) ($event->task->command ?? '');
            if (str_contains($cmd, 'app:check-task-deadlines')) {
                app(SystemModuleMonitorService::class)->recordSuccess('notifications');
            }
        });

        Event::listen(ScheduledTaskFailed::class, function (ScheduledTaskFailed $event) {
            app(SystemHealthService::class)->recordScheduledTaskFailed(
                $event->task,
                $event->exception,
                $event->runtime
            );
            $cmd = (string) ($event->task->command ?? '');
            if (str_contains($cmd, 'app:generate-recurring-tasks')) {
                app(SystemModuleMonitorService::class)->recordFailure(
                    'recurring_tasks',
                    'Scheduled recurring task generation encountered an error.'
                );
                app(SystemHealthService::class)->recordException($event->exception, 'recurring_tasks');
            } elseif (str_contains($cmd, 'app:check-task-deadlines')) {
                app(SystemModuleMonitorService::class)->recordFailure(
                    'notifications',
                    'Scheduled deadline check encountered an error.'
                );
                app(SystemHealthService::class)->recordException($event->exception, 'notifications');
            } elseif (str_contains($cmd, 'app:send-todo-reminders')) {
                app(SystemModuleMonitorService::class)->recordFailure(
                    'email_reminders',
                    'Scheduled reminder processing encountered an error.'
                );
                app(SystemHealthService::class)->recordException($event->exception, 'email_reminders');
            }
        });

        Event::listen([JobProcessed::class, JobFailed::class], function () {
            app(SystemHealthService::class)->recordQueueWorkerActivity();
        });
    }
}
