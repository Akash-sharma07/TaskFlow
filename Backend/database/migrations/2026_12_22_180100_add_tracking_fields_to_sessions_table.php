<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('sessions', function (Blueprint $table) {
            $table->string('public_id', 36)->nullable()->unique();
            $table->timestamp('created_at')->nullable();
        });

        // Backfill opaque non-secret public identifiers for any existing sessions
        $existingIds = DB::table('sessions')
            ->whereNull('public_id')
            ->pluck('id');

        foreach ($existingIds as $sessionId) {
            DB::table('sessions')
                ->where('id', $sessionId)
                ->update(['public_id' => (string) Str::uuid()]);
        }
    }

    public function down(): void
    {
        Schema::table('sessions', function (Blueprint $table) {
            $table->dropUnique(['public_id']);
            $table->dropColumn(['public_id', 'created_at']);
        });
    }
};
