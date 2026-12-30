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
            $table->string('role', 30)->default('user')->after('email');
            $table->timestamp('role_assigned_at')->nullable()->after('role');
            $table->index(['role', 'created_at'], 'users_role_created_idx');
        });

        // Database-enforced constraint: at most ONE super_admin row can ever exist.
        DB::statement("CREATE UNIQUE INDEX users_single_super_admin_unique ON users (role) WHERE role = 'super_admin'");

        // PostgreSQL trigger safeguarding the permanent Super Admin from deletion or role downgrade.
        if (DB::getDriverName() === 'pgsql') {
            DB::unprepared(<<<'SQL'
                CREATE OR REPLACE FUNCTION prevent_super_admin_removal()
                RETURNS TRIGGER AS $$
                BEGIN
                    IF TG_OP = 'DELETE' AND OLD.role = 'super_admin' THEN
                        RAISE EXCEPTION 'The Super Admin account is permanently protected and cannot be deleted.';
                    END IF;

                    IF TG_OP = 'UPDATE' AND OLD.role = 'super_admin' AND NEW.role IS DISTINCT FROM 'super_admin' THEN
                        RAISE EXCEPTION 'The Super Admin role is permanent and cannot be downgraded.';
                    END IF;

                    IF TG_OP = 'DELETE' THEN
                        RETURN OLD;
                    END IF;

                    RETURN NEW;
                END;
                $$ LANGUAGE plpgsql;

                CREATE TRIGGER trg_prevent_super_admin_removal
                BEFORE UPDATE OR DELETE ON users
                FOR EACH ROW
                EXECUTE FUNCTION prevent_super_admin_removal();
            SQL);
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::unprepared('DROP TRIGGER IF EXISTS trg_prevent_super_admin_removal ON users;');
            DB::unprepared('DROP FUNCTION IF EXISTS prevent_super_admin_removal();');
        }

        DB::statement('DROP INDEX IF EXISTS users_single_super_admin_unique');

        Schema::table('users', function (Blueprint $table) {
            $table->dropIndex('users_role_created_idx');
            $table->dropColumn(['role', 'role_assigned_at']);
        });
    }
};
