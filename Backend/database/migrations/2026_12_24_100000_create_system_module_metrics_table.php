<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('system_module_metrics', function (Blueprint $table) {
            $table->id();
            $table->string('module_key', 60)->index();
            $table->date('metric_date');
            $table->unsignedBigInteger('attempt_count')->default(0);
            $table->unsignedBigInteger('success_count')->default(0);
            $table->unsignedBigInteger('system_error_count')->default(0);
            $table->timestamp('last_attempt_at')->nullable();
            $table->timestamp('last_success_at')->nullable();
            $table->timestamp('last_error_at')->nullable();
            $table->string('last_friendly_error', 300)->nullable();
            $table->timestamps();

            $table->unique(['module_key', 'metric_date'], 'system_module_metrics_key_date_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('system_module_metrics');
    }
};
