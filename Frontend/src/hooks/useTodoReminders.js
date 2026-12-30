
import {
    useCallback,
    useEffect,
    useRef,
    useState,
} from "react";

import { useTodos } from "../context/TodosContext";

function getLocalDateString() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}

export default function useTodoReminders(todos, user) {
    const { setNotice, setError } = useTodos();

    const deliveredRef = useRef(new Set());
    const inAppNoticeRef = useRef(new Set());
    const notificationErrorRef = useRef(new Set());

    const [notificationPermission, setNotificationPermission] = useState(() =>
        "Notification" in window
            ? Notification.permission
            : "unsupported"
    );

    // Check tasks that are due today
    const checkDueReminders = useCallback(() => {
        if (!user?.id) return;

        const now = new Date();
        const currentDate = getLocalDateString();

        const currentMinutes =
            now.getHours() * 60 + now.getMinutes();

        todos.forEach((todo) => {
            if (todo.is_completed || todo.due_date !== currentDate) {
                return;
            }

            const selectedTime = String(
                todo.reminder_time || "09:00"
            ).slice(0, 5);

            const [hours, minutes] = selectedTime
                .split(":")
                .map(Number);

            if (
                !Number.isInteger(hours) ||
                !Number.isInteger(minutes) ||
                hours < 0 || hours > 23 ||
                minutes < 0 || minutes > 59
            ) {
                return;
            }

            const scheduledMinutes = hours * 60 + minutes;

            if (currentMinutes < scheduledMinutes) return;

            // Unique key for each task, date and reminder time
            const reminderKey =
                `taskflow:deadline-reminder:v4:${user.id}:${todo.id}:${todo.due_date}:${selectedTime}`;

            // Prevent duplicate notifications
            if (deliveredRef.current.has(reminderKey)) return;

            try {
                if (window.localStorage.getItem(reminderKey)) {
                    deliveredRef.current.add(reminderKey);
                    return;
                }
            } catch (storageError) {
                console.error(
                    "Unable to read reminder history:",
                    storageError
                );
            }

            // Check browser notification permission
            if (
                !("Notification" in window) ||
                Notification.permission !== "granted"
            ) {
                if (!inAppNoticeRef.current.has(reminderKey)) {
                    inAppNoticeRef.current.add(reminderKey);

                    setNotice(
                        `Reminder due: "${todo.title}". Enable browser notifications to receive desktop alerts.`
                    );
                }

                // Do not mark as delivered.
                // The browser notification can still be sent after permission is granted.
                return;
            }

            // Create browser notification first
            try {
                const notification = new Notification(
                    "TaskFlow Deadline Reminder",
                    {
                        body: `"${todo.title}" is due now!`,
                        tag: `taskflow-${todo.id}-${todo.due_date}-${selectedTime}`,
                        requireInteraction: true,
                    }
                );

                notification.onclick = () => {
                    window.focus();
                    notification.close();
                };

                // Mark as delivered only after successful creation
                deliveredRef.current.add(reminderKey);

                try {
                    window.localStorage.setItem(
                        reminderKey,
                        now.toISOString()
                    );
                } catch (storageError) {
                    console.error(
                        "Unable to save reminder history:",
                        storageError
                    );
                }

                setNotice(
                    `Reminder: "${todo.title}" is due now!`
                );

            } catch (notificationError) {
                console.error(
                    "Browser notification failed:",
                    notificationError
                );

                if (!notificationErrorRef.current.has(reminderKey)) {
                    notificationErrorRef.current.add(reminderKey);

                    setError(
                        "Browser notification could not be displayed. Check your browser notification settings."
                    );
                }
            }
        });
    }, [todos, user?.id, setNotice, setError]);

    // Run immediately and continue checking while TaskFlow is open
    useEffect(() => {
        if (!user?.id) return;

        checkDueReminders();

        const reminderTimer = window.setInterval(
            checkDueReminders,
            15 * 1000
        );

        const handleVisibilityChange = () => {
            if (document.visibilityState === "visible") {
                checkDueReminders();
            }
        };

        window.addEventListener("focus", checkDueReminders);

        document.addEventListener(
            "visibilitychange",
            handleVisibilityChange
        );

        return () => {
            window.clearInterval(reminderTimer);

            window.removeEventListener(
                "focus",
                checkDueReminders
            );

            document.removeEventListener(
                "visibilitychange",
                handleVisibilityChange
            );
        };
    }, [user?.id, checkDueReminders]);

    // Request browser notification permission
    const handleEnableNotifications = async () => {
        if (!("Notification" in window)) {
            setNotificationPermission("unsupported");
            setError("This browser does not support desktop notifications.");
            return;
        }

        try {
            const permission = await Notification.requestPermission();

            setNotificationPermission(permission);

            if (permission === "granted") {
                // Send a test notification to verify browser delivery
                new Notification("TaskFlow Notifications Enabled", {
                    body: "Browser notifications are working.",
                });

                setNotice(
                    "Browser notifications enabled successfully."
                );

                // Check immediately after permission is granted
                checkDueReminders();

            } else if (permission === "denied") {
                setNotice(
                    "Notifications are blocked. Allow them in your browser site settings."
                );
            } else {
                setNotice(
                    "Notification permission was not granted."
                );
            }

        } catch (notificationError) {
            console.error(
                "Unable to enable notifications:",
                notificationError
            );

            setError(
                "Unable to enable browser notifications. Check your browser settings."
            );
        }
    };

    return {
        notificationPermission,
        handleEnableNotifications,
    };
}
