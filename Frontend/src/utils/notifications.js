export const NOTIFICATION_CATEGORIES = [
    { value: "all", label: "All Categories" },
    { value: "reminder", label: "Reminders" },
    { value: "overdue", label: "Overdue" },
    { value: "upcoming", label: "Upcoming" },
    { value: "focus", label: "Focus" },
    { value: "task_update", label: "Task Updates" },
    { value: "system", label: "System" },
];

export function getCategoryLabel(type) {
    const match = NOTIFICATION_CATEGORIES.find((item) => item.value === type);
    return match ? match.label : "Notification";
}

export function formatUnreadBadge(count) {
    const num = Math.max(0, Number(count) || 0);
    if (num === 0) return "";
    return num > 99 ? "99+" : String(num);
}

export function formatRelativeTime(isoString) {
    if (!isoString) return "";
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return "";

    const diffSeconds = Math.floor((Date.now() - date.getTime()) / 1000);
    if (diffSeconds < 45) return "Just now";
    if (diffSeconds < 3600) {
        const mins = Math.max(1, Math.floor(diffSeconds / 60));
        return `${mins}m ago`;
    }
    if (diffSeconds < 86400) {
        const hours = Math.floor(diffSeconds / 3600);
        return `${hours}h ago`;
    }
    if (diffSeconds < 604800) {
        const days = Math.floor(diffSeconds / 86400);
        return `${days}d ago`;
    }

    return new Intl.DateTimeFormat(undefined, {
        day: "numeric",
        month: "short",
    }).format(date);
}

export function formatNotificationDateTime(isoString) {
    if (!isoString) return "";
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return "";

    return new Intl.DateTimeFormat(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
    }).format(date);
}

export function getDateGroupLabel(isoString) {
    if (!isoString) return "Earlier";
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return "Earlier";

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const target = new Date(date);
    target.setHours(0, 0, 0, 0);

    const diffDays = Math.round((today.getTime() - target.getTime()) / 86400000);

    if (diffDays <= 0) return "Today";
    if (diffDays === 1) return "Yesterday";
    return "Earlier";
}

export function resolveNotificationRoute(notification) {
    const route = notification?.data?.route;
    const relatedStatus = notification?.related_task_status;

    if (relatedStatus === "trashed") {
        return "/trash";
    }

    if (relatedStatus === "deleted") {
        return null;
    }

    if (typeof route === "string" && route.startsWith("/")) {
        return route;
    }

    if (notification?.data?.todo_id) {
        return `/tasks/${notification.data.todo_id}`;
    }

    return null;
}
