
<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('recurring_tasks', function (Blueprint $table) {
            $table->id();

            $table->foreignId('user_id')
                ->constrained()
                ->cascadeOnDelete();

            // Task details
            $table->string('title');
            $table->text('description')->nullable();
            $table->string('priority')->nullable();
            $table->string('category')->nullable();
            $table->time('reminder_time')->nullable();

            // Recurrence configuration
            $table->string('frequency'); // daily, weekly, monthly
            $table->unsignedSmallInteger('repeat_interval')->default(1);

            // Weekdays: 0 = Sunday, 1 = Monday ... 6 = Saturday
            $table->json('days_of_week')->nullable();

            $table->date('start_date');
            $table->date('end_date')->nullable();

            $table->boolean('is_active')->default(true);

            $table->timestamps();

            $table->index(['user_id', 'is_active']);
        });

        Schema::table('todos', function (Blueprint $table) {
            $table->foreignId('recurring_task_id')
                ->nullable()
                ->constrained('recurring_tasks')
                ->nullOnDelete();

            // Identifies which scheduled occurrence this todo represents.
            $table->date('occurrence_date')->nullable();

            // Prevent duplicate occurrences for the same schedule and date.
            $table->unique(
                ['recurring_task_id', 'occurrence_date'],
                'todos_recurring_occurrence_unique'
            );
        });
    }

    public function down(): void
    {
        Schema::table('todos', function (Blueprint $table) {
            $table->dropUnique('todos_recurring_occurrence_unique');
            $table->dropForeign(['recurring_task_id']);
            $table->dropColumn([
                'recurring_task_id',
                'occurrence_date',
            ]);
        });

        Schema::dropIfExists('recurring_tasks');
    }
};
