import { useEffect, useRef, useState } from "react";
import { useNotifications } from "../context/NotificationContext";
import NotificationIcon from "./NotificationIcon";
import {
    formatRelativeTime,
    formatUnreadBadge,
    resolveNotificationRoute,
} from "../utils/notifications";
import "./NotificationBell.css";

function BellIcon() {
    return (
        <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
    );
}

function NotificationBell({ onNavigate }) {
    const {
        unreadCount,
        unseenCount,
        recentNotifications,
        loadingRecent,
        fetchRecentNotifications,
        setBellOpenState,
        markAllAsSeen,
        markAsRead,
        markAllAsRead,
    } = useNotifications();

    const [open, setOpen] = useState(false);
    const [markingAll, setMarkingAll] = useState(false);

    const wrapperRef = useRef(null);
    const triggerRef = useRef(null);

    const unseenBadgeText = formatUnreadBadge(unseenCount);
    const unreadBadgeText = formatUnreadBadge(unreadCount);

    useEffect(() => {
        setBellOpenState(open);
    }, [open, setBellOpenState]);

    useEffect(() => {
        if (!open) return () => {};

        const handleOutsidePointerDown = (event) => {
            if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
                setOpen(false);
            }
        };

        const handleKeyDown = (event) => {
            if (event.key === "Escape") {
                setOpen(false);
                triggerRef.current?.focus();
            }
        };

        const handlePopState = () => {
            setOpen(false);
        };

        document.addEventListener("pointerdown", handleOutsidePointerDown);
        window.addEventListener("keydown", handleKeyDown);
        window.addEventListener("popstate", handlePopState);

        return () => {
            document.removeEventListener("pointerdown", handleOutsidePointerDown);
            window.removeEventListener("keydown", handleKeyDown);
            window.removeEventListener("popstate", handlePopState);
        };
    }, [open]);

    const handleToggle = () => {
        const next = !open;
        setOpen(next);
        if (next) {
            if (unseenCount > 0) {
                markAllAsSeen()
                    .catch(() => {})
                    .finally(() => fetchRecentNotifications());
            } else {
                fetchRecentNotifications();
            }
        }
    };

    const handleMarkAll = async () => {
        if (markingAll || unreadCount === 0) return;
        setMarkingAll(true);
        try {
            await markAllAsRead();
        } catch {
            // Avoid unhandled rejection if mark-all-read fails transiently
        } finally {
            setMarkingAll(false);
        }
    };

    const handleItemClick = async (notification) => {
        if (!notification.read_at && !notification.is_read) {
            try {
                await markAsRead(notification.id);
            } catch {
                // Keep navigation working even if mark-read fails transiently
            }
        }

        setOpen(false);

        const targetRoute = resolveNotificationRoute(notification);
        if (targetRoute && onNavigate) {
            onNavigate(targetRoute);
        }
    };

    const handleViewAll = () => {
        setOpen(false);
        if (onNavigate) {
            onNavigate("/notifications");
        }
    };

    return (
        <div className="header-notification-wrapper" ref={wrapperRef}>
            <button
                ref={triggerRef}
                type="button"
                className="header-notification-trigger"
                onClick={handleToggle}
                aria-haspopup="true"
                aria-expanded={open}
                aria-label={
                    unseenCount > 0
                        ? `Notifications (${unseenCount} new, ${unreadCount} unread)`
                        : unreadCount > 0
                            ? `Notifications (${unreadCount} unread)`
                            : "Notifications"
                }
                title="Notifications"
            >
                <BellIcon />
                {unseenBadgeText && (
                    <span className="header-notification-badge" aria-hidden="true">
                        {unseenBadgeText}
                    </span>
                )}
            </button>

            {open && (
                <div
                    className="header-notification-dropdown"
                    role="region"
                    aria-label="Notification Center preview"
                >
                    <div className="notif-dropdown-header">
                        <div className="notif-dropdown-title-row">
                            <strong>Notification Center</strong>
                            {unreadCount > 0 && (
                                <span className="notif-dropdown-unread-pill">
                                    {unreadBadgeText} unread
                                </span>
                            )}
                        </div>
                        <button
                            type="button"
                            className="notif-dropdown-mark-all"
                            disabled={unreadCount === 0 || markingAll}
                            onClick={handleMarkAll}
                        >
                            {markingAll ? "Marking..." : "Mark All as Read"}
                        </button>
                    </div>

                    <div className="notif-dropdown-body">
                        {loadingRecent && recentNotifications.length === 0 ? (
                            <div className="notif-dropdown-empty">
                                Loading notifications...
                            </div>
                        ) : recentNotifications.length === 0 ? (
                            <div className="notif-dropdown-empty">
                                No notifications yet.
                            </div>
                        ) : (
                            <ul className="notif-dropdown-list">
                                {recentNotifications.slice(0, 5).map((item) => {
                                    const isUnread = !item.read_at && !item.is_read;
                                    return (
                                        <li key={item.id}>
                                            <button
                                                type="button"
                                                className={`notif-dropdown-item ${
                                                    isUnread ? "is-unread" : ""
                                                }`}
                                                onClick={() => handleItemClick(item)}
                                            >
                                                <span
                                                    className={`notif-cat-icon type-${item.type}`}
                                                >
                                                    <NotificationIcon
                                                        type={item.type}
                                                        size={15}
                                                    />
                                                </span>
                                                <div className="notif-dropdown-content">
                                                    <div className="notif-dropdown-item-top">
                                                        <span className="notif-dropdown-item-title">
                                                            {item.title}
                                                        </span>
                                                        {isUnread && (
                                                            <span
                                                                className="notif-unread-dot"
                                                                aria-label="Unread"
                                                            />
                                                        )}
                                                    </div>
                                                    <p className="notif-dropdown-item-msg">
                                                        {item.message}
                                                    </p>
                                                    <span className="notif-dropdown-item-time">
                                                        {formatRelativeTime(item.created_at)}
                                                    </span>
                                                </div>
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </div>

                    <div className="notif-dropdown-footer">
                        <button
                            type="button"
                            className="notif-dropdown-view-all"
                            onClick={handleViewAll}
                        >
                            View All Notifications
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}

export default NotificationBell;
