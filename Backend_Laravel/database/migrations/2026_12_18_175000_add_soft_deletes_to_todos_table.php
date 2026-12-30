<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('todos', function (Blueprint $table) {
            $table->softDeletes();
            $table->index(['user_id', 'deleted_at'], 'todos_user_deleted_at_index');
        });
    }

    public function down(): void
    {
        Schema::table('todos', function (Blueprint $table) {
            $table->dropIndex('todos_user_deleted_at_index');
            $table->dropSoftDeletes();
        });
    }
};
