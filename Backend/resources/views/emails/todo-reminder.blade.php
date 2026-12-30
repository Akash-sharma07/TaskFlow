<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <title>Task Reminder</title>
</head>
<body style="font-family: Arial, sans-serif; color: #20263a; line-height: 1.6;">

    <h2>TaskFlow Reminder</h2>

    <p>Hello,</p>

    <p>This is a reminder for your upcoming task:</p>

    <div style="padding: 16px; background: #f5f6fa; border-radius: 8px;">

        <h3>{{ $todo->title }}</h3>

        @if($todo->description)
            <p>{{ $todo->description }}</p>
        @endif

        <p>
            <strong>Due Date:</strong>
            {{ $todo->due_date?->format('d M Y') ?? 'Not specified' }}
        </p>

        <p>
            <strong>Priority:</strong>
            {{ ucfirst($todo->priority) }}
        </p>

        <p>
            <strong>Category:</strong>
            {{ $todo->category ?? 'General' }}
        </p>

    </div>

    <p>Please complete your task on time.</p>

    <p>Regards,<br>TaskFlow Team</p>

</body>
</html>
