<?php

use Carbon\Carbon;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('application_error_daily_counts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('error_log_id')
                ->constrained('application_error_logs')
                ->cascadeOnDelete();
            $table->date('bucket_date')->index();
            $table->unsignedInteger('occurrence_count')->default(0);
            $table->timestamps();

            $table->unique(['error_log_id', 'bucket_date'], 'app_error_daily_unique');
        });

        // Safely backfill existing error rows without attributing lifetime counts of old multi-day errors to today.
        $timezone = config('app.timezone', 'Asia/Kolkata');
        $now = Carbon::now($timezone);

        DB::table('application_error_logs')
            ->orderBy('id')
            ->chunkById(200, function ($rows) use ($timezone, $now) {
                foreach ($rows as $row) {
                    $occurrences = max(1, (int) $row->occurrence_count);
                    $lastDate = $row->last_seen_at
                        ? Carbon::parse($row->last_seen_at, $timezone)->toDateString()
                        : $now->toDateString();
                    $firstDate = $row->first_seen_at
                        ? Carbon::parse($row->first_seen_at, $timezone)->toDateString()
                        : $lastDate;

                    if ($firstDate === $lastDate) {
                        DB::table('application_error_daily_counts')->insertOrIgnore([
                            'error_log_id' => $row->id,
                            'bucket_date' => $lastDate,
                            'occurrence_count' => $occurrences,
                            'created_at' => $now,
                            'updated_at' => $now,
                        ]);
                        continue;
                    }

                    DB::table('application_error_daily_counts')->insertOrIgnore([
                        'error_log_id' => $row->id,
                        'bucket_date' => $firstDate,
                        'occurrence_count' => max(1, $occurrences - 1),
                        'created_at' => $now,
                        'updated_at' => $now,
                    ]);
                    DB::table('application_error_daily_counts')->insertOrIgnore([
                        'error_log_id' => $row->id,
                        'bucket_date' => $lastDate,
                        'occurrence_count' => 1,
                        'created_at' => $now,
                        'updated_at' => $now,
                    ]);
                }
            });
    }

    public function down(): void
    {
        Schema::dropIfExists('application_error_daily_counts');
    }
};
