<?php

namespace App\Http\Controllers;

use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class ProfileController extends Controller
{
    public function updateProfile(Request $request)
    {
        $user = $request->user();

        if (is_string($request->input('email'))) {
            $request->merge([
                'email' => mb_strtolower(trim($request->input('email'))),
            ]);
        }

        $validated = $request->validate([
            'name' => 'required|string|max:255',
            'email' => [
                'required',
                'email',
                'max:255',
                function (string $attribute, mixed $value, \Closure $fail) use ($user) {
                    if (
                        is_string($value) &&
                        User::query()
                            ->where('id', '!=', $user->id)
                            ->whereRaw('LOWER(email) = ?', [mb_strtolower(trim($value))])
                            ->exists()
                    ) {
                        $fail('The email has already been taken.');
                    }
                },
            ],
        ]);

        $user->name = $validated['name'];
        $user->email = mb_strtolower($validated['email']);

        $user->save();

        return response()->json([
            'message' => 'Profile updated successfully.',
            'user' => $user->toAuthPayload(),
        ]);
    }

    // Upload or update profile image
    public function updateImage(Request $request)
    {
        $request->validate([
            'profile_image' => [
                'required',
                'image',
                'mimes:jpeg,png,jpg,webp',
                'max:2048',
            ],
        ]);

        $user = $request->user();
        $oldImage = $user->profile_image;

        $path = $request->file('profile_image')
            ->store('profile-images/' . $user->id, 'public');

        $user->profile_image = $path;
        $user->save();

        if ($oldImage && $oldImage !== $path) {
            Storage::disk('public')->delete($oldImage);
        }

        return response()->json([
            'message' => 'Profile image updated successfully.',
            'profile_image' => $path,
            'profile_image_url' => asset('storage/' . $path),
        ]);
    }

    // Remove profile image
    public function deleteImage(Request $request)
    {
        $user = $request->user();

        if ($user->profile_image) {
            Storage::disk('public')->delete($user->profile_image);

            $user->profile_image = null;
            $user->save();
        }

        return response()->json([
            'message' => 'Profile image removed successfully.',
            'profile_image' => null,
        ]);
    }

    // Change Password
    public function changePassword(Request $request)
    {
        $validated = $request->validate([
            'current_password' => 'required|string',
            'new_password' => 'required|string|min:8|confirmed',
        ]);

        $user = $request->user();

        // Verify current password
        if (!Hash::check($validated['current_password'], $user->password)) {
            return response()->json([
                'message' => 'Current password is incorrect.',
            ], 422);
        }

        // Get current browser session ID when a stateful session exists
        $currentSessionId = $request->hasSession() ? $request->session()->getId() : null;

        DB::transaction(function () use ($user, $validated, $currentSessionId) {

            // Update password and invalidate remember-me tokens
            $user->forceFill([
                'password' => $validated['new_password'],
                'remember_token' => Str::random(60),
            ])->save();

            // Delete all other sessions, preserve current session
            $sessionQuery = DB::table('sessions')
                ->where('user_id', $user->id);

            if ($currentSessionId !== null) {
                $sessionQuery->where('id', '!=', $currentSessionId);
            }

            $sessionQuery->delete();
        });

        return response()->json([
            'message' => 'Password changed successfully. Other sessions have been logged out.',
        ]);
    }
}
