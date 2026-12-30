import { useCallback, useEffect, useMemo, useState } from "react";
import api from "../lib/api";
import { useNotifications } from "../context/NotificationContext";
import NotificationIcon from "../components/NotificationIcon";
import {
    NOTIFICATION_CATEGORIES,
    formatNotificationDateTime,
    formatRelativeTime,
    getCategoryLabel,
    getDateGroupLabel,
    resolveNotificationRoute,
} from "../utils/notifications";
import "./Notifications.css";

const PAGE_SIZE = 20;

function getErrorMessage(error, fallback) {
    const validationErrors = error.response?.data?.errors;
    if (validationErrors) {
        const firstError = Object.values(validationErrors).flat()[0];
        if (firstError) return firstError;
    }
    return error.response?.data?.message || error.message || fallback;
}

function Notifications({ onNavigate }) {
    const {
        unreadCount,
        markAsRead,
        markAsUnread,
        markAllAsRead,
        deleteNotification,
        clearReadNotifications,
        refreshUnreadCount,
    } = useNotifications();

    const [items, setItems] = useState([]);
    const [statusFilter, setStatusFilter] = useState("all");
    const [categoryFilter, setCategoryFilter] = useState("all");
    const [page, setPage] = useState(1);
    const [meta, setMeta] = useState({
        current_page: 1,
        last_page: 1,
        per_page: PAGE_SIZE,
        total: 0,
    });
    const [loading, setLoading] = useState(true);
    const [busyId, setBusyId] = useState(null);
    const [bulkBusy, setBulkBusy] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    const fetchPage = useCallback(
        async (targetPage = page, targetStatus = statusFilter, targetCategory = categoryFilter) => {
            setLoading(true);
            try {
                const response = await api.get("/api/notifications", {
                    params: {
                        status: targetStatus,
                        type: targetCategory,
                        per_page: PAGE_SIZE,
                        page: targetPage,
                    },
                });
                const payload = response.data || {};
                setItems(Array.isArray(payload.data) ? payload.data : []);
                setMeta(
                    payload.meta || {
                        current_page: targetPage,
                        last_page: 1,
                        per_page: PAGE_SIZE,
                        total: 0,
                    }
                );
                setError("");
            } catch (err) {
                setError(getErrorMessage(err, "Unable to load notifications."));
            } finally {
                setLoading(false);
            }
        },
        [categoryFilter, page, statusFilter]
    );

    useEffect(() => {
        fetchPage(page, statusFilter, categoryFilter);
    }, [categoryFilter, fetchPage, page, statusFilter]);

    const handleStatusChange = (nextStatus) => {
        setStatusFilter(nextStatus);
        setPage(1);
        setNotice("");
    };

    const handleCategoryChange = (event) => {
        setCategoryFilter(event.target.value);
        setPage(1);
        setNotice("");
    };

    const handleToggleRead = async (notification) => {
        if (busyId) return;
        setBusyId(notification.id);
        setError("");
        setNotice("");

        const isUnread = !notification.read_at && !notification.is_read;

        try {
            if (isUnread) {
                const data = await markAsRead(notification.id);
                const updated = data?.notification;
                if (statusFilter === "unread") {
                    await fetchPage(page, statusFilter, categoryFilter);
                } else if (updated) {
                    setItems((prev) =>
                        prev.map((item) =>
                            item.id === notification.id
                                ? { ...item, ...updated, is_read: true }
                                : item
                        )
                    );
                }
            } else {
                const data = await markAsUnread(notification.id);
                const updated = data?.notification;
                if (statusFilter === "read") {
                    await fetchPage(page, statusFilter, categoryFilter);
                } else if (updated) {
                    setItems((prev) =>
                        prev.map((item) =>
                            item.id === notification.id
                                ? { ...item, ...updated, is_read: false }
                                : item
                        )
                    );
                }
            }
        } catch (err) {
            setError(getErrorMessage(err, "Unable to update notification status."));
        } finally {
            setBusyId(null);
        }
    };

    const handleOpenNotification = async (notification) => {
        if (!notification.read_at && !notification.is_read) {
            try {
                await markAsRead(notification.id);
            } catch {
                // Allow navigation to proceed
            }
        }

        const route = resolveNotificationRoute(notification);
        if (route && onNavigate) {
            onNavigate(route);
        }
    };

    const handleDelete = async (notification) => {
        if (busyId) return;
        setBusyId(notification.id);
        setError("");
        setNotice("");

        try {
            await deleteNotification(notification.id);
            setNotice("Notification deleted.");
            const nextPage = items.length === 1 && page > 1 ? page - 1 : page;
            if (nextPage !== page) {
                setPage(nextPage);
            } else {
                await fetchPage(nextPage, statusFilter, categoryFilter);
            }
        } catch (err) {
            setError(getErrorMessage(err, "Unable to delete notification."));
        } finally {
            setBusyId(null);
        }
    };

    const handleMarkAllRead = async () => {
        if (bulkBusy || unreadCount === 0) return;
        setBulkBusy(true);
        setError("");
        setNotice("");

        try {
            const data = await markAllAsRead();
            setNotice(data?.message || "All notifications marked as read.");
            await fetchPage(1, statusFilter, categoryFilter);
            setPage(1);
        } catch (err) {
            setError(getErrorMessage(err, "Unable to mark all notifications as read."));
        } finally {
            setBulkBusy(false);
        }
    };

    const handleClearRead = async () => {
        if (bulkBusy) return;
        const confirmed = window.confirm(
            "Clear all read notifications? Unread notifications will be kept."
        );
        if (!confirmed) return;

        setBulkBusy(true);
        setError("");
        setNotice("");

        try {
            const data = await clearReadNotifications();
            await refreshUnreadCount();
            setNotice(data?.message || "Read notifications cleared.");
            setPage(1);
            await fetchPage(1, statusFilter, categoryFilter);
        } catch (err) {
            setError(getErrorMessage(err, "Unable to clear read notifications."));
        } finally {
            setBulkBusy(false);
        }
    };

    const groupedItems = useMemo(() => {
        const order = ["Today", "Yesterday", "Earlier"];
        const buckets = {
            Today: [],
            Yesterday: [],
            Earlier: [],
        };

        for (const item of items) {
            const group = getDateGroupLabel(item.created_at);
            if (!buckets[group]) buckets[group] = [];
            buckets[group].push(item);
        }

        return order
            .filter((label) => buckets[label].length > 0)
            .map((label) => ({ label, notifications: buckets[label] }));
    }, [items]);

    const hasActiveFilter = statusFilter !== "all" || categoryFilter !== "all";
    const emptyMessage = hasActiveFilter
        ? "No notifications match the selected filters."
        : "No notifications yet.";

    return (
        <main className="page-container notifications-page">
            <div className="notifications-header-row">
                <div>
                    <h2>Notification Center</h2>
                    <p className="notifications-subtitle">
                        Stay updated with your tasks, reminders and productivity activity.
                    </p>
                </div>

                <div className="notifications-header-actions">
                    <span className="notifications-unread-pill">
                        {unreadCount} unread
                    </span>
                    <button
                        type="button"
                        className="notifications-btn is-primary"
                        disabled={bulkBusy || unreadCount === 0}
                        onClick={handleMarkAllRead}
                    >
                        Mark All as Read
                    </button>
                    <button
                        type="button"
                        className="notifications-btn is-danger"
                        disabled={bulkBusy}
                        onClick={handleClearRead}
                    >
                        Clear Read
                    </button>
                </div>
            </div>

            {error && (
                <div className="alert error-alert" role="alert">
                    {error}
                </div>
            )}
            {notice && (
                <div className="alert notice-alert" role="status">
                    {notice}
                </div>
            )}

            <section className="panel notifications-toolbar" aria-label="Notification filters">
                <div className="notifications-status-tabs" role="tablist" aria-label="Read status filter">
                    {[
                        { value: "all", label: "All" },
                        { value: "unread", label: "Unread" },
                        { value: "read", label: "Read" },
                    ].map((tab) => (
                        <button
                            key={tab.value}
                            type="button"
                            role="tab"
                            aria-selected={statusFilter === tab.value}
                            className={`notifications-tab ${
                                statusFilter === tab.value ? "is-active" : ""
                            }`}
                            onClick={() => handleStatusChange(tab.value)}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>

                <div className="notifications-category-wrap">
                    <label htmlFor="notification-category-filter">Category</label>
                    <select
                        id="notification-category-filter"
                        className="notifications-category-select"
                        value={categoryFilter}
                        onChange={handleCategoryChange}
                    >
                        {NOTIFICATION_CATEGORIES.map((category) => (
                            <option key={category.value} value={category.value}>
                                {category.label}
                            </option>
                        ))}
                    </select>
                </div>
            </section>

            {loading ? (
                <section className="panel notifications-empty-state">
                    Loading notifications...
                </section>
            ) : items.length === 0 ? (
                <section className="panel notifications-empty-state">
                    <h3>{emptyMessage}</h3>
                    {hasActiveFilter && (
                        <button
                            type="button"
                            className="notifications-btn"
                            onClick={() => {
                                setStatusFilter("all");
                                setCategoryFilter("all");
                                setPage(1);
                            }}
                        >
                            Reset Filters
                        </button>
                    )}
                </section>
            ) : (
                <div className="notifications-groups">
                    {groupedItems.map((group) => (
                        <section key={group.label} className="notifications-group">
                            <h3 className="notifications-group-title">{group.label}</h3>
                            <ul className="notifications-list">
                                {group.notifications.map((item) => {
                                    const isUnread = !item.read_at && !item.is_read;
                                    const route = resolveNotificationRoute(item);
                                    const todoTitle = item.data?.todo_title;

                                    return (
                                        <li
                                            key={item.id}
                                            className={`notification-row ${
                                                isUnread ? "is-unread" : "is-read"
                                            }`}
                                        >
                                            <span
                                                className={`notif-cat-icon type-${item.type}`}
                                            >
                                                <NotificationIcon
                                                    type={item.type}
                                                    size={17}
                                                />
                                            </span>

                                            <div className="notification-row-main">
                                                <div className="notification-row-top">
                                                    {route ? (
                                                        <button
                                                            type="button"
                                                            className="notification-title-link"
                                                            onClick={() => handleOpenNotification(item)}
                                                        >
                                                            {item.title}
                                                        </button>
                                                    ) : (
                                                        <span className="notification-title-text">
                                                            {item.title}
                                                        </span>
                                                    )}

                                                    <span className="notification-category-badge">
                                                        {getCategoryLabel(item.type)}
                                                    </span>

                                                    <span
                                                        className={`notification-state-badge ${
                                                            isUnread ? "is-unread" : "is-read"
                                                        }`}
                                                    >
                                                        {isUnread ? "Unread" : "Read"}
                                                    </span>
                                                </div>

                                                <p className="notification-message">
                                                    {item.message}
                                                </p>

                                                <div className="notification-meta">
                                                    {todoTitle && (
                                                        <span className="notification-task-ref">
                                                            Task: <strong>{todoTitle}</strong>
                                                            {item.related_task_status === "trashed" && (
                                                                <em className="notification-task-flag">
                                                                    {" "}(In Trash)
                                                                </em>
                                                            )}
                                                            {item.related_task_status === "deleted" && (
                                                                <em className="notification-task-flag">
                                                                    {" "}(Deleted)
                                                                </em>
                                                            )}
                                                        </span>
                                                    )}
                                                    <span title={formatNotificationDateTime(item.created_at)}>
                                                        {formatNotificationDateTime(item.created_at)}
                                                    </span>
                                                    <span className="notification-rel-time">
                                                        {formatRelativeTime(item.created_at)}
                                                    </span>
                                                </div>
                                            </div>

                                            <div className="notification-row-actions">
                                                <button
                                                    type="button"
                                                    className="notifications-row-btn"
                                                    disabled={busyId === item.id}
                                                    onClick={() => handleToggleRead(item)}
                                                >
                                                    {isUnread ? "Mark as Read" : "Mark as Unread"}
                                                </button>
                                                <button
                                                    type="button"
                                                    className="notifications-row-btn is-danger"
                                                    disabled={busyId === item.id}
                                                    onClick={() => handleDelete(item)}
                                                >
                                                    {busyId === item.id ? "..." : "Delete"}
                                                </button>
                                            </div>
                                        </li>
                                    );
                                })}
                            </ul>
                        </section>
                    ))}
                </div>
            )}

            {meta.last_page > 1 && (
                <nav className="notifications-pagination" aria-label="Notifications pagination">
                    <button
                        type="button"
                        className="notifications-btn"
                        disabled={loading || meta.current_page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                        Previous
                    </button>
                    <span className="notifications-page-info">
                        Page {meta.current_page} of {meta.last_page} ({meta.total} total)
                    </span>
                    <button
                        type="button"
                        className="notifications-btn"
                        disabled={loading || meta.current_page >= meta.last_page}
                        onClick={() =>
                            setPage((p) => Math.min(meta.last_page, p + 1))
                        }
                    >
                        Next
                    </button>
                </nav>
            )}
        </main>
    );
}

export default Notifications;
