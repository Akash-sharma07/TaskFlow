<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Schedule::command('app:scheduler-heartbeat')
    ->everyMinute()
    ->withoutOverlapping();

Schedule::command('app:send-todo-reminders')
    ->everyMinute()
    ->withoutOverlapping();

Schedule::command('app:check-task-deadlines')
    ->everyFifteenMinutes()
    ->withoutOverlapping();

Schedule::command('app:generate-recurring-tasks')
    ->everyMinute()
    ->withoutOverlapping();

Schedule::command('app:purge-expired-trash')
    ->daily()
    ->withoutOverlapping();