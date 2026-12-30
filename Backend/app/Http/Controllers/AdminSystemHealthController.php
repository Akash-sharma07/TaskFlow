<?php

namespace App\Http\Controllers;

use App\Models\AdminAuditLog;
use App\Services\SystemHealthService;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class AdminSystemHealthController extends Controller
{
    public function __construct(
        private readonly SystemHealthService $healthService
    ) {}

    // GET: Friendly, role-safe System Health overview for Admin & Super Admin
    public function index(Request $request)
    {
        $validated = $request->validate([
            'refresh' => 'nullable|boolean',
            'error_range' => ['nullable', Rule::in(['24h', '7d', '30d'])],
            'incident_range' => ['nullable', Rule::in(['24h', '7d', '30d', 'all'])],
            'incident_page' => 'nullable|integer|min:1',
        ]);

        return response()->json(
            $this->healthService->getAdminSnapshot(
                (bool) ($validated['refresh'] ?? false),
                (string) ($validated['error_range'] ?? '24h'),
                (string) ($validated['incident_range'] ?? '30d'),
                (int) ($validated['incident_page'] ?? 1)
            )
        );
    }

    // GET: Super Admin only - audited technical diagnostics (zero secrets or credentials)
    public function technicalDiagnostics(Request $request)
    {
        $actor = $request->user();
        abort_unless(
            $actor && $actor->isSuperAdmin(),
            403,
            'Only the Super Admin can access restricted technical diagnostics.'
        );

        $validated = $request->validate([
            'refresh' => 'nullable|boolean',
        ]);

        AdminAuditLog::create([
            'actor_user_id' => $actor->id,
            'target_user_id' => null,
            'action' => AdminAuditLog::ACTION_HEALTH_DIAGNOSTICS_VIEWED,
            'metadata' => [
                'scope' => 'system_health_technical_diagnostics',
            ],
        ]);

        return response()->json(
            $this->healthService->getTechnicalDiagnostics((bool) ($validated['refresh'] ?? false))
        );
    }
}
