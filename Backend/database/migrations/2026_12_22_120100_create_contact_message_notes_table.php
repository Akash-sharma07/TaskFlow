<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('contact_message_notes', function (Blueprint $table) {
            $table->id();
            $table->foreignId('contact_message_id')
                ->constrained('contact_messages')
                ->cascadeOnDelete();
            $table->foreignId('admin_user_id')
                ->nullable()
                ->constrained('users')
                ->nullOnDelete();
            $table->text('note');
            $table->timestamps();

            $table->index(['contact_message_id', 'created_at'], 'contact_message_notes_msg_created_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('contact_message_notes');
    }
};
