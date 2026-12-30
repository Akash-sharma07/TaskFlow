import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";

import api from "../lib/api";
import { useAuth } from "./AuthContext";
import { useNotifications } from "./NotificationContext";
import { useTodos } from "./TodosContext";
import { getFocusAudioStatus, unlockFocusAudio } from "../utils/focusAudio";
import {
    clearPendingSoundEvent,
    dispatchFocusSoundEvent,
    flushPendingFocusSound,
    getPendingSoundEvent,
    subscribeFocusSoundSync,
} from "../utils/focusSoundEvents";

const FocusContext = createContext(null);

const DEFAULT_PREFERENCES = {
    focus_duration_minutes: 25,
    short_break_minutes: 5,
    long_break_minutes: 15,
    daily_goal_minutes: 120,
    completed_focus_in_cycle: 0,
    sound_enabled: true,
    reminder_enabled: false,
    reminder_time: "09:00",
};

const DEFAULT_DAILY_SUMMARY = {
    date: "",
    daily_goal_minutes: 120,
    focused_seconds: 0,
    focused_minutes: 0,
    remaining_minutes: 120,
    progress_percent: 0,
    completed_sessions_count: 0,
};

function getErrorMessage(error, fallback) {
    const validationErrors = error.response?.data?.errors;
    if (validationErrors) {
        const firstError = Object.values(validationErrors).flat()[0];
        if (firstError) return firstError;
    }
    return error.response?.data?.message || error.message || fallback;
}

function getLocalDateString() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

export function FocusProvider({ children }) {
    const { user, authLoading } = useAuth();
    const { refreshUnreadCount } = useNotifications();
    const { refreshTodos } = useTodos();

    const [activeSession, setActiveSession] = useState(null);
    const [preferences, setPreferences] = useState(DEFAULT_PREFERENCES);
    const [dailySummary, setDailySummary] = useState(DEFAULT_DAILY_SUMMARY);
    const [breakSuggestion, setBreakSuggestion] = useState(null);
    const [selectedTodoId, setSelectedTodoId] = useState(null);

    const [loading, setLoading] = useState(true);
    const [actionLoading, setActionLoading] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [historyRevision, setHistoryRevision] = useState(0);

    const [remainingSeconds, setRemainingSeconds] = useState(0);
    const [pendingSoundEvent, setPendingSoundEvent] = useState(null);

    // Local wall-clock target timestamp for accurate background/tab countdown.
    const targetEndMsRef = useRef(null);
    const completingSessionRef = useRef(null);
    const lastCompletionFailAtRef = useRef(0);
    const lastVisibilitySyncAtRef = useRef(0);
    const deliveredFocusReminderRef = useRef(new Set());
    const soundEnabledRef = useRef(Boolean(preferences.sound_enabled));
    const userId = user?.id ?? null;

    useEffect(() => {
        soundEnabledRef.current = Boolean(preferences.sound_enabled);
    }, [preferences.sound_enabled]);

    const syncPendingSoundState = useCallback(
        (targetUserId = userId) => {
            if (!targetUserId) {
                setPendingSoundEvent(null);
                return;
            }
            setPendingSoundEvent(getPendingSoundEvent(targetUserId));
        },
        [userId]
    );

    const triggerSoundEvent = useCallback(
        async (session, eventType, soundEnabledOverride) => {
            if (!userId || !session?.id || !eventType) return null;

            const enabled =
                soundEnabledOverride !== undefined
                    ? Boolean(soundEnabledOverride)
                    : soundEnabledRef.current;

            const res = await dispatchFocusSoundEvent({
                userId,
                sessionId: session.id,
                eventType,
                soundEnabled: enabled,
            });

            syncPendingSoundState(userId);
            return res;
        },
        [syncPendingSoundState, userId]
    );

    const unlockAndPlayPendingSound = useCallback(async () => {
        if (!user?.id) return false;
        const result = await flushPendingFocusSound({
            userId: user.id,
            soundEnabled: Boolean(preferences.sound_enabled),
        });
        syncPendingSoundState(user.id);
        return Boolean(result?.played);
    }, [preferences.sound_enabled, syncPendingSoundState, user?.id]);

    const syncTargetTimestamp = useCallback((session, serverNowIso) => {
        if (!session || session.status !== "running") {
            targetEndMsRef.current = null;
            setRemainingSeconds(
                session ? Number(session.remaining_seconds || 0) : 0
            );
            return;
        }

        const serverNowMs = serverNowIso ? Date.parse(serverNowIso) : Date.now();
        const endsAtMs = session.ends_at ? Date.parse(session.ends_at) : NaN;

        let remainingMs;
        if (Number.isFinite(endsAtMs) && Number.isFinite(serverNowMs)) {
            remainingMs = Math.max(0, endsAtMs - serverNowMs);
        } else {
            remainingMs = Math.max(0, Number(session.remaining_seconds || 0) * 1000);
        }

        targetEndMsRef.current = Date.now() + remainingMs;
        setRemainingSeconds(Math.max(0, Math.ceil(remainingMs / 1000)));
    }, []);

    const refreshFocusState = useCallback(async ({ throwOnError = false } = {}) => {
        if (!user?.id) return null;

        try {
            const response = await api.get("/api/focus/active");
            const data = response.data;

            setActiveSession(data.active_session || null);
            setPreferences(data.preferences || DEFAULT_PREFERENCES);
            setDailySummary(data.daily_summary || DEFAULT_DAILY_SUMMARY);

            if (data.break_suggestion) {
                setBreakSuggestion(data.break_suggestion);
            } else if (data.active_session) {
                setBreakSuggestion(null);
            }

            if (data.recently_completed_session) {
                setNotice(
                    data.recently_completed_session.session_type === "focus"
                        ? "Your previous focus session completed while you were away and has been saved."
                        : "Your previous break session completed."
                );
                setHistoryRevision((prev) => prev + 1);
                refreshTodos();
                refreshUnreadCount();
            }

            const terminalCompleted =
                data.recently_completed_session ||
                (data.recent_terminal_session?.status === "completed"
                    ? data.recent_terminal_session
                    : null);

            if (terminalCompleted && terminalCompleted.status === "completed") {
                const completedEventType =
                    terminalCompleted.session_type === "focus"
                        ? "focus_completed"
                        : "break_completed";
                await triggerSoundEvent(
                    terminalCompleted,
                    completedEventType,
                    data.preferences?.sound_enabled
                );
            }

            syncTargetTimestamp(data.active_session || null, data.server_now);
            setError("");
            return data;
        } catch (err) {
            setError(
                getErrorMessage(err, "Unable to load focus session state.")
            );
            if (throwOnError) {
                throw err;
            }
            return null;
        } finally {
            setLoading(false);
        }
    }, [user?.id, refreshTodos, refreshUnreadCount, syncTargetTimestamp, triggerSoundEvent]);

    useEffect(() => {
        if (authLoading) return;

        if (!userId) {
            setActiveSession(null);
            setPreferences(DEFAULT_PREFERENCES);
            setDailySummary(DEFAULT_DAILY_SUMMARY);
            setBreakSuggestion(null);
            setSelectedTodoId(null);
            setRemainingSeconds(0);
            setPendingSoundEvent(null);
            targetEndMsRef.current = null;
            setLoading(false);
            setError("");
            setNotice("");
            return;
        }

        syncPendingSoundState(userId);
        setLoading(true);
        refreshFocusState();
    }, [userId, authLoading, refreshFocusState, syncPendingSoundState]);

    useEffect(() => {
        if (!userId) return () => {};

        const syncOnTabReturn = () => {
            if (document.visibilityState && document.visibilityState !== "visible") {
                return;
            }
            const nowMs = Date.now();
            if (nowMs - lastVisibilitySyncAtRef.current < 5000) {
                return;
            }
            lastVisibilitySyncAtRef.current = nowMs;
            refreshFocusState();
        };

        window.addEventListener("focus", syncOnTabReturn);
        document.addEventListener("visibilitychange", syncOnTabReturn);
        return () => {
            window.removeEventListener("focus", syncOnTabReturn);
            document.removeEventListener("visibilitychange", syncOnTabReturn);
        };
    }, [refreshFocusState, userId]);

    // Sync pending/handled sound state across browser tabs
    useEffect(() => {
        if (!user?.id) return () => {};
        return subscribeFocusSoundSync(user.id, () => {
            syncPendingSoundState(user.id);
        });
    }, [syncPendingSoundState, user?.id]);

    // Unlock browser AudioContext and play any pending completion sound on first user gesture
    useEffect(() => {
        if (!user?.id || !preferences.sound_enabled) return () => {};

        const handleUserGesture = async () => {
            const hasPending = Boolean(getPendingSoundEvent(user.id));
            if (!hasPending && getFocusAudioStatus() === "running") {
                return;
            }

            const unlocked = await unlockFocusAudio();
            if (unlocked && hasPending) {
                await flushPendingFocusSound({
                    userId: user.id,
                    soundEnabled: true,
                });
                syncPendingSoundState(user.id);
            }
        };

        window.addEventListener("pointerdown", handleUserGesture, {
            capture: true,
            passive: true,
        });
        window.addEventListener("keydown", handleUserGesture, {
            capture: true,
            passive: true,
        });

        return () => {
            window.removeEventListener("pointerdown", handleUserGesture, {
                capture: true,
            });
            window.removeEventListener("keydown", handleUserGesture, {
                capture: true,
            });
        };
    }, [preferences.sound_enabled, syncPendingSoundState, user?.id]);

    const confirmSessionCompletion = useCallback(
        async (sessionId) => {
            if (!sessionId || completingSessionRef.current === sessionId) return;
            if (
                lastCompletionFailAtRef.current > 0 &&
                Date.now() - lastCompletionFailAtRef.current < 10000
            ) {
                return;
            }
            completingSessionRef.current = sessionId;

            try {
                const response = await api.patch(
                    `/api/focus/${sessionId}/complete`
                );
                const data = response.data;
                lastCompletionFailAtRef.current = 0;

                if (data.preferences) {
                    setPreferences(data.preferences);
                }
                if (data.daily_summary) {
                    setDailySummary(data.daily_summary);
                }

                if (data.completed) {
                    const finishedType = data.session?.session_type;
                    await triggerSoundEvent(
                        data.session,
                        finishedType === "focus"
                            ? "focus_completed"
                            : "break_completed",
                        data.preferences?.sound_enabled
                    );

                    setActiveSession(null);
                    targetEndMsRef.current = null;
                    setRemainingSeconds(0);
                    setBreakSuggestion(data.break_suggestion || null);
                    setNotice(
                        finishedType === "focus"
                            ? "Focus session completed! Ready for a break."
                            : "Break finished! Ready for your next focus session."
                    );
                    setHistoryRevision((prev) => prev + 1);
                    refreshTodos();
                    refreshUnreadCount();
                } else if (data.session) {
                    // Server still has time left: resync local target to server truth.
                    setActiveSession(data.session);
                    syncTargetTimestamp(data.session, data.server_now);
                }
            } catch (err) {
                lastCompletionFailAtRef.current = Date.now();
                setError(
                    getErrorMessage(err, "Unable to confirm session completion.")
                );
            } finally {
                completingSessionRef.current = null;
            }
        },
        [refreshTodos, refreshUnreadCount, syncTargetTimestamp, triggerSoundEvent]
    );

    // Timestamp-based countdown loop & tab-visibility recovery
    useEffect(() => {
        if (!activeSession || activeSession.status !== "running") return;

        const updateFromClock = () => {
            if (targetEndMsRef.current === null) return;
            const diffMs = targetEndMsRef.current - Date.now();
            const nextSecs = Math.max(0, Math.ceil(diffMs / 1000));
            setRemainingSeconds(nextSecs);

            if (nextSecs <= 0) {
                confirmSessionCompletion(activeSession.id);
            }
        };

        updateFromClock();
        const interval = window.setInterval(updateFromClock, 500);

        const handleVisibility = () => {
            if (document.visibilityState === "visible") {
                updateFromClock();
            }
        };

        window.addEventListener("focus", updateFromClock);
        document.addEventListener("visibilitychange", handleVisibility);

        return () => {
            window.clearInterval(interval);
            window.removeEventListener("focus", updateFromClock);
            document.removeEventListener("visibilitychange", handleVisibility);
        };
    }, [activeSession, confirmSessionCompletion]);

    // Daily Focus Reminder checker (independent from existing Todo reminders)
    useEffect(() => {
        if (!user?.id || !preferences.reminder_enabled) return;

        const checkFocusReminder = () => {
            const now = new Date();
            const today = getLocalDateString();
            const selectedTime = String(
                preferences.reminder_time || "09:00"
            ).slice(0, 5);

            const [hours, minutes] = selectedTime.split(":").map(Number);
            if (
                !Number.isInteger(hours) ||
                !Number.isInteger(minutes) ||
                hours < 0 ||
                hours > 23 ||
                minutes < 0 ||
                minutes > 59
            ) {
                return;
            }

            const currentMinutes = now.getHours() * 60 + now.getMinutes();
            const scheduledMinutes = hours * 60 + minutes;
            if (currentMinutes < scheduledMinutes) return;

            const reminderKey = `taskflow:focus-reminder:v1:${user.id}:${today}:${selectedTime}`;
            if (deliveredFocusReminderRef.current.has(reminderKey)) return;

            try {
                if (window.localStorage.getItem(reminderKey)) {
                    deliveredFocusReminderRef.current.add(reminderKey);
                    return;
                }
            } catch {
                // Ignore storage read issues.
            }

            if (
                "Notification" in window &&
                Notification.permission === "granted"
            ) {
                try {
                    const notification = new Notification(
                        "TaskFlow Focus Reminder",
                        {
                            body: "Time for a focus session! Stay on track with your daily focus goal.",
                            tag: `taskflow-focus-${today}-${selectedTime}`,
                        }
                    );
                    notification.onclick = () => {
                        window.focus();
                        notification.close();
                    };

                    deliveredFocusReminderRef.current.add(reminderKey);
                    try {
                        window.localStorage.setItem(
                            reminderKey,
                            now.toISOString()
                        );
                    } catch {
                        // Ignore storage write issues.
                    }
                    setNotice("Focus reminder: Time to start a focus session!");
                } catch {
                    // Fallback silently if browser blocks notification constructor.
                }
            } else {
                deliveredFocusReminderRef.current.add(reminderKey);
                setNotice(
                    "Focus reminder: It's time to start your focus session! (Enable browser notifications for desktop alerts.)"
                );
            }
        };

        checkFocusReminder();
        const timer = window.setInterval(checkFocusReminder, 15 * 1000);
        window.addEventListener("focus", checkFocusReminder);

        return () => {
            window.clearInterval(timer);
            window.removeEventListener("focus", checkFocusReminder);
        };
    }, [user?.id, preferences.reminder_enabled, preferences.reminder_time]);

    const startSession = useCallback(
        async ({ sessionType = "focus", todoId = null, durationMinutes = null }) => {
            if (actionLoading) return false;

            await unlockFocusAudio();
            setActionLoading(true);
            setError("");
            setNotice("");

            try {
                const payload = {
                    session_type: sessionType,
                    todo_id: sessionType === "focus" ? todoId : null,
                };
                if (durationMinutes !== null && durationMinutes !== undefined) {
                    payload.duration_minutes = Number(durationMinutes);
                }

                const response = await api.post("/api/focus/start", payload);
                const data = response.data;

                setActiveSession(data.session);
                if (data.preferences) setPreferences(data.preferences);
                if (data.daily_summary) setDailySummary(data.daily_summary);
                setBreakSuggestion(null);
                syncTargetTimestamp(data.session, data.server_now);

                await triggerSoundEvent(
                    data.session,
                    sessionType === "focus" ? "focus_started" : "break_started",
                    data.preferences?.sound_enabled
                );

                setNotice(data.message || "Session started.");
                return true;
            } catch (err) {
                if (err.response?.status === 409 && err.response?.data?.active_session) {
                    setActiveSession(err.response.data.active_session);
                    syncTargetTimestamp(
                        err.response.data.active_session,
                        err.response.data.server_now || null
                    );
                }
                setError(
                    getErrorMessage(err, "Unable to start focus session.")
                );
                return false;
            } finally {
                setActionLoading(false);
            }
        },
        [actionLoading, syncTargetTimestamp, triggerSoundEvent]
    );

    const pauseSession = useCallback(async () => {
        if (!activeSession || actionLoading) return false;

        await unlockFocusAudio();
        setActionLoading(true);
        setError("");

        try {
            const response = await api.patch(
                `/api/focus/${activeSession.id}/pause`
            );
            const data = response.data;

            setActiveSession(data.session);
            if (data.preferences) setPreferences(data.preferences);
            if (data.daily_summary) setDailySummary(data.daily_summary);
            syncTargetTimestamp(data.session, data.server_now);
            setNotice("Session paused.");
            return true;
        } catch (err) {
            setError(getErrorMessage(err, "Unable to pause session."));
            await refreshFocusState();
            return false;
        } finally {
            setActionLoading(false);
        }
    }, [activeSession, actionLoading, refreshFocusState, syncTargetTimestamp]);

    const resumeSession = useCallback(async () => {
        if (!activeSession || actionLoading) return false;

        await unlockFocusAudio();
        setActionLoading(true);
        setError("");

        try {
            const response = await api.patch(
                `/api/focus/${activeSession.id}/resume`
            );
            const data = response.data;

            if (data.preferences) setPreferences(data.preferences);
            if (data.daily_summary) setDailySummary(data.daily_summary);

            if (data.completed) {
                await triggerSoundEvent(
                    data.session,
                    data.session?.session_type === "focus"
                        ? "focus_completed"
                        : "break_completed",
                    data.preferences?.sound_enabled
                );
                setActiveSession(null);
                targetEndMsRef.current = null;
                setRemainingSeconds(0);
                setBreakSuggestion(data.break_suggestion || null);
                setHistoryRevision((prev) => prev + 1);
                refreshTodos();
                refreshUnreadCount();
            } else {
                setActiveSession(data.session);
                syncTargetTimestamp(data.session, data.server_now);
            }

            setNotice(data.message || "Session resumed.");
            return true;
        } catch (err) {
            setError(getErrorMessage(err, "Unable to resume session."));
            await refreshFocusState();
            return false;
        } finally {
            setActionLoading(false);
        }
    }, [
        activeSession,
        actionLoading,
        refreshFocusState,
        refreshTodos,
        refreshUnreadCount,
        syncTargetTimestamp,
        triggerSoundEvent,
    ]);

    const endSession = useCallback(async () => {
        if (!activeSession || actionLoading) return false;

        await unlockFocusAudio();
        setActionLoading(true);
        setError("");

        try {
            const response = await api.patch(
                `/api/focus/${activeSession.id}/end`
            );
            const data = response.data;

            setActiveSession(null);
            targetEndMsRef.current = null;
            setRemainingSeconds(0);
            if (data.preferences) setPreferences(data.preferences);
            if (data.daily_summary) setDailySummary(data.daily_summary);
            if (data.break_suggestion) setBreakSuggestion(data.break_suggestion);
            setHistoryRevision((prev) => prev + 1);
            refreshTodos();
            if (data.session?.status === "interrupted" || data.session?.status === "completed") {
                refreshUnreadCount();
            }

            if (data.session?.status === "interrupted") {
                await triggerSoundEvent(
                    data.session,
                    "focus_interrupted",
                    data.preferences?.sound_enabled
                );
            } else if (data.session?.status === "completed") {
                await triggerSoundEvent(
                    data.session,
                    data.session?.session_type === "focus"
                        ? "focus_completed"
                        : "break_completed",
                    data.preferences?.sound_enabled
                );
            }

            setNotice(data.message || "Session ended.");
            return true;
        } catch (err) {
            setError(getErrorMessage(err, "Unable to end session."));
            await refreshFocusState();
            return false;
        } finally {
            setActionLoading(false);
        }
    }, [
        activeSession,
        actionLoading,
        refreshFocusState,
        refreshTodos,
        refreshUnreadCount,
        triggerSoundEvent,
    ]);

    const updatePreferences = useCallback(
        async (updates) => {
            if ("sound_enabled" in updates) {
                if (updates.sound_enabled) {
                    await unlockFocusAudio();
                } else if (user?.id) {
                    clearPendingSoundEvent(user.id);
                    setPendingSoundEvent(null);
                }
            }

            setError("");
            try {
                const response = await api.put("/api/focus/preferences", updates);
                const data = response.data;
                if (data.preferences) setPreferences(data.preferences);
                if (data.daily_summary) setDailySummary(data.daily_summary);
                setNotice("Focus settings updated.");
                return true;
            } catch (err) {
                setError(
                    getErrorMessage(err, "Unable to update focus settings.")
                );
                return false;
            }
        },
        [user?.id]
    );

    const dismissBreakSuggestion = useCallback(() => {
        setBreakSuggestion(null);
    }, []);

    const value = useMemo(
        () => ({
            activeSession,
            preferences,
            dailySummary,
            breakSuggestion,
            selectedTodoId,
            setSelectedTodoId,
            loading,
            actionLoading,
            error,
            setError,
            notice,
            setNotice,
            remainingSeconds,
            pendingSoundEvent,
            historyRevision,
            refreshFocusState,
            startSession,
            pauseSession,
            resumeSession,
            endSession,
            updatePreferences,
            dismissBreakSuggestion,
            unlockAndPlayPendingSound,
        }),
        [
            activeSession,
            preferences,
            dailySummary,
            breakSuggestion,
            selectedTodoId,
            loading,
            actionLoading,
            error,
            notice,
            remainingSeconds,
            pendingSoundEvent,
            historyRevision,
            refreshFocusState,
            startSession,
            pauseSession,
            resumeSession,
            endSession,
            updatePreferences,
            dismissBreakSuggestion,
            unlockAndPlayPendingSound,
        ]
    );

    return (
        <FocusContext.Provider value={value}>{children}</FocusContext.Provider>
    );
}

export function useFocus() {
    const context = useContext(FocusContext);
    if (!context) {
        throw new Error("useFocus must be used inside FocusProvider");
    }
    return context;
}
