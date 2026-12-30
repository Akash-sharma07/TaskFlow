<?php

namespace Tests\Feature;

use App\Models\TaskAttachment;
use App\Models\Todo;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;
use ZipArchive;

class TaskAttachmentTest extends TestCase
{
    use RefreshDatabase;

    private function createUserAndTodo(string $email = 'owner@example.com'): array
    {
        $user = User::factory()->create(['email' => $email]);
        $todo = $user->todos()->create([
            'title' => 'Attachment Test Task',
            'priority' => 'medium',
        ]);

        return [$user, $todo];
    }

    private function fakeZipDoc(string $filename): UploadedFile
    {
        $ext = strtolower((string) pathinfo($filename, PATHINFO_EXTENSION));
        $tmpPath = tempnam(sys_get_temp_dir(), 'tf_ooxml_');
        $zip = new ZipArchive();
        $zip->open($tmpPath, ZipArchive::OVERWRITE);
        $zip->addFromString('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>');
        if ($ext === 'docx') {
            $zip->addFromString('word/document.xml', '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>');
        } elseif ($ext === 'xlsx') {
            $zip->addFromString('xl/workbook.xml', '<?xml version="1.0"?><workbook/>');
        } elseif ($ext === 'pptx') {
            $zip->addFromString('ppt/presentation.xml', '<?xml version="1.0"?><presentation/>');
        }
        $zip->close();

        $content = (string) file_get_contents($tmpPath);
        @unlink($tmpPath);

        return UploadedFile::fake()->createWithContent($filename, $content);
    }

    public function test_user_can_upload_list_preview_download_and_delete_attachments(): void
    {
        Storage::fake('local');
        [$user, $todo] = $this->createUserAndTodo();

        $imageFile = UploadedFile::fake()->image('diagram.png', 100, 80);
        $docxFile = $this->fakeZipDoc('notes.docx');
        $txtFile = UploadedFile::fake()->createWithContent('summary.txt', 'Plain text notes for TaskFlow.');

        $uploadRes = $this->actingAs($user)
            ->postJson("/api/todos/{$todo->id}/attachments", [
                'files' => [$imageFile, $docxFile, $txtFile],
            ]);

        $uploadRes->assertCreated()
            ->assertJsonPath('count', 3)
            ->assertJsonCount(3, 'attachments');

        $attachments = $uploadRes->json('attachments');
        $this->assertArrayNotHasKey('file_path', $attachments[0]);
        $this->assertArrayNotHasKey('stored_name', $attachments[0]);
        $this->assertArrayNotHasKey('disk', $attachments[0]);

        // Todos index exposes attachments_count
        $todosRes = $this->actingAs($user)->getJson('/api/todos');
        $todosRes->assertOk()
            ->assertJsonPath('0.id', $todo->id)
            ->assertJsonPath('0.attachments_count', 3);

        // List endpoint returns all 3 files
        $listRes = $this->actingAs($user)->getJson("/api/todos/{$todo->id}/attachments");
        $listRes->assertOk()
            ->assertJsonPath('count', 3);

        $imageRecord = TaskAttachment::where('original_name', 'diagram.png')->firstOrFail();
        $docxRecord = TaskAttachment::where('original_name', 'notes.docx')->firstOrFail();

        $this->assertTrue(Storage::disk('local')->exists($imageRecord->file_path));
        $this->assertStringStartsWith("task-attachments/{$user->id}/{$todo->id}/", $imageRecord->file_path);

        // Preview image works inline with nosniff
        $previewRes = $this->actingAs($user)->get("/api/attachments/{$imageRecord->id}/preview");
        $previewRes->assertOk()
            ->assertHeader('X-Content-Type-Options', 'nosniff');

        // Preview non-previewable docx returns 415
        $this->actingAs($user)
            ->get("/api/attachments/{$docxRecord->id}/preview")
            ->assertStatus(415);

        // Download returns attachment with original filename
        $downloadRes = $this->actingAs($user)->get("/api/attachments/{$docxRecord->id}/download");
        $downloadRes->assertOk()
            ->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->assertStringContainsString(
            'notes.docx',
            (string) $downloadRes->headers->get('Content-Disposition')
        );

        // Delete removes both DB row and physical file
        $storedPath = $docxRecord->file_path;
        $this->actingAs($user)
            ->deleteJson("/api/attachments/{$docxRecord->id}")
            ->assertOk()
            ->assertJsonPath('count', 2);

        $this->assertDatabaseMissing('task_attachments', ['id' => $docxRecord->id]);
        $this->assertFalse(Storage::disk('local')->exists($storedPath));
    }

    public function test_invalid_mime_spoofed_extension_and_oversized_files_are_rejected(): void
    {
        Storage::fake('local');
        [$user, $todo] = $this->createUserAndTodo();

        $spoofedPng = UploadedFile::fake()->createWithContent('avatar.png', '<?php phpinfo(); ?>');
        $this->actingAs($user)
            ->postJson("/api/todos/{$todo->id}/attachments", [
                'files' => [$spoofedPng],
            ])
            ->assertStatus(422);

        $phpFile = UploadedFile::fake()->createWithContent('exploit.php', '<?php echo 1; ?>');
        $this->actingAs($user)
            ->postJson("/api/todos/{$todo->id}/attachments", [
                'files' => [$phpFile],
            ])
            ->assertStatus(422);

        $tooBig = UploadedFile::fake()->create('huge.pdf', 11000, 'application/pdf');
        $this->actingAs($user)
            ->postJson("/api/todos/{$todo->id}/attachments", [
                'files' => [$tooBig],
            ])
            ->assertStatus(422);

        $this->assertDatabaseCount('task_attachments', 0);
    }

    public function test_users_cannot_access_other_users_attachments(): void
    {
        Storage::fake('local');
        [$owner, $todo] = $this->createUserAndTodo('owner2@example.com');
        $other = User::factory()->create(['email' => 'intruder@example.com']);

        $uploadRes = $this->actingAs($owner)
            ->postJson("/api/todos/{$todo->id}/attachments", [
                'files' => [UploadedFile::fake()->image('secret.png', 40, 40)],
            ])
            ->assertCreated();

        $attachmentId = $uploadRes->json('attachments.0.id');

        $this->actingAs($other)->getJson("/api/todos/{$todo->id}/attachments")->assertNotFound();
        $this->actingAs($other)->get("/api/attachments/{$attachmentId}/download")->assertNotFound();
        $this->actingAs($other)->get("/api/attachments/{$attachmentId}/preview")->assertNotFound();
        $this->actingAs($other)->deleteJson("/api/attachments/{$attachmentId}")->assertNotFound();
    }

    public function test_unauthenticated_users_cannot_access_attachment_endpoints(): void
    {
        [$user, $todo] = $this->createUserAndTodo('guestcheck@example.com');

        $this->getJson("/api/todos/{$todo->id}/attachments")->assertUnauthorized();
        $this->postJson("/api/todos/{$todo->id}/attachments", [])->assertUnauthorized();
        $this->getJson('/api/attachments/1/download')->assertUnauthorized();
        $this->getJson('/api/attachments/1/preview')->assertUnauthorized();
        $this->deleteJson('/api/attachments/1')->assertUnauthorized();
    }

    public function test_trash_soft_delete_preserves_attachments_and_force_delete_cleans_physical_files(): void
    {
        Storage::fake('local');
        [$user, $todo] = $this->createUserAndTodo('trashcheck@example.com');

        $this->actingAs($user)
            ->postJson("/api/todos/{$todo->id}/attachments", [
                'files' => [UploadedFile::fake()->image('keepme.png', 50, 50)],
            ])
            ->assertCreated();

        $attachment = TaskAttachment::where('todo_id', $todo->id)->firstOrFail();
        $path = $attachment->file_path;

        // Soft delete keeps DB row & physical file
        $this->actingAs($user)->deleteJson("/api/todos/{$todo->id}")->assertOk();
        $this->assertTrue(Storage::disk('local')->exists($path));
        $this->assertDatabaseHas('task_attachments', ['id' => $attachment->id]);

        // Restore preserves attachments_count
        $this->actingAs($user)
            ->postJson("/api/trash/{$todo->id}/restore")
            ->assertOk()
            ->assertJsonPath('todo.attachments_count', 1);

        // Soft delete again, then force delete cleans physical file + DB row
        $this->actingAs($user)->deleteJson("/api/todos/{$todo->id}")->assertOk();
        $this->actingAs($user)->deleteJson("/api/trash/{$todo->id}")->assertOk();

        $this->assertDatabaseMissing('task_attachments', ['id' => $attachment->id]);
        $this->assertFalse(Storage::disk('local')->exists($path));
    }

    public function test_purge_expired_trash_command_deletes_physical_attachment_files(): void
    {
        Storage::fake('local');
        [$user, $todo] = $this->createUserAndTodo('purgecheck@example.com');

        $this->actingAs($user)
            ->postJson("/api/todos/{$todo->id}/attachments", [
                'files' => [UploadedFile::fake()->createWithContent('old.txt', 'expired content')],
            ])
            ->assertCreated();

        $attachment = TaskAttachment::where('todo_id', $todo->id)->firstOrFail();
        $path = $attachment->file_path;

        $todo->delete();
        Todo::onlyTrashed()->where('id', $todo->id)->update([
            'deleted_at' => now()->subDays(31),
        ]);

        $this->artisan('app:purge-expired-trash')->assertSuccessful();

        $this->assertDatabaseMissing('task_attachments', ['id' => $attachment->id]);
        $this->assertFalse(Storage::disk('local')->exists($path));
    }

    public function test_image_formats_can_be_previewed_inline_and_downloaded_without_leaking_storage_paths(): void
    {
        Storage::fake('local');
        [$user, $todo] = $this->createUserAndTodo('imgpreview@example.com');

        $jpg = UploadedFile::fake()->image('photo.jpg', 120, 90);
        $png = UploadedFile::fake()->image('diagram.png', 160, 120);

        // Build a minimal valid WebP binary using GD if supported; otherwise skip WebP sub-case cleanly.
        $files = [$jpg, $png];
        if (function_exists('imagewebp') && function_exists('imagecreatetruecolor')) {
            $img = imagecreatetruecolor(40, 40);
            $tmpWebp = tempnam(sys_get_temp_dir(), 'tfwebp');
            imagewebp($img, $tmpWebp);
            imagedestroy($img);
            $webpBytes = file_get_contents($tmpWebp);
            @unlink($tmpWebp);
            $files[] = UploadedFile::fake()->createWithContent('graphic.webp', $webpBytes);
        }

        $uploadRes = $this->actingAs($user)
            ->postJson("/api/todos/{$todo->id}/attachments", [
                'files' => $files,
            ])
            ->assertCreated();

        foreach ($uploadRes->json('attachments') as $attachment) {
            $this->assertTrue($attachment['is_previewable']);
            $this->assertSame('image', $attachment['preview_type']);
            $this->assertArrayNotHasKey('file_path', $attachment);
            $this->assertArrayNotHasKey('stored_name', $attachment);
            $this->assertArrayNotHasKey('disk', $attachment);
            $this->assertArrayNotHasKey('url', $attachment);

            $previewRes = $this->actingAs($user)
                ->get("/api/attachments/{$attachment['id']}/preview")
                ->assertOk();

            $this->assertStringStartsWith('inline;', (string) $previewRes->headers->get('Content-Disposition'));
            $this->assertStringStartsWith('image/', (string) $previewRes->headers->get('Content-Type'));
            $this->assertStringContainsString('private', (string) $previewRes->headers->get('Cache-Control'));
            $this->assertGreaterThan(0, (int) $previewRes->headers->get('Content-Length'));

            if ($previewRes->baseResponse instanceof \Symfony\Component\HttpFoundation\BinaryFileResponse) {
                ob_start();
                $previewRes->baseResponse->sendContent();
                $previewBytes = (string) ob_get_clean();
            } else {
                $previewBytes = (string) $previewRes->streamedContent();
            }

            $this->assertSame((int) $previewRes->headers->get('Content-Length'), strlen($previewBytes));

            $ext = strtolower((string) $attachment['extension']);
            if ($ext === 'jpg' || $ext === 'jpeg') {
                $this->assertStringStartsWith("\xFF\xD8\xFF", $previewBytes);
            } elseif ($ext === 'png') {
                $this->assertStringStartsWith("\x89PNG\r\n\x1A\n", $previewBytes);
            } elseif ($ext === 'webp') {
                $this->assertStringStartsWith('RIFF', $previewBytes);
            }

            $downloadRes = $this->actingAs($user)
                ->get("/api/attachments/{$attachment['id']}/download")
                ->assertOk();

            $this->assertStringStartsWith('attachment;', (string) $downloadRes->headers->get('Content-Disposition'));
            $this->assertGreaterThan(0, (int) $downloadRes->headers->get('Content-Length'));
        }
    }

    public function test_runtime_php_files_and_bootstrap_emit_no_leading_output_bytes(): void
    {
        foreach (['app', 'bootstrap', 'config', 'public', 'routes'] as $dir) {
            $iterator = new \RecursiveIteratorIterator(
                new \RecursiveDirectoryIterator(base_path($dir))
            );
            foreach ($iterator as $file) {
                if (!$file->isFile() || $file->getExtension() !== 'php') {
                    continue;
                }
                $contents = file_get_contents($file->getPathname());
                $this->assertNotFalse($contents, "Unable to read {$file->getPathname()}");
                $this->assertTrue(
                    str_starts_with($contents, '<?php'),
                    "Unexpected leading bytes before <?php in {$file->getPathname()}"
                );
            }
        }
    }

    public function test_deleted_or_missing_attachment_preview_returns_404(): void
    {
        Storage::fake('local');
        [$user, $todo] = $this->createUserAndTodo('deletedpreview@example.com');

        $uploadRes = $this->actingAs($user)
            ->postJson("/api/todos/{$todo->id}/attachments", [
                'files' => [UploadedFile::fake()->image('gone.png', 50, 50)],
            ])
            ->assertCreated();

        $attachmentId = $uploadRes->json('attachments.0.id');

        $this->actingAs($user)->deleteJson("/api/attachments/{$attachmentId}")->assertOk();
        $this->actingAs($user)->getJson("/api/attachments/{$attachmentId}/preview")->assertNotFound();
    }

    public function test_arbitrary_binary_disguised_as_doc_is_rejected_and_todo_attachment_cap_is_enforced(): void
    {
        Storage::fake('local');
        [$user, $todo] = $this->createUserAndTodo('mimecap@example.com');

        // Random binary bytes (detected as application/octet-stream by finfo) renamed to .doc must be rejected
        $fakeBinaryDoc = UploadedFile::fake()->createWithContent('payload.doc', random_bytes(64));
        $this->actingAs($user)
            ->postJson("/api/todos/{$todo->id}/attachments", [
                'files' => [$fakeBinaryDoc],
            ])
            ->assertStatus(422);

        // Pre-populate MAX_FILES_PER_TODO DB records to verify per-task attachment cap
        for ($i = 0; $i < \App\Services\TaskAttachmentService::MAX_FILES_PER_TODO; $i++) {
            TaskAttachment::create([
                'todo_id' => $todo->id,
                'user_id' => $user->id,
                'original_name' => "doc{$i}.txt",
                'stored_name' => "doc{$i}.txt",
                'disk' => 'local',
                'file_path' => "task-attachments/{$user->id}/{$todo->id}/doc{$i}.txt",
                'mime_type' => 'text/plain',
                'extension' => 'txt',
                'size_bytes' => 10,
            ]);
        }

        $extraTxt = UploadedFile::fake()->createWithContent('extra.txt', 'hello');
        $this->actingAs($user)
            ->postJson("/api/todos/{$todo->id}/attachments", [
                'files' => [$extraTxt],
            ])
            ->assertStatus(422);
    }
}

