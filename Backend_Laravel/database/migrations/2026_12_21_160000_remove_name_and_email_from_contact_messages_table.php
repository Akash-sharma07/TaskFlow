<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        $columnsToDrop = array_values(array_filter(
            ['name', 'email'],
            fn (string $column) => Schema::hasColumn('contact_messages', $column)
        ));

        if (!empty($columnsToDrop)) {
            Schema::table('contact_messages', function (Blueprint $table) use ($columnsToDrop) {
                $table->dropColumn($columnsToDrop);
            });
        }
    }

    public function down(): void
    {
        Schema::table('contact_messages', function (Blueprint $table) {
            if (!Schema::hasColumn('contact_messages', 'name')) {
                $table->string('name', 150)->nullable();
            }
            if (!Schema::hasColumn('contact_messages', 'email')) {
                $table->string('email', 255)->nullable();
            }
        });
    }
};
