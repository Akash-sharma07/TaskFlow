<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('admin_audit_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('actor_user_id')
                ->nullable()
                ->constrained('users')
                ->nullOnDelete();
            $table->foreignId('target_user_id')
                ->nullable()
                ->constrained('users')
                ->nullOnDelete();
            $table->string('action', 40);
            $table->jsonb('metadata')->nullable();
            $table->timestamps();

            $table->index(['target_user_id', 'created_at'], 'admin_audit_target_created_idx');
            $table->index(['actor_user_id', 'created_at'], 'admin_audit_actor_created_idx');
            $table->index(['action', 'created_at'], 'admin_audit_action_created_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('admin_audit_logs');
    }
};
