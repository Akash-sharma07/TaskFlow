<?php

namespace App\Http\Middleware;

use App\Services\SystemModuleMonitorService;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class TrackModuleHealth
{
    public function __construct(
        private readonly SystemModuleMonitorService $monitor
    ) {}

    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);

        $moduleKey = $this->monitor->resolveModuleFromRequest($request);
        if (!$moduleKey) {
            return $response;
        }

        $status = $response->getStatusCode();

        // Only 5xx server failures count as system errors; 4xx validation/client errors are excluded.
        if ($status >= 500) {
            $moduleName = config("system_health.modules.{$moduleKey}.display_name", 'Application');
            $this->monitor->recordFailure(
                $moduleKey,
                "{$moduleName} encountered a server error while processing a request."
            );
        } elseif ($status >= 200 && $status < 400) {
            $this->monitor->recordSuccess($moduleKey);
        }

        return $response;
    }
}
