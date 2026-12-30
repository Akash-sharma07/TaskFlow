<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('focus_sessions', function (Blueprint $table) {
            $table->id();

            $table->foreignId('user_id')
                ->constrained()
                ->cascadeOnDelete();

            $table->foreignId('todo_id')
                ->nullable()
                ->constrained('todos')
                ->nullOnDelete();

            // focus, short_break, long_break
            $table->string('session_type', 30);

            $table->unsignedInteger('planned_duration_seconds');
            $table->unsignedInteger('accumulated_seconds')->default(0);
            $table->unsignedInteger('actual_focused_seconds')->default(0);

            $table->timestamp('started_at');
            $table->timestamp('last_resumed_at')->nullable();
            $table->timestamp('paused_at')->nullable();
            $table->timestamp('ended_at')->nullable();

            // running, paused, completed, interrupted, cancelled
            $table->string('status', 30);
            $table->unsignedTinyInteger('cycle_position')->default(1);

            $table->timestamps();

            $table->index(['user_id', 'started_at']);
            $table->index(['user_id', 'status']);
            $table->index(['todo_id', 'status']);
        });

        // Enforce at most one active (running or paused) session per user at DB level.
        DB::statement(
            "CREATE UNIQUE INDEX focus_sessions_one_active_per_user ON focus_sessions (user_id) WHERE status IN ('running', 'paused')"
        );
    }

    public function down(): void
    {
        DB::statement('DROP INDEX IF EXISTS focus_sessions_one_active_per_user');
        Schema::dropIfExists('focus_sessions');
    }
};
