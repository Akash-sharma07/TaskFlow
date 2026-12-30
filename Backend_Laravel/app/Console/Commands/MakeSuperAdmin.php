<?php

namespace App\Console\Commands;

use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Throwable;

class MakeSuperAdmin extends Command
{
    protected $signature = 'app:make-super-admin {email : Email address of an existing registered TaskFlow user}';

    protected $description = 'Provision the single permanent Super Admin from an existing registered user account';

    public function handle(): int
    {
        $rawEmail = trim((string) $this->argument('email'));
        $normalizedEmail = mb_strtolower($rawEmail);

        if ($normalizedEmail === '' || !filter_var($normalizedEmail, FILTER_VALIDATE_EMAIL)) {
            $this->error('Please provide a valid email address.');
            return self::INVALID;
        }

        if (User::query()->where('role', User::ROLE_SUPER_ADMIN)->exists()) {
            $this->error('A Super Admin already exists. TaskFlow allows only one Super Admin.');
            return self::FAILURE;
        }

        $user = User::query()
            ->whereRaw('LOWER(email) = ?', [$normalizedEmail])
            ->first();

        if (!$user) {
            $this->error("No registered user found with email \"{$normalizedEmail}\". Register the user first before assigning Super Admin.");
            return self::FAILURE;
        }

        if ($user->isSuspended()) {
            $this->error('Cannot assign Super Admin privileges to a suspended account. Restore the user first.');
            return self::FAILURE;
        }

        $confirmed = $this->confirm(
            "Assign permanent Super Admin privileges to {$user->name} ({$user->email})?"
        );

        if (!$confirmed) {
            $this->warn('Super Admin provisioning cancelled.');
            return self::INVALID;
        }

        try {
            $assigned = DB::transaction(function () use ($user) {
                $existingSuperAdmin = User::query()
                    ->where('role', User::ROLE_SUPER_ADMIN)
                    ->lockForUpdate()
                    ->first();

                if ($existingSuperAdmin) {
                    return false;
                }

                $target = User::query()->lockForUpdate()->findOrFail($user->id);
                if ($target->isSuspended()) {
                    throw new \RuntimeException('Suspended user cannot be promoted to Super Admin.');
                }

                $target->role = User::ROLE_SUPER_ADMIN;
                $target->role_assigned_at = now();
                $target->save();

                return true;
            });
        } catch (Throwable $exception) {
            $this->error('Unable to assign Super Admin role: ' . $exception->getMessage());
            return self::FAILURE;
        }

        if (!$assigned) {
            $this->error('A Super Admin already exists. TaskFlow allows only one Super Admin.');
            return self::FAILURE;
        }

        $this->info("Super Admin role permanently assigned to {$user->name} ({$user->email}).");

        return self::SUCCESS;
    }
}
