<?php

namespace App\Services;

use App\Models\TaskAttachment;
use App\Models\Todo;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Throwable;
use ZipArchive;

class TaskAttachmentService
{
    public const DISK = 'local';
    public const MAX_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
    public const MAX_FILES_PER_TODO = 50;
    public const MAX_USER_STORAGE_BYTES = 250 * 1024 * 1024; // 250 MB

    /**
     * Allowed extensions mapped to accepted real MIME types (from finfo).
     *
     * @var array<string, list<string>>
     */
    public const ALLOWED_MIME_MAP = [
        'pdf' => ['application/pdf'],
        'doc' => [
            'application/msword',
            'application/vnd.ms-office',
            'application/x-ole-storage',
            'application/CDFV2',
        ],
        'docx' => [
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/zip',
            'application/x-zip-compressed',
        ],
        'txt' => ['text/plain'],
        'jpg' => ['image/jpeg', 'image/pjpeg'],
        'jpeg' => ['image/jpeg', 'image/pjpeg'],
        'png' => ['image/png'],
        'webp' => ['image/webp'],
        'xls' => [
            'application/vnd.ms-excel',
            'application/vnd.ms-office',
            'application/x-ole-storage',
            'application/CDFV2',
        ],
        'xlsx' => [
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'application/zip',
            'application/x-zip-compressed',
        ],
        'csv' => [
            'text/csv',
            'text/plain',
            'application/csv',
            'application/vnd.ms-excel',
        ],
        'ppt' => [
            'application/vnd.ms-powerpoint',
            'application/vnd.ms-office',
            'application/x-ole-storage',
            'application/CDFV2',
        ],
        'pptx' => [
            'application/vnd.openxmlformats-officedocument.presentationml.presentation',
            'application/zip',
            'application/x-zip-compressed',
        ],
    ];

    /**
     * Validate and store an uploaded file on the private local disk.
     *
     * @throws ValidationException
     */
    public function storeUploadedFile(User $user, Todo $todo, UploadedFile $file, string $errorKey = 'files'): TaskAttachment
    {
        $originalName = $this->sanitizeOriginalName($file->getClientOriginalName());
        $extension = strtolower((string) pathinfo($originalName, PATHINFO_EXTENSION));

        if ($extension === '' || !array_key_exists($extension, self::ALLOWED_MIME_MAP)) {
            throw ValidationException::withMessages([
                $errorKey => "File \"{$originalName}\" has an unsupported file type.",
            ]);
        }

        if (!$file->isValid()) {
            throw ValidationException::withMessages([
                $errorKey => "File \"{$originalName}\" could not be uploaded.",
            ]);
        }

        $sizeBytes = (int) ($file->getSize() ?? 0);
        if ($sizeBytes <= 0) {
            throw ValidationException::withMessages([
                $errorKey => "File \"{$originalName}\" is empty and cannot be uploaded.",
            ]);
        }

        if ($sizeBytes > self::MAX_SIZE_BYTES) {
            throw ValidationException::withMessages([
                $errorKey => "File \"{$originalName}\" exceeds the maximum allowed size of 10 MB.",
            ]);
        }

        $realPath = $file->getRealPath();
        if (!$realPath || !is_file($realPath)) {
            throw ValidationException::withMessages([
                $errorKey => "File \"{$originalName}\" could not be verified.",
            ]);
        }

        $detectedMime = $this->detectRealMimeType($realPath);
        $allowedMimes = self::ALLOWED_MIME_MAP[$extension];

        if ($detectedMime === null || !in_array($detectedMime, $allowedMimes, true)) {
            throw ValidationException::withMessages([
                $errorKey => "File \"{$originalName}\" content does not match its .{$extension} extension.",
            ]);
        }

        // Verify OOXML container structure so arbitrary .zip archives renamed to .docx/.xlsx/.pptx are rejected
        if (in_array($extension, ['docx', 'xlsx', 'pptx'], true)) {
            $this->assertValidOoxmlArchive($realPath, $extension, $originalName, $errorKey);
        }

        // Additional safety check for image files
        if (in_array($extension, TaskAttachment::PREVIEWABLE_IMAGE_EXTENSIONS, true)) {
            $imageInfo = @getimagesize($realPath);
            if ($imageInfo === false || empty($imageInfo['mime'])) {
                throw ValidationException::withMessages([
                    $errorKey => "File \"{$originalName}\" is not a valid image file.",
                ]);
            }
            $detectedImageMime = strtolower((string) $imageInfo['mime']);
            if (!in_array($detectedImageMime, $allowedMimes, true)) {
                throw ValidationException::withMessages([
                    $errorKey => "File \"{$originalName}\" image data does not match its .{$extension} extension.",
                ]);
            }
            $detectedMime = $detectedImageMime;
        }

        // Canonicalize OOXML MIME types when finfo reports generic zip
        $storedMime = $this->canonicalMimeType($extension, $detectedMime);

        $storedName = Str::uuid()->toString() . '.' . $extension;
        $directory = "task-attachments/{$user->id}/{$todo->id}";
        $filePath = $directory . '/' . $storedName;

        $disk = Storage::disk(self::DISK);
        $stream = @fopen($realPath, 'rb');
        if ($stream === false) {
            throw ValidationException::withMessages([
                $errorKey => "File \"{$originalName}\" could not be read.",
            ]);
        }

        try {
            $written = $disk->put($filePath, $stream);
        } finally {
            if (is_resource($stream)) {
                fclose($stream);
            }
        }

        if (!$written) {
            throw ValidationException::withMessages([
                $errorKey => "Failed to store \"{$originalName}\".",
            ]);
        }

        try {
            return DB::transaction(function () use (
                $user,
                $todo,
                $originalName,
                $storedName,
                $filePath,
                $storedMime,
                $extension,
                $sizeBytes,
                $errorKey
            ) {
                // Serialize per-user quota checks and per-task file-count checks atomically.
                User::query()->lockForUpdate()->findOrFail($user->id);
                $lockedTodo = Todo::query()
                    ->where('id', $todo->id)
                    ->where('user_id', $user->id)
                    ->lockForUpdate()
                    ->firstOrFail();

                if ($lockedTodo->attachments()->count() >= self::MAX_FILES_PER_TODO) {
                    throw ValidationException::withMessages([
                        $errorKey => 'This task has reached the maximum limit of ' . self::MAX_FILES_PER_TODO . ' attachments.',
                    ]);
                }

                $usedBytes = (int) TaskAttachment::query()
                    ->where('user_id', $user->id)
                    ->sum('size_bytes');
                if (($usedBytes + $sizeBytes) > self::MAX_USER_STORAGE_BYTES) {
                    throw ValidationException::withMessages([
                        $errorKey => 'Uploading this file would exceed your 250 MB attachment storage quota.',
                    ]);
                }

                return TaskAttachment::create([
                    'todo_id' => $lockedTodo->id,
                    'user_id' => $user->id,
                    'original_name' => $originalName,
                    'stored_name' => $storedName,
                    'disk' => self::DISK,
                    'file_path' => $filePath,
                    'mime_type' => $storedMime,
                    'extension' => $extension,
                    'size_bytes' => $sizeBytes,
                ]);
            });
        } catch (Throwable $e) {
            // Avoid orphaned physical files if quota check or database insert fails
            try {
                $disk->delete($filePath);
            } catch (Throwable) {
                // Ignore cleanup failure when rethrowing original error
            }
            throw $e;
        }
    }

    /**
     * Detect actual MIME type directly from file bytes using finfo.
     */
    public function detectRealMimeType(string $realPath): ?string
    {
        $finfo = finfo_open(FILEINFO_MIME_TYPE);
        if ($finfo === false) {
            return null;
        }

        try {
            $mime = finfo_file($finfo, $realPath);
            return is_string($mime) && $mime !== '' ? $mime : null;
        } finally {
            finfo_close($finfo);
        }
    }

    /**
     * Remove a single attachment's physical file and database record safely.
     */
    public function deleteAttachment(TaskAttachment $attachment): void
    {
        $diskName = $attachment->disk ?: self::DISK;
        $filePath = $attachment->file_path;

        // Delete DB record first inside caller context so missing files never leave stale rows.
        $attachment->delete();

        $this->deleteStoredFiles([
            ['disk' => $diskName, 'file_path' => $filePath],
        ]);
    }

    /**
     * Capture storage metadata for attachments belonging to the given Todo IDs.
     *
     * @param array<int, int> $todoIds
     * @return list<array{disk: string, file_path: string}>
     */
    public function collectStoredFilesForTodoIds(array $todoIds): array
    {
        if (empty($todoIds)) {
            return [];
        }

        return TaskAttachment::query()
            ->whereIn('todo_id', $todoIds)
            ->get(['disk', 'file_path'])
            ->map(fn (TaskAttachment $item) => [
                'disk' => $item->disk ?: self::DISK,
                'file_path' => (string) $item->file_path,
            ])
            ->values()
            ->all();
    }

    /**
     * Safely delete physical attachment files after DB deletion has committed.
     *
     * @param list<array{disk: string, file_path: string}> $files
     */
    public function deleteStoredFiles(array $files): void
    {
        $directoriesToPrune = [];

        foreach ($files as $entry) {
            $diskName = $entry['disk'] ?? self::DISK;
            $filePath = $entry['file_path'] ?? '';

            if ($filePath === '') {
                continue;
            }

            try {
                $disk = Storage::disk($diskName);
                if ($disk->exists($filePath)) {
                    $disk->delete($filePath);
                }

                $dir = dirname($filePath);
                if ($dir !== '.' && $dir !== '/' && str_starts_with($dir, 'task-attachments/')) {
                    $directoriesToPrune[$diskName . '|' . $dir] = [$diskName, $dir];
                }
            } catch (Throwable) {
                // Missing or inaccessible files must not crash cleanup.
            }
        }

        foreach ($directoriesToPrune as [$diskName, $dir]) {
            try {
                $disk = Storage::disk($diskName);
                if (
                    $disk->directoryExists($dir) &&
                    count($disk->files($dir)) === 0 &&
                    count($disk->directories($dir)) === 0
                ) {
                    $disk->deleteDirectory($dir);
                }
            } catch (Throwable) {
                // Ignore empty-directory pruning errors.
            }
        }
    }

    public function sanitizeOriginalName(string $name): string
    {
        $base = basename(str_replace('\\', '/', $name));
        $cleaned = preg_replace('/[\x00-\x1F\x7F]+/u', '', $base) ?? '';
        $cleaned = trim($cleaned);

        if ($cleaned === '' || $cleaned === '.' || $cleaned === '..') {
            return 'attachment';
        }

        if (mb_strlen($cleaned) > 255) {
            $ext = pathinfo($cleaned, PATHINFO_EXTENSION);
            $stem = pathinfo($cleaned, PATHINFO_FILENAME);
            $suffix = $ext !== '' ? '.' . mb_substr($ext, 0, 15) : '';
            $cleaned = mb_substr($stem, 0, 255 - mb_strlen($suffix)) . $suffix;
        }

        return $cleaned;
    }

    private function canonicalMimeType(string $extension, string $detectedMime): string
    {
        if (in_array($detectedMime, ['application/zip', 'application/x-zip-compressed'], true)) {
            return match ($extension) {
                'docx' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'pptx' => 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
                default => $detectedMime,
            };
        }

        if ($extension === 'csv' && $detectedMime === 'text/plain') {
            return 'text/csv';
        }

        return $detectedMime;
    }

    /**
     * Validate that an OOXML file (.docx, .xlsx, .pptx) is a valid package archive.
     *
     * @throws ValidationException
     */
    private function assertValidOoxmlArchive(
        string $realPath,
        string $extension,
        string $originalName,
        string $errorKey
    ): void {
        if (!class_exists(ZipArchive::class)) {
            throw ValidationException::withMessages([
                $errorKey => "File \"{$originalName}\" could not be verified as a valid .{$extension} document.",
            ]);
        }

        $zip = new ZipArchive();
        $openResult = $zip->open($realPath);
        if ($openResult !== true) {
            throw ValidationException::withMessages([
                $errorKey => "File \"{$originalName}\" is not a valid .{$extension} archive.",
            ]);
        }

        try {
            $requiredEntry = match ($extension) {
                'docx' => 'word/document.xml',
                'xlsx' => 'xl/workbook.xml',
                'pptx' => 'ppt/presentation.xml',
                default => null,
            };

            if (
                $zip->locateName('[Content_Types].xml') === false ||
                ($requiredEntry !== null && $zip->locateName($requiredEntry) === false)
            ) {
                throw ValidationException::withMessages([
                    $errorKey => "File \"{$originalName}\" content does not match its .{$extension} document format.",
                ]);
            }
        } finally {
            $zip->close();
        }
    }
}
