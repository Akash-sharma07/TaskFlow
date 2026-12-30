<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('notifications', function (Blueprint $table) {
            $table->timestamp('seen_at')->nullable()->after('read_at');
            $table->index(['user_id', 'seen_at', 'created_at'], 'notifications_user_seen_created_idx');
        });

        // Backfill existing notifications as seen without altering read_at or deleting history.
        DB::table('notifications')
            ->whereNull('seen_at')
            ->update([
                'seen_at' => DB::raw('COALESCE(read_at, created_at, CURRENT_TIMESTAMP)'),
            ]);
    }

    public function down(): void
    {
        Schema::table('notifications', function (Blueprint $table) {
            $table->dropIndex('notifications_user_seen_created_idx');
            $table->dropColumn('seen_at');
        });
    }
};
