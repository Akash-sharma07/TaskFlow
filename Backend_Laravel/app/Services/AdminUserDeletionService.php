<?php

namespace App\Services;

use App\Models\ActivityLog;
use App\Models\AdminAuditLog;
use App\Models\ContactMessage;
use App\Models\ContactMessageNote;
use App\Models\FocusPreference;
use App\Models\FocusSession;
use App\Models\RecurringTask;
use App\Models\SecurityLog;
use App\Models\Subtask;
use App\Models\TaskAttachment;
use App\Models\Todo;
use App\Models\User;
use App\Models\UserNotification;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;
use Throwable;

class AdminUserDeletionService
{
    public function __construct(
        private readonly TaskAttachmentService $attachmentService
    ) {}

    /**
     * Permanently delete a user and all user-owned database rows and physical files.
     *
     * @return array{deleted_user_id: int, deleted_role: string, account_label: string}
     */
    public function deleteUserPermanently(User $actor, int $targetUserId, string $confirmedEmail): array
    {
        if (!$actor->isSuperAdmin()) {
            throw new HttpResponseException(response()->json([
                'message' => 'Only the Super Admin can permanently delete user accounts.',
            ], 403));
        }

        $normalizedConfirmation = mb_strtolower(trim($confirmedEmail));
        if ($normalizedConfirmation === '') {
            throw ValidationException::withMessages([
                'confirm_email' => ['Please enter the target account email to confirm permanent deletion.'],
            ]);
        }

        $result = DB::transaction(function () use ($actor, $targetUserId, $normalizedConfirmation) {
            $target = User::query()->lockForUpdate()->findOrFail($targetUserId);

            if ($target->isSuperAdmin()) {
                throw new HttpResponseException(response()->json([
                    'message' => 'The Super Admin account is permanently protected and cannot be deleted.',
                ], 403));
            }

            if ($target->id === $actor->id) {
                throw new HttpResponseException(response()->json([
                    'message' => 'You cannot permanently delete your own account.',
                ], 403));
            }

            $targetEmailNormalized = mb_strtolower(trim((string) $target->email));
            if (!hash_equals($targetEmailNormalized, $normalizedConfirmation)) {
                throw ValidationException::withMessages([
                    'confirm_email' => ['Confirmation email does not match this account email.'],
                ]);
            }

            $targetId = (int) $target->id;
            $targetRole = $target->role ?: User::ROLE_USER;
            $profileImage = $target->profile_image;

            $allTodoIds = Todo::withTrashed()
                ->where('user_id', $targetId)
                ->pluck('id')
                ->all();

            $attachmentRecords = TaskAttachment::query()
                ->where('user_id', $targetId)
                ->when(!empty($allTodoIds), fn ($q) => $q->orWhereIn('todo_id', $allTodoIds))
                ->get(['disk', 'file_path'])
                ->map(fn (TaskAttachment $attachment) => [
                    'disk' => $attachment->disk ?: TaskAttachmentService::DISK,
                    'file_path' => (string) $attachment->file_path,
                ])
                ->values()
                ->all();

            // Clean non-FK session/token records explicitly.
            DB::table('sessions')->where('user_id', $targetId)->delete();
            DB::table('personal_access_tokens')
                ->where('tokenable_type', User::class)
                ->where('tokenable_id', $targetId)
                ->delete();
            DB::table('password_reset_tokens')
                ->whereRaw('LOWER(email) = ?', [$targetEmailNormalized])
                ->delete();

            // Detach references where this user suspended another user.
            User::query()
                ->where('suspended_by', $targetId)
                ->update(['suspended_by' => null]);

            // Remove user-owned data explicitly so behavior is deterministic across SQLite and PostgreSQL.
            TaskAttachment::query()
                ->where('user_id', $targetId)
                ->when(!empty($allTodoIds), fn ($q) => $q->orWhereIn('todo_id', $allTodoIds))
                ->delete();

            if (!empty($allTodoIds)) {
                Subtask::query()->whereIn('todo_id', $allTodoIds)->delete();
            }

            ActivityLog::query()->where('user_id', $targetId)->delete();
            FocusSession::query()->where('user_id', $targetId)->delete();
            FocusPreference::query()->where('user_id', $targetId)->delete();
            UserNotification::query()->where('user_id', $targetId)->delete();

            Todo::withTrashed()->where('user_id', $targetId)->forceDelete();
            RecurringTask::query()->where('user_id', $targetId)->delete();

            $contactMessageIds = ContactMessage::query()
                ->where('user_id', $targetId)
                ->pluck('id')
                ->all();
            if (!empty($contactMessageIds)) {
                ContactMessageNote::query()
                    ->whereIn('contact_message_id', $contactMessageIds)
                    ->delete();
            }
            ContactMessageNote::query()
                ->where('admin_user_id', $targetId)
                ->update(['admin_user_id' => null]);
            ContactMessage::query()->where('user_id', $targetId)->delete();

            AdminAuditLog::query()
                ->where('actor_user_id', $targetId)
                ->update(['actor_user_id' => null]);
            AdminAuditLog::query()
                ->where('target_user_id', $targetId)
                ->update(['target_user_id' => null]);

            // Preserve security timeline entries while scrubbing personal email references (including orphan rows).
            SecurityLog::query()
                ->where(function ($query) use ($targetId, $targetEmailNormalized) {
                    $query
                        ->where('user_id', $targetId)
                        ->orWhereRaw("LOWER(COALESCE(email, '')) = ?", [$targetEmailNormalized]);
                })
                ->update([
                    'user_id' => null,
                    'email' => '[deleted-user-' . $targetId . ']',
                ]);

            $target->delete();

            $accountLabel = 'User #' . $targetId;
            AdminAuditLog::create([
                'actor_user_id' => $actor->id,
                'target_user_id' => null,
                'action' => AdminAuditLog::ACTION_USER_PERMANENTLY_DELETED,
                'metadata' => [
                    'deleted_user_id' => $targetId,
                    'deleted_role' => $targetRole,
                    'account_label' => $accountLabel,
                    'email_hash' => hash('sha256', $targetEmailNormalized),
                ],
            ]);

            DB::afterCommit(function () use ($attachmentRecords, $targetId, $profileImage) {
                $this->cleanupPhysicalFiles($attachmentRecords, $targetId, $profileImage);
            });

            return [
                'deleted_user_id' => $targetId,
                'deleted_role' => $targetRole,
                'account_label' => $accountLabel,
            ];
        });

        return $result;
    }

    /**
     * Remove collected physical task attachments and profile images safely after commit.
     *
     * @param list<array{disk: string, file_path: string}> $attachmentRecords
     */
    private function cleanupPhysicalFiles(array $attachmentRecords, int $userId, ?string $profileImage): void
    {
        if (!empty($attachmentRecords)) {
            $this->attachmentService->deleteStoredFiles($attachmentRecords);
        }

        try {
            $localDisk = Storage::disk(TaskAttachmentService::DISK);
            $userAttachmentDir = 'task-attachments/' . $userId;
            if ($localDisk->exists($userAttachmentDir)) {
                $localDisk->deleteDirectory($userAttachmentDir);
            }
        } catch (Throwable) {
            // Storage cleanup failure after DB commit must not fail the response.
        }

        try {
            $publicDisk = Storage::disk('public');
            if (is_string($profileImage) && $profileImage !== '' && !str_contains($profileImage, '..')) {
                if ($publicDisk->exists($profileImage)) {
                    $publicDisk->delete($profileImage);
                }
            }

            $userProfileDir = 'profile-images/' . $userId;
            if ($publicDisk->exists($userProfileDir)) {
                $publicDisk->deleteDirectory($userProfileDir);
            }
        } catch (Throwable) {
            // Storage cleanup failure after DB commit must not fail the response.
        }
    }
}
