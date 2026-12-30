<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('security_logs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')
                ->nullable()
                ->constrained('users')
                ->nullOnDelete();
            $table->string('email', 255)->nullable()->index();
            $table->string('event_type', 60)->index();
            $table->string('category', 30)->index();
            $table->string('status', 20)->index();
            $table->string('severity', 20)->default('low')->index();
            $table->string('ip_address', 45)->nullable()->index();
            $table->text('user_agent')->nullable();
            $table->string('device_info', 120)->nullable();
            $table->json('metadata')->nullable();
            $table->timestamps();

            $table->index(['user_id', 'created_at'], 'security_logs_user_created_idx');
            $table->index(['category', 'created_at'], 'security_logs_category_created_idx');
            $table->index(['event_type', 'created_at'], 'security_logs_event_created_idx');
            $table->index(['ip_address', 'created_at'], 'security_logs_ip_created_idx');
            $table->index(['severity', 'created_at'], 'security_logs_severity_created_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('security_logs');
    }
};
