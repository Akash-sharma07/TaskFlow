<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('contact_messages', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('category', 40);
            $table->string('subject', 150);
            $table->text('message');
            $table->string('status', 30)->default('new');
            $table->timestamps();

            $table->index(['user_id', 'created_at'], 'contact_messages_user_created_idx');
            $table->index(['category', 'created_at'], 'contact_messages_category_created_idx');
            $table->index(['status', 'created_at'], 'contact_messages_status_created_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('contact_messages');
    }
};

