import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import { useAuth } from "./AuthContext";
import api from "../lib/api";

const NotificationContext = createContext(null);
const POLL_INTERVAL_MS = 30 * 1000;

export function NotificationProvider({ children }) {
    const { user, authLoading } = useAuth();
    const userId = user?.id ?? null;

    const [unreadCount, setUnreadCount] = useState(0);
    const [unseenCount, setUnseenCount] = useState(0);
    const [recentNotifications, setRecentNotifications] = useState([]);
    const [loadingRecent, setLoadingRecent] = useState(false);

    const unreadInFlightRef = useRef(false);
    const recentInFlightRef = useRef(false);
    const bellOpenRef = useRef(false);

    const setBellOpenState = useCallback((isOpen) => {
        bellOpenRef.current = Boolean(isOpen);
    }, []);

    const fetchRecentNotifications = useCallback(async () => {
        if (!userId || recentInFlightRef.current) return [];

        recentInFlightRef.current = true;
        setLoadingRecent(true);
        try {
            const response = await api.get("/api/notifications", {
                params: { per_page: 5, page: 1 },
            });
            const list = Array.isArray(response.data?.data)
                ? response.data.data
                : [];
            setRecentNotifications(list);
            if (response.data?.unread_count !== undefined) {
                setUnreadCount(Number(response.data.unread_count) || 0);
            }
            if (response.data?.unseen_count !== undefined) {
                setUnseenCount(Number(response.data.unseen_count) || 0);
            }
            return list;
        } catch {
            return [];
        } finally {
            recentInFlightRef.current = false;
            setLoadingRecent(false);
        }
    }, [userId]);

    const refreshUnreadCount = useCallback(async () => {
        if (!userId || unreadInFlightRef.current) return null;

        unreadInFlightRef.current = true;
        try {
            const response = await api.get("/api/notifications/unread-count");
            const count = Number(response.data?.unread_count) || 0;
            const unseen = Number(response.data?.unseen_count) || 0;
            setUnreadCount(count);
            setUnseenCount(unseen);
            if (bellOpenRef.current) {
                fetchRecentNotifications();
            }
            return count;
        } catch {
            return null;
        } finally {
            unreadInFlightRef.current = false;
        }
    }, [fetchRecentNotifications, userId]);

    const markAllAsSeen = useCallback(async () => {
        if (!userId) return null;
        const response = await api.post("/api/notifications/mark-all-seen");
        setUnseenCount(0);
        if (response.data?.unread_count !== undefined) {
            setUnreadCount(Number(response.data.unread_count) || 0);
        }
        const nowIso = new Date().toISOString();
        setRecentNotifications((prev) =>
            prev.map((item) =>
                item.seen_at
                    ? item
                    : { ...item, seen_at: nowIso, is_seen: true }
            )
        );
        return response.data;
    }, [userId]);

    const markAsRead = useCallback(
        async (notificationId) => {
            if (!userId || !notificationId) return null;
            const response = await api.patch(`/api/notifications/${notificationId}/read`);
            const updated = response.data?.notification;
            if (response.data?.unread_count !== undefined) {
                setUnreadCount(Number(response.data.unread_count) || 0);
            }
            if (response.data?.unseen_count !== undefined) {
                setUnseenCount(Number(response.data.unseen_count) || 0);
            }
            if (updated) {
                setRecentNotifications((prev) =>
                    prev.map((item) =>
                        item.id === notificationId
                            ? { ...item, ...updated, is_read: true, is_seen: true }
                            : item
                    )
                );
            }
            return response.data;
        },
        [userId]
    );

    const markAsUnread = useCallback(
        async (notificationId) => {
            if (!userId || !notificationId) return null;
            const response = await api.patch(`/api/notifications/${notificationId}/unread`);
            const updated = response.data?.notification;
            if (response.data?.unread_count !== undefined) {
                setUnreadCount(Number(response.data.unread_count) || 0);
            }
            if (response.data?.unseen_count !== undefined) {
                setUnseenCount(Number(response.data.unseen_count) || 0);
            }
            if (updated) {
                setRecentNotifications((prev) =>
                    prev.map((item) =>
                        item.id === notificationId
                            ? { ...item, ...updated, is_read: false }
                            : item
                    )
                );
            }
            return response.data;
        },
        [userId]
    );

    const markAllAsRead = useCallback(async () => {
        if (!userId) return null;
        const response = await api.post("/api/notifications/mark-all-read");
        setUnreadCount(0);
        setUnseenCount(0);
        const nowIso = new Date().toISOString();
        setRecentNotifications((prev) =>
            prev.map((item) =>
                item.read_at
                    ? { ...item, seen_at: item.seen_at || nowIso, is_seen: true }
                    : { ...item, seen_at: item.seen_at || nowIso, read_at: nowIso, is_seen: true, is_read: true }
            )
        );
        return response.data;
    }, [userId]);

    const deleteNotification = useCallback(
        async (notificationId) => {
            if (!userId || !notificationId) return null;
            const response = await api.delete(`/api/notifications/${notificationId}`);
            if (response.data?.unread_count !== undefined) {
                setUnreadCount(Number(response.data.unread_count) || 0);
            }
            if (response.data?.unseen_count !== undefined) {
                setUnseenCount(Number(response.data.unseen_count) || 0);
            }
            setRecentNotifications((prev) =>
                prev.filter((item) => item.id !== notificationId)
            );
            return response.data;
        },
        [userId]
    );

    const clearReadNotifications = useCallback(async () => {
        if (!userId) return null;
        const response = await api.delete("/api/notifications/clear-read");
        if (response.data?.unread_count !== undefined) {
            setUnreadCount(Number(response.data.unread_count) || 0);
        }
        if (response.data?.unseen_count !== undefined) {
            setUnseenCount(Number(response.data.unseen_count) || 0);
        }
        setRecentNotifications((prev) =>
            prev.filter((item) => !item.read_at && !item.is_read)
        );
        return response.data;
    }, [userId]);

    useEffect(() => {
        if (authLoading) return;

        if (!userId) {
            setUnreadCount(0);
            setUnseenCount(0);
            setRecentNotifications([]);
            setLoadingRecent(false);
            bellOpenRef.current = false;
            return;
        }

        refreshUnreadCount();

        const pollTimer = window.setInterval(() => {
            if (document.visibilityState === "visible") {
                refreshUnreadCount();
            }
        }, POLL_INTERVAL_MS);

        const handleFocus = () => {
            refreshUnreadCount();
        };

        const handleVisibilityChange = () => {
            if (document.visibilityState === "visible") {
                refreshUnreadCount();
            }
        };

        window.addEventListener("focus", handleFocus);
        document.addEventListener("visibilitychange", handleVisibilityChange);

        return () => {
            window.clearInterval(pollTimer);
            window.removeEventListener("focus", handleFocus);
            document.removeEventListener("visibilitychange", handleVisibilityChange);
        };
    }, [authLoading, userId, refreshUnreadCount]);

    const value = useMemo(
        () => ({
            unreadCount,
            unseenCount,
            recentNotifications,
            loadingRecent,
            refreshUnreadCount,
            fetchRecentNotifications,
            setBellOpenState,
            markAsSeen: markAllAsSeen,
            markAllAsSeen,
            markAsRead,
            markAsUnread,
            markAllAsRead,
            deleteNotification,
            clearReadNotifications,
        }),
        [
            unreadCount,
            unseenCount,
            recentNotifications,
            loadingRecent,
            refreshUnreadCount,
            fetchRecentNotifications,
            setBellOpenState,
            markAllAsSeen,
            markAsRead,
            markAsUnread,
            markAllAsRead,
            deleteNotification,
            clearReadNotifications,
        ]
    );

    return (
        <NotificationContext.Provider value={value}>
            {children}
        </NotificationContext.Provider>
    );
}

export function useNotifications() {
    const context = useContext(NotificationContext);
    if (!context) {
        throw new Error(
            "useNotifications must be used within a NotificationProvider"
        );
    }
    return context;
}
