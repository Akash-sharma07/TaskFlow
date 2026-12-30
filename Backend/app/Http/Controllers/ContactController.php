<?php

namespace App\Http\Controllers;

use App\Models\ContactMessage;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class ContactController extends Controller
{
    // POST: Store a contact/feedback submission in PostgreSQL for the authenticated user
    public function store(Request $request)
    {
        $merge = [];
        if (is_string($request->input('subject'))) {
            $merge['subject'] = trim($request->input('subject'));
        }
        if (is_string($request->input('message'))) {
            $merge['message'] = trim($request->input('message'));
        }
        if (!empty($merge)) {
            $request->merge($merge);
        }

        $validated = $request->validate([
            'category' => [
                'required',
                'string',
                Rule::in(array_keys(ContactMessage::CATEGORIES)),
            ],
            'subject' => 'required|string|min:5|max:150',
            'message' => 'required|string|min:10|max:3000',
        ]);

        $contactMessage = new ContactMessage([
            'category' => $validated['category'],
            'subject' => $validated['subject'],
            'message' => $validated['message'],
        ]);
        $contactMessage->user_id = $request->user()->id;
        $contactMessage->status = ContactMessage::STATUS_NEW;
        $contactMessage->save();

        return response()->json([
            'message' => 'Thank you for reaching out!',
            'submission' => [
                'id' => $contactMessage->id,
                'category' => $contactMessage->category,
                'subject' => $contactMessage->subject,
                'status' => $contactMessage->status,
                'created_at' => $contactMessage->created_at?->toIso8601String(),
            ],
        ], 201);
    }
}
