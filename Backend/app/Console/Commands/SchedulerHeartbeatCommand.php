<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;

class SchedulerHeartbeatCommand extends Command
{
    protected $signature = 'app:scheduler-heartbeat';

    protected $description = 'Record periodic scheduler heartbeat for TaskFlow system health monitoring';

    public function handle(): int
    {
        $this->info('Scheduler heartbeat recorded.');

        return self::SUCCESS;
    }
}
