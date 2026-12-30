<?php

namespace App\Http\Controllers;

use App\Models\TaskAttachment;
use App\Services\SystemModuleMonitorService;
use App\Services\TaskAttachmentService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;
use Throwable;

class TaskAttachmentController extends Controller
{
    public function __construct(private readonly TaskAttachmentService $attachmentService)
    {
    }

    // GET: List all attachments for a task owned by the authenticated user
    public function index(Request $request, int $todoId)
    {
        $todo = $request->user()
            ->todos()
            ->findOrFail($todoId);

        $attachments = $todo->attachments()
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->get();

        return response()->json([
            'attachments' => $attachments,
            'count' => $attachments->count(),
        ]);
    }

    // POST: Upload one or more attachments to a task owned by the authenticated user
    public function store(Request $request, int $todoId)
    {
        $todo = $request->user()
            ->todos()
            ->findOrFail($todoId);

        $validated = $request->validate([
            'files' => 'required|array|min:1|max:20',
            'files.*' => 'required|file|max:10240',
        ]);

        $uploadedFiles = $validated['files'];
        $created = [];
        $user = $request->user();

        try {
            foreach ($uploadedFiles as $index => $file) {
                $created[] = $this->attachmentService->storeUploadedFile(
                    $user,
                    $todo,
                    $file,
                    "files.{$index}"
                );
            }
        } catch (ValidationException $e) {
            // Roll back files uploaded earlier in the same batch so invalid uploads are not partially applied.
            foreach ($created as $item) {
                $this->attachmentService->deleteAttachment($item);
            }
            throw $e;
        } catch (Throwable $e) {
            foreach ($created as $item) {
                $this->attachmentService->deleteAttachment($item);
            }
            throw $e;
        }

        $totalCount = $todo->attachments()->count();
        $label = count($created) === 1 ? '1 attachment' : count($created) . ' attachments';

        return response()->json([
            'message' => "{$label} uploaded successfully.",
            'attachments' => $created,
            'count' => $totalCount,
        ], 201);
    }

    // GET: Download an attachment belonging to the authenticated user
    public function download(Request $request, int $attachmentId)
    {
        $attachment = $this->findOwnedAttachment($request, $attachmentId);
        $diskName = $attachment->disk ?: TaskAttachmentService::DISK;
        $disk = Storage::disk($diskName);

        if (!$disk->exists($attachment->file_path)) {
            app(SystemModuleMonitorService::class)->recordFailure(
                'attachments',
                'A stored task attachment file was missing from storage.'
            );

            return response()->json([
                'message' => 'The requested attachment file could not be found.',
            ], 404);
        }

        $headers = [
            'Content-Type' => $attachment->mime_type ?: 'application/octet-stream',
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, max-age=0, must-revalidate',
        ];
        if ($attachment->size_bytes > 0) {
            $headers['Content-Length'] = (string) $attachment->size_bytes;
        }

        return $disk->download(
            $attachment->file_path,
            $attachment->original_name,
            $headers
        );
    }

    // GET: Stream an image or PDF inline for in-app preview
    public function preview(Request $request, int $attachmentId)
    {
        $attachment = $this->findOwnedAttachment($request, $attachmentId);

        if (!$attachment->is_previewable) {
            return response()->json([
                'message' => 'Preview is only supported for PDF and image files (JPG, JPEG, PNG, WebP).',
            ], 415);
        }

        $diskName = $attachment->disk ?: TaskAttachmentService::DISK;
        $disk = Storage::disk($diskName);

        if (!$disk->exists($attachment->file_path)) {
            app(SystemModuleMonitorService::class)->recordFailure(
                'attachments',
                'A stored task attachment file was missing from storage.'
            );

            return response()->json([
                'message' => 'The requested attachment file could not be found.',
            ], 404);
        }

        $safeFileName = str_replace(['"', "\r", "\n"], '', $attachment->original_name);
        $mimeType = $this->resolvePreviewMimeType($attachment);
        $headers = [
            'Content-Type' => $mimeType,
            'Content-Disposition' => 'inline; filename="' . $safeFileName . '"',
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, max-age=0, must-revalidate',
        ];

        try {
            $size = $disk->size($attachment->file_path);
            if (is_int($size) && $size > 0) {
                $headers['Content-Length'] = (string) $size;
            }
        } catch (Throwable) {
            // Optional header
        }

        // Use local file response when available so browsers/Axios receive exact byte length & clean headers.
        if (config("filesystems.disks.{$diskName}.driver") === 'local') {
            $absolutePath = $disk->path($attachment->file_path);
            if (is_file($absolutePath) && is_readable($absolutePath)) {
                return response()->file($absolutePath, $headers)->setPrivate();
            }
        }

        return $disk->response(
            $attachment->file_path,
            $safeFileName,
            $headers
        );
    }

    private function resolvePreviewMimeType(TaskAttachment $attachment): string
    {
        $ext = strtolower((string) $attachment->extension);
        $fallback = match ($ext) {
            'jpg', 'jpeg' => 'image/jpeg',
            'png' => 'image/png',
            'webp' => 'image/webp',
            'pdf' => 'application/pdf',
            default => 'application/octet-stream',
        };

        $stored = strtolower((string) ($attachment->mime_type ?? ''));
        if ($stored !== '' && $stored !== 'application/octet-stream') {
            return $stored;
        }

        return $fallback;
    }

    // DELETE: Permanently remove an individual attachment
    public function destroy(Request $request, int $attachmentId)
    {
        $attachment = $this->findOwnedAttachment($request, $attachmentId);
        $todoId = $attachment->todo_id;

        $this->attachmentService->deleteAttachment($attachment);

        $remainingCount = TaskAttachment::query()
            ->where('todo_id', $todoId)
            ->where('user_id', $request->user()->id)
            ->count();

        return response()->json([
            'message' => 'Attachment removed successfully.',
            'deleted_id' => $attachmentId,
            'count' => $remainingCount,
        ]);
    }

    private function findOwnedAttachment(Request $request, int $attachmentId): TaskAttachment
    {
        return TaskAttachment::query()
            ->where('user_id', $request->user()->id)
            ->whereHas('todo', function ($query) use ($request) {
                $query->where('user_id', $request->user()->id)
                    ->whereNull('deleted_at');
            })
            ->findOrFail($attachmentId);
    }
}
