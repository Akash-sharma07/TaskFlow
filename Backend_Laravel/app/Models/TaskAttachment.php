<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class TaskAttachment extends Model
{
    public const PREVIEWABLE_IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp'];
    public const PREVIEWABLE_PDF_EXTENSIONS = ['pdf'];

    protected $fillable = [
        'todo_id',
        'user_id',
        'original_name',
        'stored_name',
        'disk',
        'file_path',
        'mime_type',
        'extension',
        'size_bytes',
    ];

    protected $hidden = [
        'stored_name',
        'disk',
        'file_path',
    ];

    protected $appends = [
        'is_previewable',
        'preview_type',
    ];

    protected function casts(): array
    {
        return [
            'todo_id' => 'integer',
            'user_id' => 'integer',
            'size_bytes' => 'integer',
        ];
    }

    public function todo(): BelongsTo
    {
        return $this->belongsTo(Todo::class)->withTrashed();
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function getPreviewTypeAttribute(): ?string
    {
        $ext = strtolower((string) $this->extension);

        if (in_array($ext, self::PREVIEWABLE_IMAGE_EXTENSIONS, true)) {
            return 'image';
        }

        if (in_array($ext, self::PREVIEWABLE_PDF_EXTENSIONS, true)) {
            return 'pdf';
        }

        return null;
    }

    public function getIsPreviewableAttribute(): bool
    {
        return $this->preview_type !== null;
    }
}
