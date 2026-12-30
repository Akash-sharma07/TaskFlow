<?php

return [
    // Number of failed login attempts (per email or per IP) inside the window before alerting
    'failed_login_threshold' => (int) env('SECURITY_FAILED_LOGIN_THRESHOLD', 5),

    // Escalate to HIGH severity at this number of failed login attempts in the window
    'failed_login_high_threshold' => (int) env('SECURITY_FAILED_LOGIN_HIGH_THRESHOLD', 8),

    // Sliding window (in minutes) used to detect failed login bursts
    'failed_login_window_minutes' => (int) env('SECURITY_FAILED_LOGIN_WINDOW_MINUTES', 15),

    // Suspended-account login attempts before creating a suspicious escalation alert
    'suspended_attempt_threshold' => (int) env('SECURITY_SUSPENDED_ATTEMPT_THRESHOLD', 2),

    // Repeated 403 unauthorized attempts within the window before flagging suspicious activity
    'unauthorized_access_threshold' => (int) env('SECURITY_UNAUTHORIZED_THRESHOLD', 4),

    // Sliding window (in minutes) for unauthorized access alerts
    'unauthorized_window_minutes' => (int) env('SECURITY_UNAUTHORIZED_WINDOW_MINUTES', 10),

    // Cooldown window (in minutes) to avoid duplicate suspicious alerts for the same actor/IP
    'alert_cooldown_minutes' => (int) env('SECURITY_ALERT_COOLDOWN_MINUTES', 15),
];
