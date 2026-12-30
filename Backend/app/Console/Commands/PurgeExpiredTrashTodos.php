<?php

namespace App\Console\Commands;

use App\Models\Todo;
use App\Services\TaskAttachmentService;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class PurgeExpiredTrashTodos extends Command
{
    protected $signature = 'app:purge-expired-trash {--days=30 : Permanently delete trashed tasks older than this many days}';

    protected $description = 'Permanently remove soft-deleted tasks that have exceeded the 30-day Trash retention period';

    public function handle(TaskAttachmentService $attachmentService): int
    {
        $rawDays = $this->option('days');

        if (!is_numeric($rawDays) || !ctype_digit((string) $rawDays)) {
            $this->error('Invalid --days value. Must be a positive whole number of days.');
            return self::INVALID;
        }

        $days = (int) $rawDays;
        if ($days < 1 || $days > 3650) {
            $this->error('Invalid --days value. Must be between 1 and 3650.');
            return self::INVALID;
        }

        $cutoff = now()->subDays($days);
        $purgedCount = 0;

        Todo::onlyTrashed()
            ->whereNotNull('deleted_at')
            ->where('deleted_at', '<=', $cutoff)
            ->orderBy('id')
            ->chunkById(100, function ($expiredTodos) use (&$purgedCount, $attachmentService, $cutoff) {
                $storedFiles = DB::transaction(function () use ($expiredTodos, &$purgedCount, $attachmentService, $cutoff) {
                    $candidateIds = $expiredTodos->pluck('id')->all();
                    $lockedTodos = Todo::onlyTrashed()
                        ->whereIn('id', $candidateIds)
                        ->whereNotNull('deleted_at')
                        ->where('deleted_at', '<=', $cutoff)
                        ->lockForUpdate()
                        ->get();

                    if ($lockedTodos->isEmpty()) {
                        return [];
                    }

                    $todoIds = $lockedTodos->pluck('id')->all();
                    $files = $attachmentService->collectStoredFilesForTodoIds($todoIds);

                    foreach ($lockedTodos as $todo) {
                        $todo->forceDelete();
                        $purgedCount++;
                    }

                    return $files;
                });

                $attachmentService->deleteStoredFiles($storedFiles);
            });

        $this->info("Purged {$purgedCount} expired trashed task(s) older than {$days} day(s).");

        return self::SUCCESS;
    }
}
