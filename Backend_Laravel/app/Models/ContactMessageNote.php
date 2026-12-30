<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ContactMessageNote extends Model
{
    protected $fillable = [
        'note',
    ];

    protected function casts(): array
    {
        return [
            'contact_message_id' => 'integer',
            'admin_user_id' => 'integer',
        ];
    }

    public function contactMessage(): BelongsTo
    {
        return $this->belongsTo(ContactMessage::class);
    }

    public function adminUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'admin_user_id');
    }
}
