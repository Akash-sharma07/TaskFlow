<?php

use Illuminate\Support\Facades\Route;
use Illuminate\Http\Request;

use App\Http\Controllers\AdminFeedbackController;
use App\Http\Controllers\AdminManagementController;
use App\Http\Controllers\AdminOverviewController;
use App\Http\Controllers\AdminSecurityLogController;
use App\Http\Controllers\AdminSystemHealthController;
use App\Http\Controllers\AdminUserController;
use App\Http\Controllers\AuthController;
use App\Http\Controllers\ContactController;
use App\Http\Controllers\TodoController;
use App\Http\Controllers\ProfileController;
use App\Http\Controllers\PasswordResetController;
use App\Http\Controllers\SubtaskController;
use App\Http\Controllers\AnalyticsController;
use App\Http\Controllers\ActivityController;
use App\Http\Controllers\FocusController;
use App\Http\Controllers\NotificationController;
use App\Http\Controllers\RecurringTaskController;
use App\Http\Controllers\TaskAttachmentController;
use App\Http\Controllers\TrashController;

// PUBLIC AUTHENTICATION ROUTES

Route::post('/register', [AuthController::class, 'register'])
    ->middleware('throttle:5,1');

Route::post('/login', [AuthController::class, 'login'])
    ->middleware('throttle:login');

// PASSWORD RESET ROUTES

Route::post('/forgot-password', [PasswordResetController::class, 'sendResetLink'])
    ->middleware('throttle:5,1');

Route::post('/reset-password', [PasswordResetController::class, 'resetPassword'])
    ->middleware('throttle:5,1');

// PROTECTED ROUTES

Route::middleware(['auth:sanctum', 'active'])->group(function () {

    // USER ROUTE
    Route::get('/user', function (Request $request) {
        return response()->json([
            'user' => $request->user()->toAuthPayload(),
        ]);
    });

    // ACTIVITY TRACKING ROUTE
    Route::post('/activity/visit', [ActivityController::class, 'storeVisit']);

    Route::post('/logout', [AuthController::class, 'logout']);

    Route::get('/todos', [TodoController::class, 'index']);
    Route::post('/todos', [TodoController::class, 'store']);

    Route::put('/todos/{id}', [TodoController::class, 'update'])
        ->whereNumber('id');

    Route::delete('/todos/{id}', [TodoController::class, 'delete'])
        ->whereNumber('id');

    // TRASH & RESTORE ROUTES
    Route::get('/trash', [TrashController::class, 'index']);
    Route::get('/trash/count', [TrashController::class, 'count']);
    Route::post('/trash/{id}/restore', [TrashController::class, 'restore'])
        ->whereNumber('id');
    Route::post('/trash/bulk-restore', [TrashController::class, 'bulkRestore']);
    Route::delete('/trash/{id}', [TrashController::class, 'forceDelete'])
        ->whereNumber('id');
    Route::post('/trash/bulk-force-delete', [TrashController::class, 'bulkForceDelete']);
    Route::delete('/trash/empty', [TrashController::class, 'empty']);

    Route::post('/profile/image', [ProfileController::class, 'updateImage']);
    Route::delete('/profile/image', [ProfileController::class, 'deleteImage']);
    Route::put('/profile', [ProfileController::class, 'updateProfile']);
    Route::put('/profile/password', [ProfileController::class, 'changePassword']);

    // SUBTASK ROUTES

    Route::get('/todos/{todoId}/subtasks', [SubtaskController::class, 'index'])
        ->whereNumber('todoId');

    Route::post('/todos/{todoId}/subtasks', [SubtaskController::class, 'store'])
        ->whereNumber('todoId');

    Route::put('/todos/{todoId}/subtasks/{subtaskId}', [SubtaskController::class, 'update'])
        ->whereNumber(['todoId', 'subtaskId']);

    Route::delete('/todos/{todoId}/subtasks/{subtaskId}', [SubtaskController::class, 'delete'])
        ->whereNumber(['todoId', 'subtaskId']);

    // TASK ATTACHMENT ROUTES
    Route::get('/todos/{todoId}/attachments', [TaskAttachmentController::class, 'index'])
        ->whereNumber('todoId');
    Route::post('/todos/{todoId}/attachments', [TaskAttachmentController::class, 'store'])
        ->whereNumber('todoId');
    Route::get('/attachments/{attachmentId}/download', [TaskAttachmentController::class, 'download'])
        ->whereNumber('attachmentId');
    Route::get('/attachments/{attachmentId}/preview', [TaskAttachmentController::class, 'preview'])
        ->whereNumber('attachmentId');
    Route::delete('/attachments/{attachmentId}', [TaskAttachmentController::class, 'destroy'])
        ->whereNumber('attachmentId');

    // ANALYTICS ROUTE
    Route::get('/analytics', [AnalyticsController::class, 'index']);

    Route::get('/analytics/activity', [AnalyticsController::class, 'activityHeatmap']);

    Route::get('/analytics/activity/date', [AnalyticsController::class, 'activityByDate']);

    Route::get('/recurring-tasks', [
        RecurringTaskController::class,
        'index'
    ]);

    Route::get('/recurring-tasks/projections', [
        RecurringTaskController::class,
        'projections'
    ]);

    Route::post('/recurring-tasks', [
        RecurringTaskController::class,
        'store'
    ]);
    Route::patch(
        '/recurring-tasks/{recurringTask}/status',
        [RecurringTaskController::class, 'updateStatus']
    )->whereNumber('recurringTask');

    Route::delete(
        '/recurring-tasks/{recurringTask}',
        [RecurringTaskController::class, 'destroy']
    )->whereNumber('recurringTask');

    // FOCUS MODE ROUTES
    Route::get('/focus/active', [FocusController::class, 'active']);
    Route::post('/focus/start', [FocusController::class, 'start']);
    Route::patch('/focus/{focusSession}/pause', [FocusController::class, 'pause'])
        ->whereNumber('focusSession');
    Route::patch('/focus/{focusSession}/resume', [FocusController::class, 'resume'])
        ->whereNumber('focusSession');
    Route::patch('/focus/{focusSession}/complete', [FocusController::class, 'complete'])
        ->whereNumber('focusSession');
    Route::patch('/focus/{focusSession}/end', [FocusController::class, 'end'])
        ->whereNumber('focusSession');
    Route::get('/focus/history', [FocusController::class, 'history']);
    Route::get('/focus/weekly-report', [FocusController::class, 'weeklyReport']);
    Route::put('/focus/preferences', [FocusController::class, 'updatePreferences']);

    // NOTIFICATION CENTER ROUTES
    Route::get('/notifications', [NotificationController::class, 'index']);
    Route::get('/notifications/unread-count', [NotificationController::class, 'unreadCount']);
    Route::post('/notifications/mark-all-seen', [NotificationController::class, 'markAllSeen']);
    Route::post('/notifications/mark-all-read', [NotificationController::class, 'markAllRead']);
    Route::delete('/notifications/clear-read', [NotificationController::class, 'clearRead']);
    Route::patch('/notifications/{notification}/read', [NotificationController::class, 'markAsRead'])
        ->whereNumber('notification');
    Route::patch('/notifications/{notification}/unread', [NotificationController::class, 'markAsUnread'])
        ->whereNumber('notification');
    Route::delete('/notifications/{notification}', [NotificationController::class, 'destroy'])
        ->whereNumber('notification');

    // CONTACT & FEEDBACK ROUTE
    Route::post('/contact-messages', [ContactController::class, 'store'])
        ->middleware('throttle:contact');

    // ADMIN PANEL ROUTES (Admin + Super Admin)
    Route::middleware('role:admin,super_admin')->prefix('admin')->group(function () {
        Route::get('/overview', [AdminOverviewController::class, 'index']);

        Route::get('/feedback/statistics', [AdminFeedbackController::class, 'statistics']);
        Route::get('/feedback', [AdminFeedbackController::class, 'index']);
        Route::get('/feedback/{contactMessage}', [AdminFeedbackController::class, 'show'])
            ->whereNumber('contactMessage');
        Route::patch('/feedback/{contactMessage}/status', [AdminFeedbackController::class, 'updateStatus'])
            ->whereNumber('contactMessage');
        Route::get('/feedback/{contactMessage}/notes', [AdminFeedbackController::class, 'notes'])
            ->whereNumber('contactMessage');
        Route::post('/feedback/{contactMessage}/notes', [AdminFeedbackController::class, 'storeNote'])
            ->whereNumber('contactMessage');

        // USER MANAGEMENT & ACTIVITY MONITORING (Admin + Super Admin)
        Route::get('/users/statistics', [AdminUserController::class, 'statistics']);
        Route::get('/users', [AdminUserController::class, 'index']);
        Route::get('/users/{user}', [AdminUserController::class, 'show'])
            ->whereNumber('user');
        Route::get('/users/{user}/activities', [AdminUserController::class, 'activities'])
            ->whereNumber('user');
        Route::post('/users/{user}/suspend', [AdminUserController::class, 'suspend'])
            ->whereNumber('user');
        Route::post('/users/{user}/restore', [AdminUserController::class, 'restore'])
            ->whereNumber('user');

        // SECURITY & ACCESS LOGS (Admin + Super Admin, read-only)
        Route::get('/security-logs/statistics', [AdminSecurityLogController::class, 'statistics']);
        Route::get('/security-logs', [AdminSecurityLogController::class, 'index']);

        // SYSTEM HEALTH MONITORING (Admin + Super Admin)
        Route::get('/system-health', [AdminSystemHealthController::class, 'index']);
    });

    // SUPER ADMIN ONLY: ADMIN MANAGEMENT, USER DELETION & SESSION REVOCATION ROUTES
    Route::middleware('role:super_admin')->prefix('admin')->group(function () {
        Route::get('/administrators', [AdminManagementController::class, 'index']);
        Route::get('/administrators/eligible-users', [AdminManagementController::class, 'eligibleUsers']);
        Route::post('/administrators', [AdminManagementController::class, 'store']);
        Route::delete('/administrators/{user}', [AdminManagementController::class, 'destroy'])
            ->whereNumber('user');

        Route::delete('/users/{user}', [AdminUserController::class, 'destroy'])
            ->whereNumber('user');

        // ACTIVE SESSION MANAGEMENT & TECHNICAL DIAGNOSTICS (Super Admin only)
        Route::get('/security-sessions', [AdminSecurityLogController::class, 'sessions']);
        Route::delete('/security-sessions/{publicId}', [AdminSecurityLogController::class, 'revokeSession']);
        Route::get('/system-health/technical-diagnostics', [AdminSystemHealthController::class, 'technicalDiagnostics']);
    });
});