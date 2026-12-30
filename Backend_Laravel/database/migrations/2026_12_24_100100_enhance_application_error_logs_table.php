<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('application_error_logs', function (Blueprint $table) {
            $table->string('module_key', 60)->nullable()->index();
            $table->string('friendly_title', 180)->nullable();
            $table->string('user_impact', 300)->nullable();
            $table->string('suggested_action', 300)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('application_error_logs', function (Blueprint $table) {
            $table->dropIndex(['module_key']);
            $table->dropColumn([
                'module_key',
                'friendly_title',
                'user_impact',
                'suggested_action',
            ]);
        });
    }
};
