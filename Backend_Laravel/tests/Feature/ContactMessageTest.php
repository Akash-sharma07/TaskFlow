<?php

namespace Tests\Feature;

use App\Models\ContactMessage;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class ContactMessageTest extends TestCase
{
    use RefreshDatabase;

    public function test_unauthenticated_users_cannot_submit_or_list_contact_messages(): void
    {
        $this->postJson('/api/contact-messages', [
            'category' => 'general',
            'subject' => 'Guest attempt',
            'message' => 'Trying to submit without authentication.',
        ])->assertUnauthorized();

        // Private submission records must not be exposed publicly
        $this->getJson('/api/contact-messages')->assertStatus(405);
    }

    public function test_validation_rejects_empty_invalid_category_and_out_of_bounds_fields(): void
    {
        Mail::fake();
        $user = User::factory()->create(['email' => 'contact-validate@example.com']);

        $this->actingAs($user)
            ->postJson('/api/contact-messages', [])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['category', 'subject', 'message']);

        $this->actingAs($user)
            ->postJson('/api/contact-messages', [
                'category' => 'invalid_category',
                'subject' => 'Hi',
                'message' => 'Too short',
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['category', 'subject', 'message']);

        $this->actingAs($user)
            ->postJson('/api/contact-messages', [
                'category' => 'bug',
                'subject' => str_repeat('s', 151),
                'message' => str_repeat('m', 3001),
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['subject', 'message']);

        $this->assertDatabaseCount('contact_messages', 0);
        Mail::assertNothingSent();
    }

    public function test_authenticated_user_can_submit_all_categories_without_sending_emails_or_spoofing_owner(): void
    {
        Mail::fake();

        $owner = User::factory()->create(['email' => 'contact-owner@example.com']);
        $other = User::factory()->create(['email' => 'contact-other@example.com']);

        foreach (['general', 'feedback', 'bug', 'feature'] as $category) {
            $res = $this->actingAs($owner)->postJson('/api/contact-messages', [
                'user_id' => $other->id,
                'status' => 'resolved',
                'category' => $category,
                'subject' => "Subject for {$category}",
                'message' => "Detailed valid message for {$category} submission testing.",
            ]);

            $res->assertCreated()
                ->assertJsonPath('message', 'Thank you for reaching out!')
                ->assertJsonPath('submission.category', $category)
                ->assertJsonPath('submission.status', 'new');
        }

        $this->assertDatabaseCount('contact_messages', 4);
        $this->assertDatabaseMissing('contact_messages', [
            'user_id' => $other->id,
        ]);

        $saved = ContactMessage::where('category', 'feature')->firstOrFail();
        $this->assertSame($owner->id, $saved->user_id);
        $this->assertSame('new', $saved->status);
        $this->assertTrue($owner->contactMessages()->whereKey($saved->id)->exists());

        Mail::assertNothingSent();
    }

    public function test_contact_submissions_are_rate_limited(): void
    {
        $user = User::factory()->create(['email' => 'contact-ratelimit@example.com']);

        for ($i = 1; $i <= 5; $i++) {
            $this->actingAs($user)->postJson('/api/contact-messages', [
                'category' => 'general',
                'subject' => "Rate check {$i}",
                'message' => 'Valid message content for contact rate limiting test.',
            ])->assertCreated();
        }

        $this->actingAs($user)->postJson('/api/contact-messages', [
            'category' => 'general',
            'subject' => 'Rate check 6',
            'message' => 'Sixth submission within a minute must be throttled.',
        ])->assertStatus(429);

        $this->assertDatabaseCount('contact_messages', 5);
    }

    public function test_array_payload_returns_422_instead_of_500(): void
    {
        $user = User::factory()->create(['email' => 'arraytest@example.com']);

        $this->actingAs($user)->postJson('/api/contact-messages', [
            'category' => 'bug_report',
            'subject' => ['unexpected-array'],
            'message' => ['unexpected-array'],
        ])->assertStatus(422);
    }
}

