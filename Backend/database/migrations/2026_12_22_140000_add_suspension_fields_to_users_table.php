<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->string('status', 20)->default('active')->index();
            $table->timestamp('suspended_at')->nullable()->index();
            $table->foreignId('suspended_by')
                ->nullable()
                ->constrained('users')
                ->nullOnDelete();
            $table->text('suspension_reason')->nullable();
            $table->timestamp('restored_at')->nullable();
        });

        // SQLite table rebuilds on FK addition strip partial-index WHERE predicates; restore it cleanly.
        if (DB::getDriverName() === 'sqlite') {
            DB::statement('DROP INDEX IF EXISTS users_single_super_admin_unique');
            DB::statement("CREATE UNIQUE INDEX users_single_super_admin_unique ON users (role) WHERE role = 'super_admin'");
        }
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropConstrainedForeignId('suspended_by');
            $table->dropIndex(['status']);
            $table->dropIndex(['suspended_at']);
            $table->dropColumn([
                'status',
                'suspended_at',
                'suspension_reason',
                'restored_at',
            ]);
        });

        // SQLite table rebuilds on column drops also strip partial-index WHERE predicates; restore it cleanly.
        if (DB::getDriverName() === 'sqlite') {
            DB::statement('DROP INDEX IF EXISTS users_single_super_admin_unique');
            DB::statement("CREATE UNIQUE INDEX users_single_super_admin_unique ON users (role) WHERE role = 'super_admin'");
        }
    }
};
