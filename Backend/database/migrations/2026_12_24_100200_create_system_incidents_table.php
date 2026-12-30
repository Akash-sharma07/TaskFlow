<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('system_incidents', function (Blueprint $table) {
            $table->id();
            $table->string('component_key', 80);
            $table->string('component_type', 30);
            $table->string('component_name', 120);
            $table->string('title', 180);
            $table->string('severity', 20)->default('warning')->index();
            $table->string('status', 20)->default('ongoing')->index();
            $table->string('previous_status', 30);
            $table->string('triggered_status', 30);
            $table->string('user_impact', 300)->nullable();
            $table->string('resolution_summary', 300)->nullable();
            $table->timestamp('started_at')->index();
            $table->timestamp('resolved_at')->nullable();
            $table->timestamps();

            $table->index(['component_key', 'status'], 'system_incidents_key_status_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('system_incidents');
    }
};
