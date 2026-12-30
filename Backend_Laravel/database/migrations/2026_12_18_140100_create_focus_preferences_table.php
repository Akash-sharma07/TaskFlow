<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('focus_preferences', function (Blueprint $table) {
            $table->id();

            $table->foreignId('user_id')
                ->unique()
                ->constrained()
                ->cascadeOnDelete();

            $table->unsignedSmallInteger('focus_duration_minutes')->default(25);
            $table->unsignedSmallInteger('short_break_minutes')->default(5);
            $table->unsignedSmallInteger('long_break_minutes')->default(15);
            $table->unsignedSmallInteger('daily_goal_minutes')->default(120);
            $table->unsignedTinyInteger('completed_focus_in_cycle')->default(0);

            $table->boolean('sound_enabled')->default(true);
            $table->boolean('reminder_enabled')->default(false);
            $table->string('reminder_time', 5)->default('09:00');

            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('focus_preferences');
    }
};
