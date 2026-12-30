<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

return new class extends Migration
{
    public function up(): void
    {
        $duplicateGroups = DB::table('users')
            ->selectRaw('LOWER(TRIM(email)) as normalized_email, COUNT(*) as total')
            ->groupByRaw('LOWER(TRIM(email))')
            ->havingRaw('COUNT(*) > 1')
            ->pluck('normalized_email')
            ->all();

        $duplicateLookup = array_fill_keys($duplicateGroups, true);

        if (!empty($duplicateGroups)) {
            Log::warning('Skipped case-insensitive email uniqueness index due to existing conflicting emails.', [
                'conflict_count' => count($duplicateGroups),
            ]);
        }

        // Safely lowercase all non-conflicting legacy email rows without breaking existing accounts.
        DB::table('users')
            ->orderBy('id')
            ->chunkById(200, function ($users) use ($duplicateLookup) {
                foreach ($users as $user) {
                    $original = (string) $user->email;
                    $normalized = mb_strtolower(trim($original));

                    if ($normalized === '' || $normalized === $original) {
                        continue;
                    }

                    if (isset($duplicateLookup[$normalized])) {
                        continue;
                    }

                    DB::table('users')
                        ->where('id', $user->id)
                        ->update(['email' => $normalized]);
                }
            });

        if (empty($duplicateGroups) && DB::getDriverName() === 'pgsql') {
            DB::statement('CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_unique ON users (LOWER(email))');
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('DROP INDEX IF EXISTS users_email_lower_unique');
        }
    }
};
