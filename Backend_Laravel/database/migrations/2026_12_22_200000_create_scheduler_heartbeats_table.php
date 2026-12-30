<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('scheduler_heartbeats', function (Blueprint $table) {
            $table->id();
            $table->string('command_name', 120)->unique();
            $table->string('display_name', 120);
            $table->unsignedInteger('expected_interval_minutes')->default(1);
            $table->timestamp('last_started_at')->nullable();
            $table->timestamp('last_finished_at')->nullable();
            $table->timestamp('last_success_at')->nullable();
            $table->timestamp('last_failure_at')->nullable();
            $table->unsignedInteger('last_duration_ms')->nullable();
            $table->string('last_status', 30)->default('never_ran')->index();
            $table->string('sanitized_error', 300)->nullable();
            $table->unsignedBigInteger('run_count')->default(0);
            $table->unsignedBigInteger('failure_count')->default(0);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('scheduler_heartbeats');
    }
};
