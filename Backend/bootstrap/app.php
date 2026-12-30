<?php

use App\Http\Middleware\EnsureUserHasRole;
use App\Http\Middleware\EnsureUserIsActive;
use App\Http\Middleware\TrackModuleHealth;
use App\Services\SystemHealthService;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\HttpException;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->statefulApi();
        $middleware->api(append: [
            TrackModuleHealth::class,
        ]);

        $middleware->alias([
            'role' => EnsureUserHasRole::class,
            'active' => EnsureUserIsActive::class,
        ]);

        $middleware->redirectGuestsTo(
            fn (Request $request) => $request->is('api', 'api/*')
                ? null
                : (string) config('app.frontend_url', 'http://localhost:5173')
        );
    })
    ->withExceptions(function (Exceptions $exceptions): void {

        $exceptions->reportable(function (Throwable $e) {
            app(SystemHealthService::class)->recordException($e);
        });

        $exceptions->shouldRenderJsonWhen(
            fn (Request $request, Throwable $e) =>
                $request->is('api', 'api/*') || $request->expectsJson()
        );

        $exceptions->render(function (
            HttpException $e,
            Request $request
        ) {
            if (
                $e->getStatusCode() === 419 &&
                ($request->is('api', 'api/*') || $request->expectsJson())
            ) {
                return response()->json([
                    'message' => 'Your session has expired or is no longer valid. Please log in again.',
                ], 419);
            }

            return null;
        });
    })
    ->create();
