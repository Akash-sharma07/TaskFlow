<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Services\SecurityLogService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rules\Password;

class AuthController extends Controller
{
    public function __construct(
        private readonly SecurityLogService $securityLogs
    ) {}
    // REGISTER
    
public function register(Request $request)
{
    if (is_string($request->input('email'))) {
        $request->merge([
            'email' => mb_strtolower(trim($request->input('email'))),
        ]);
    }

    $validated = $request->validate([

        'name' => ['required', 'string', 'max:255'],

        'email' => [
            'required',
            'string',
            'email',
            'max:255',
            function (string $attribute, mixed $value, \Closure $fail) {
                if (is_string($value) && User::query()->whereRaw('LOWER(email) = ?', [mb_strtolower(trim($value))])->exists()) {
                    $fail('The email has already been taken.');
                }
            },
        ],

        'password' => [
            'required',
            'confirmed',
            Password::min(8)
        ],

    ]);

    $user = User::create([

        'name' => $validated['name'],

        'email' => strtolower($validated['email']),

        'password' => Hash::make($validated['password']),

    ]);

    return response()->json([

        'message' => 'Account created successfully. Please login.',

        'user' => $user->only(['id', 'name', 'email'])

        ], 201);
    }


    // LOGIN
    public function login(Request $request)
    {
        if (is_string($request->input('email'))) {
            $request->merge([
                'email' => mb_strtolower(trim($request->input('email'))),
            ]);
        }

        $credentials = $request->validate([

            'email' => ['required', 'email'],

            'password' => ['required', 'string'],

        ]);

        $normalizedEmail = mb_strtolower(trim((string) $credentials['email']));
        $user = User::query()
            ->whereRaw('LOWER(email) = ?', [$normalizedEmail])
            ->first();

        if (!$user || !Hash::check($credentials['password'], $user->password)) {
            $this->securityLogs->recordLoginFailed($request, $normalizedEmail, $user);

            return response()->json([

                'message' => 'Invalid email or password'

            ], 422);
        }

        if ($user->isSuspended()) {
            $reason = $user->suspension_reason;
            $this->securityLogs->recordSuspendedLoginAttempt($request, $user);

            if ($request->hasSession()) {
                Auth::guard('web')->logout();
                $request->session()->invalidate();
                $request->session()->regenerateToken();
            }

            return response()->json([
                'message' => 'Your account has been suspended and cannot be accessed.',
                'code' => 'account_suspended',
                'suspension_reason' => $reason,
            ], 403);
        }

        Auth::guard('web')->login($user);

        // Regenerate session after successful active login
        if ($request->hasSession()) {
            $request->session()->regenerate();
        }

        $this->securityLogs->recordLoginSuccess($request, $user);

        return response()->json([
            'message' => 'Login successful.',
            'user' => $user->toAuthPayload(),
        ]);
    }


    // LOGOUT
    public function logout(Request $request)
    {
        $user = $request->user() ?? Auth::guard('web')->user();

        if ($request->hasSession()) {
            Auth::guard('web')->logout();
            $request->session()->invalidate();
            $request->session()->regenerateToken();
        }

        $this->securityLogs->recordLogout($request, $user);

        return response()->json([

            'message' => 'Logout successful'

        ]);
    }
}
