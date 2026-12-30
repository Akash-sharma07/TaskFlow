import { useEffect, useMemo, useState } from "react";
import api from "../lib/api";
import { useFocus } from "../context/FocusContext";
import { useTodos } from "../context/TodosContext";
import FocusWeeklyReport from "../components/FocusWeeklyReport";
import DurationPicker from "../components/DurationPicker";
import {
    formatClockTime,
    formatDurationFromMinutes,
    formatDurationFromSeconds,
} from "../utils/formatDuration";
import "./FocusMode.css";

const FOCUS_QUICK_PRESETS = [25, 50, 60, 90, 120];
const DAILY_GOAL_PRESETS = [60, 90, 120];

function getSessionLabel(sessionType) {
    if (sessionType === "short_break") return "Short Break";
    if (sessionType === "long_break") return "Long Break";
    return "Focus Session";
}

function FocusMode() {
    const { todos } = useTodos();
    const {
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
        startSession,
        pauseSession,
        resumeSession,
        endSession,
        updatePreferences,
        dismissBreakSuggestion,
        unlockAndPlayPendingSound,
    } = useFocus();

    const [sessionTypeInput, setSessionTypeInput] = useState("focus");
    const [draftSessionMinutes, setDraftSessionMinutes] = useState(null);
    const [draftBreakMinutes, setDraftBreakMinutes] = useState(null);
    const [confirmEnd, setConfirmEnd] = useState(false);
    const [distractionFree, setDistractionFree] = useState(true);

    // Goal & settings draft overrides (null means track saved backend preferences)
    const [draftGoalMinutes, setDraftGoalMinutes] = useState(null);
    const [draftFocusPrefMinutes, setDraftFocusPrefMinutes] = useState(null);
    const [draftShortBreakPref, setDraftShortBreakPref] = useState(null);
    const [draftLongBreakPref, setDraftLongBreakPref] = useState(null);
    const [draftReminderTime, setDraftReminderTime] = useState(null);
    const [savingPrefs, setSavingPrefs] = useState(false);

    // History state
    const [historyData, setHistoryData] = useState({
        sessions: [],
        daily_totals: [],
        total_sessions: 0,
        has_more: false,
    });
    const [historyLoading, setHistoryLoading] = useState(false);
    const [showAllHistory, setShowAllHistory] = useState(false);

    // Derived current form values without effect-cascading state updates
    const focusDurationMinutes =
        draftSessionMinutes ?? (Number(preferences.focus_duration_minutes) || 25);

    const breakDurationMinutes =
        draftBreakMinutes ??
        (sessionTypeInput === "short_break"
            ? Number(preferences.short_break_minutes) || 5
            : Number(preferences.long_break_minutes) || 15);

    const selectedMinutesForTab =
        sessionTypeInput === "focus" ? focusDurationMinutes : Number(breakDurationMinutes) || 5;

    const goalMinutesValue =
        draftGoalMinutes ?? (Number(preferences.daily_goal_minutes) || 120);
    const focusPrefValue =
        draftFocusPrefMinutes ?? (Number(preferences.focus_duration_minutes) || 25);
    const shortBreakPrefValue =
        draftShortBreakPref ?? String(preferences.short_break_minutes || 5);
    const longBreakPrefValue =
        draftLongBreakPref ?? String(preferences.long_break_minutes || 15);
    const reminderTimeValue =
        draftReminderTime ?? String(preferences.reminder_time || "09:00").slice(0, 5);

    // Load focus session history (5 initially; full history when expanded)
    useEffect(() => {
        let active = true;

        const fetchHistory = async () => {
            setHistoryLoading(true);
            try {
                if (!showAllHistory) {
                    const res = await api.get("/api/focus/history?limit=5");
                    if (active) {
                        const sessions = res.data?.sessions || [];
                        setHistoryData({
                            sessions,
                            daily_totals: res.data?.daily_totals || [],
                            total_sessions:
                                Number(res.data?.total_sessions) || sessions.length,
                            has_more: Boolean(res.data?.has_more),
                        });
                    }
                    return;
                }

                // When expanded, fetch all pages in 100-item chunks
                const allSessions = [];
                let dailyTotals = [];
                let totalSessions = 0;
                let offset = 0;
                let hasMore = true;

                while (hasMore && active) {
                    const res = await api.get(
                        `/api/focus/history?limit=100&offset=${offset}`
                    );
                    const batch = res.data?.sessions || [];
                    if (offset === 0) {
                        dailyTotals = res.data?.daily_totals || [];
                    }
                    totalSessions =
                        Number(res.data?.total_sessions) || allSessions.length + batch.length;
                    allSessions.push(...batch);
                    hasMore = Boolean(res.data?.has_more) && batch.length > 0;
                    offset += batch.length;
                }

                if (active) {
                    const seenIds = new Set();
                    const deduped = allSessions.filter((item) => {
                        if (seenIds.has(item.id)) return false;
                        seenIds.add(item.id);
                        return true;
                    });
                    setHistoryData({
                        sessions: deduped,
                        daily_totals: dailyTotals,
                        total_sessions: Math.max(totalSessions, deduped.length),
                        has_more: false,
                    });
                }
            } catch {
                // Keep UI usable even if history refresh briefly fails
            } finally {
                if (active) {
                    setHistoryLoading(false);
                }
            }
        };

        fetchHistory();

        return () => {
            active = false;
        };
    }, [historyRevision, showAllHistory]);

    const handleToggleHistoryView = () => {
        if (historyLoading) return;
        setShowAllHistory((prev) => !prev);
    };

    const pendingTodos = useMemo(
        () => todos.filter((item) => !item.is_completed),
        [todos]
    );

    const effectiveSelectedTodoId = useMemo(() => {
        if (!selectedTodoId) return "";
        const stillPending = pendingTodos.some(
            (item) => String(item.id) === String(selectedTodoId)
        );
        return stillPending ? String(selectedTodoId) : "";
    }, [pendingTodos, selectedTodoId]);

    const selectedPendingTodo = useMemo(
        () =>
            pendingTodos.find(
                (item) => String(item.id) === String(effectiveSelectedTodoId)
            ) || null,
        [pendingTodos, effectiveSelectedTodoId]
    );

    const activeSessionType = activeSession?.session_type || sessionTypeInput;
    const isBreakSession =
        activeSessionType === "short_break" || activeSessionType === "long_break";

    const maxSetupMinutes =
        sessionTypeInput === "focus"
            ? 240
            : sessionTypeInput === "short_break"
            ? 60
            : 90;

    const plannedSeconds = activeSession
        ? Number(activeSession.planned_duration_seconds) || 0
        : Math.max(1, Math.min(maxSetupMinutes, Number(selectedMinutesForTab) || 25)) * 60;

    const displayedSeconds = activeSession ? remainingSeconds : plannedSeconds;
    const progressRatio = activeSession
        ? Math.min(
              100,
              Math.max(
                  0,
                  Math.round(
                      ((plannedSeconds - displayedSeconds) / Math.max(1, plannedSeconds)) *
                          100
                  )
              )
          )
        : 0;

    const cycleCount = Number(preferences.completed_focus_in_cycle) || 0;
    const isImmersiveActive = Boolean(activeSession && distractionFree);
    const showEndConfirm = Boolean(activeSession && confirmEnd);

    const handleSelectPresetType = (nextType) => {
        if (activeSession) return;
        setSessionTypeInput(nextType);
        setDraftBreakMinutes(null);
        if (nextType === "focus") {
            setDraftSessionMinutes(null);
        }
    };

    const handleSelectQuickFocusPreset = (presetMinutes) => {
        if (activeSession || sessionTypeInput !== "focus") return;
        setDraftSessionMinutes(presetMinutes);
        setError("");
    };

    const handleResetSetup = () => {
        if (activeSession) return;
        setSessionTypeInput("focus");
        setDraftSessionMinutes(null);
        setDraftBreakMinutes(null);
        setSelectedTodoId("");
        setError("");
        setNotice("");
    };

    const handleStartSession = async (e) => {
        e.preventDefault();
        if (activeSession || actionLoading) return;

        const mins =
            sessionTypeInput === "focus"
                ? Math.round(Number(focusDurationMinutes))
                : parseInt(breakDurationMinutes, 10);

        if (!Number.isInteger(mins) || mins < 1 || mins > maxSetupMinutes) {
            setError(
                `Please select a duration between 1 and ${maxSetupMinutes} minutes.`
            );
            return;
        }

        const ok = await startSession({
            sessionType: sessionTypeInput,
            todoId:
                sessionTypeInput === "focus" && effectiveSelectedTodoId
                    ? Number(effectiveSelectedTodoId)
                    : null,
            durationMinutes: mins,
        });

        if (ok) {
            setConfirmEnd(false);
            setDistractionFree(true);
        }
    };

    const handleStartSuggestedBreak = async () => {
        if (!breakSuggestion || activeSession || actionLoading) return;
        const ok = await startSession({
            sessionType: breakSuggestion.session_type,
            todoId: null,
            durationMinutes: breakSuggestion.duration_minutes,
        });
        if (ok) {
            setConfirmEnd(false);
            setDistractionFree(true);
        }
    };

    const handleStartNextFocusAfterBreak = async () => {
        if (activeSession || actionLoading) return;
        dismissBreakSuggestion();
        const ok = await startSession({
            sessionType: "focus",
            todoId: effectiveSelectedTodoId ? Number(effectiveSelectedTodoId) : null,
            durationMinutes: preferences.focus_duration_minutes || 25,
        });
        if (ok) {
            setConfirmEnd(false);
            setDistractionFree(true);
        }
    };

    const handleConfirmEnd = async () => {
        const ok = await endSession();
        if (ok) {
            setConfirmEnd(false);
        }
    };

    const handleSaveGoal = async (e) => {
        e.preventDefault();
        const mins = Math.round(Number(goalMinutesValue));
        if (!Number.isInteger(mins) || mins < 5 || mins > 720) {
            setError("Daily focus goal must be between 5 minutes and 12 hours.");
            return;
        }
        setSavingPrefs(true);
        const ok = await updatePreferences({ daily_goal_minutes: mins });
        if (ok) {
            setDraftGoalMinutes(null);
        }
        setSavingPrefs(false);
    };

    const handleQuickGoal = async (mins) => {
        setDraftGoalMinutes(mins);
        setSavingPrefs(true);
        const ok = await updatePreferences({ daily_goal_minutes: mins });
        if (ok) {
            setDraftGoalMinutes(null);
        }
        setSavingPrefs(false);
    };

    const handleToggleSound = async () => {
        await updatePreferences({ sound_enabled: !preferences.sound_enabled });
    };

    const handleToggleReminder = async () => {
        const nextEnabled = !preferences.reminder_enabled;
        if (
            nextEnabled &&
            typeof window !== "undefined" &&
            "Notification" in window &&
            Notification.permission === "default"
        ) {
            try {
                await Notification.requestPermission();
            } catch {
                // Ignore permission prompt errors
            }
        }
        await updatePreferences({ reminder_enabled: nextEnabled });
    };

    const handleSaveSettings = async (e) => {
        e.preventDefault();
        const fMins = Math.round(Number(focusPrefValue));
        const sbMins = parseInt(shortBreakPrefValue, 10);
        const lbMins = parseInt(longBreakPrefValue, 10);

        if (
            !Number.isInteger(fMins) ||
            fMins < 1 ||
            fMins > 240 ||
            !Number.isInteger(sbMins) ||
            sbMins < 1 ||
            sbMins > 60 ||
            !Number.isInteger(lbMins) ||
            lbMins < 1 ||
            lbMins > 90
        ) {
            setError(
                "Durations must be valid integers (Focus 1 min-4h, Short Break 1-60m, Long Break 1-90m)."
            );
            return;
        }

        setSavingPrefs(true);
        const ok = await updatePreferences({
            focus_duration_minutes: fMins,
            short_break_minutes: sbMins,
            long_break_minutes: lbMins,
            reminder_time: reminderTimeValue || "09:00",
        });
        if (ok) {
            setDraftFocusPrefMinutes(null);
            setDraftShortBreakPref(null);
            setDraftLongBreakPref(null);
            setDraftReminderTime(null);
            setDraftSessionMinutes(null);
        }
        setSavingPrefs(false);
    };

    const dailyGoalSeconds = (Number(dailySummary.daily_goal_minutes) || 120) * 60;
    const focusedTodaySeconds = Number(dailySummary.focused_seconds) || 0;
    const remainingTodaySeconds = Math.max(0, dailyGoalSeconds - focusedTodaySeconds);
    const goalProgressPct = Math.min(
        100,
        Math.max(0, Number(dailySummary.progress_percent) || 0)
    );
    const isCustomFocusSelected = !FOCUS_QUICK_PRESETS.includes(focusDurationMinutes);

    return (
        <main className="page-container focus-page">
            <div className="focus-header-row">
                <div>
                    <h2>Focus Mode</h2>
                    <p className="focus-header-subtitle">
                        Stay concentrated with reliable Pomodoro timers, break cycles, and task time tracking.
                    </p>
                </div>

                <div className="focus-header-actions">
                    <button
                        type="button"
                        className={`focus-toggle-pill ${
                            preferences.sound_enabled ? "is-active" : ""
                        }`}
                        onClick={handleToggleSound}
                    >
                        {preferences.sound_enabled ? "Sound: On" : "Sound: Off"}
                    </button>

                    {activeSession && (
                        <button
                            type="button"
                            className={`focus-toggle-pill ${
                                distractionFree ? "is-active" : ""
                            }`}
                            onClick={() => setDistractionFree((prev) => !prev)}
                        >
                            {distractionFree
                                ? "Show Productivity & Settings"
                                : "Distraction-Free View"}
                        </button>
                    )}
                </div>
            </div>

            {error && <div className="notification error-message">{error}</div>}
            {notice && <div className="notification success-message">{notice}</div>}

            {pendingSoundEvent && preferences.sound_enabled && (
                <div className="focus-audio-unlock-banner" role="status">
                    <div className="focus-audio-unlock-copy">
                        <strong>Sound alert waiting after page reload</strong>
                        <span>
                            Browser autoplay paused audio. Click the button to unlock sound and play the alert.
                        </span>
                    </div>
                    <button
                        type="button"
                        className="primary-button"
                        onClick={unlockAndPlayPendingSound}
                    >
                        Enable & Play Alert
                    </button>
                </div>
            )}

            {!activeSession && breakSuggestion && (
                <div className="focus-break-banner" role="status">
                    <div className="focus-break-banner-text">
                        <strong>
                            {breakSuggestion.session_type === "long_break"
                                ? "Great cycle! Time for a Long Break."
                                : "Focus complete! Take a Short Break."}
                        </strong>
                        <span>
                            Suggested: {formatDurationFromMinutes(breakSuggestion.duration_minutes)} (
                            {breakSuggestion.completed_focus_in_cycle}/4 Pomodoro sessions in current cycle).
                        </span>
                    </div>
                    <div className="focus-break-banner-actions">
                        <button
                            type="button"
                            className="primary-button"
                            disabled={actionLoading}
                            onClick={handleStartSuggestedBreak}
                        >
                            Start {getSessionLabel(breakSuggestion.session_type)}
                        </button>
                        <button
                            type="button"
                            className="cancel-button"
                            disabled={actionLoading}
                            onClick={handleStartNextFocusAfterBreak}
                        >
                            Skip Break & Start Focus
                        </button>
                        <button
                            type="button"
                            className="action-button"
                            disabled={actionLoading}
                            onClick={dismissBreakSuggestion}
                        >
                            Dismiss
                        </button>
                    </div>
                </div>
            )}

            <section
                className={`focus-main-grid ${
                    isImmersiveActive ? "is-distraction-free" : ""
                }`}
            >
                {/* Pomodoro Timer Panel */}
                <div
                    className={`tf-surface-panel focus-timer-panel ${
                        isImmersiveActive ? "is-immersive" : ""
                    }`}
                >
                    <div
                        className="focus-preset-tabs"
                        role="tablist"
                        aria-label="Focus session types"
                    >
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeSessionType === "focus"}
                            className={`focus-preset-tab ${
                                activeSessionType === "focus" ? "is-selected" : ""
                            }`}
                            disabled={Boolean(activeSession)}
                            onClick={() => handleSelectPresetType("focus")}
                        >
                            Focus ({formatDurationFromMinutes(preferences.focus_duration_minutes)})
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeSessionType === "short_break"}
                            className={`focus-preset-tab ${
                                activeSessionType === "short_break" ? "is-selected" : ""
                            }`}
                            disabled={Boolean(activeSession)}
                            onClick={() => handleSelectPresetType("short_break")}
                        >
                            Short Break ({formatDurationFromMinutes(preferences.short_break_minutes)})
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeSessionType === "long_break"}
                            className={`focus-preset-tab ${
                                activeSessionType === "long_break" ? "is-selected" : ""
                            }`}
                            disabled={Boolean(activeSession)}
                            onClick={() => handleSelectPresetType("long_break")}
                        >
                            Long Break ({formatDurationFromMinutes(preferences.long_break_minutes)})
                        </button>
                    </div>

                    <div className="focus-session-badges">
                        <span
                            className={`focus-type-badge ${
                                isBreakSession ? "is-break" : ""
                            }`}
                        >
                            {getSessionLabel(activeSessionType)}
                        </span>
                        <span
                            className={`focus-status-badge ${
                                activeSession?.status === "running"
                                    ? "is-running"
                                    : activeSession?.status === "paused"
                                    ? "is-paused"
                                    : ""
                            }`}
                        >
                            {loading
                                ? "Syncing..."
                                : activeSession
                                ? activeSession.status === "paused"
                                    ? "Paused"
                                    : "Active"
                                : "Ready"}
                        </span>
                    </div>

                    <div className="focus-clock-wrap">
                        <div className="focus-clock-readout" aria-live="polite">
                            {formatClockTime(displayedSeconds)}
                        </div>

                        {activeSession ? (
                            <div className="focus-active-task-box">
                                <span className="focus-active-task-label">
                                    {activeSessionType === "focus"
                                        ? "Focusing On"
                                        : "Break Mode"}
                                </span>
                                <span className="focus-active-task-title">
                                    {activeSessionType === "focus"
                                        ? activeSession.todo?.title || "General Focus Session"
                                        : "Recharge before your next focus session"}
                                </span>
                                {activeSession.todo && (
                                    <div className="focus-active-task-meta">
                                        <span>
                                            Priority:{" "}
                                            <strong>
                                                {String(
                                                    activeSession.todo.priority || "medium"
                                                ).toUpperCase()}
                                            </strong>
                                        </span>
                                        {activeSession.todo.category && (
                                            <span>
                                                Category:{" "}
                                                <strong>{activeSession.todo.category}</strong>
                                            </span>
                                        )}
                                        {activeSession.todo.due_date && (
                                            <span>
                                                Due:{" "}
                                                <strong>{activeSession.todo.due_date}</strong>
                                            </span>
                                        )}
                                    </div>
                                )}
                            </div>
                        ) : (
                            sessionTypeInput === "focus" &&
                            selectedPendingTodo && (
                                <div className="focus-active-task-box">
                                    <span className="focus-active-task-label">
                                        Selected Task
                                    </span>
                                    <span className="focus-active-task-title">
                                        {selectedPendingTodo.title}
                                    </span>
                                    <div className="focus-active-task-meta">
                                        <span>
                                            Priority:{" "}
                                            <strong>
                                                {String(
                                                    selectedPendingTodo.priority || "medium"
                                                ).toUpperCase()}
                                            </strong>
                                        </span>
                                        {selectedPendingTodo.category && (
                                            <span>
                                                Category:{" "}
                                                <strong>{selectedPendingTodo.category}</strong>
                                            </span>
                                        )}
                                        {selectedPendingTodo.due_date && (
                                            <span>
                                                Due:{" "}
                                                <strong>{selectedPendingTodo.due_date}</strong>
                                            </span>
                                        )}
                                    </div>
                                </div>
                            )
                        )}
                    </div>

                    <div className="focus-progress-section">
                        <div className="focus-progress-track" aria-label="Session progress">
                            <div
                                className={`focus-progress-fill ${
                                    isBreakSession ? "is-break" : ""
                                }`}
                                style={{ width: `${progressRatio}%` }}
                            />
                        </div>

                        <div className="focus-cycle-row">
                            <span>
                                Session Progress: <strong>{progressRatio}%</strong>
                            </span>
                            <span className="focus-cycle-dots">
                                <span>Pomodoro Cycle ({cycleCount}/4):</span>
                                {[1, 2, 3, 4].map((step) => (
                                    <span
                                        key={step}
                                        className={`focus-cycle-dot ${
                                            cycleCount >= step ? "is-filled" : ""
                                        }`}
                                        aria-hidden="true"
                                    />
                                ))}
                            </span>
                        </div>
                    </div>

                    {!activeSession ? (
                        <form onSubmit={handleStartSession} className="focus-setup-form">
                            <div className="focus-field">
                                <label htmlFor="focus-task-select">
                                    Link to Task (Optional)
                                </label>
                                <select
                                    id="focus-task-select"
                                    value={effectiveSelectedTodoId}
                                    disabled={sessionTypeInput !== "focus"}
                                    onChange={(e) => setSelectedTodoId(e.target.value)}
                                >
                                    <option value="">
                                        General Focus (No specific task)
                                    </option>
                                    {pendingTodos.map((item) => (
                                        <option key={item.id} value={String(item.id)}>
                                            {item.title} (
                                            {String(item.priority || "medium").toUpperCase()}
                                            {item.due_date ? ` - ${item.due_date}` : ""})
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {sessionTypeInput === "focus" ? (
                                <div className="focus-setup-block">
                                    <div
                                        className="focus-duration-presets"
                                        role="group"
                                        aria-label="Quick focus duration presets"
                                    >
                                        {FOCUS_QUICK_PRESETS.map((presetMins) => (
                                            <button
                                                key={presetMins}
                                                type="button"
                                                className={`focus-duration-chip ${
                                                    focusDurationMinutes === presetMins
                                                        ? "is-active"
                                                        : ""
                                                }`}
                                                onClick={() =>
                                                    handleSelectQuickFocusPreset(presetMins)
                                                }
                                            >
                                                {formatDurationFromMinutes(presetMins)}
                                            </button>
                                        ))}
                                        {isCustomFocusSelected && (
                                            <span className="focus-duration-chip is-active">
                                                Custom
                                            </span>
                                        )}
                                    </div>

                                    <DurationPicker
                                        idPrefix="focus-session-duration"
                                        label="Session Duration"
                                        valueMinutes={focusDurationMinutes}
                                        minMinutes={1}
                                        maxMinutes={240}
                                        onChange={(nextMins) => {
                                            setDraftSessionMinutes(nextMins);
                                            setError("");
                                        }}
                                    />
                                </div>
                            ) : (
                                <div className="focus-field">
                                    <label htmlFor="focus-break-minutes">
                                        Break Duration (Minutes)
                                    </label>
                                    <input
                                        id="focus-break-minutes"
                                        type="number"
                                        min="1"
                                        max={maxSetupMinutes}
                                        value={breakDurationMinutes}
                                        onChange={(e) => setDraftBreakMinutes(e.target.value)}
                                    />
                                </div>
                            )}

                            <div className="focus-controls-row">
                                <button
                                    type="submit"
                                    className="primary-button focus-start-btn"
                                    disabled={actionLoading || loading}
                                >
                                    {actionLoading
                                        ? "Starting..."
                                        : `Start ${getSessionLabel(sessionTypeInput)}`}
                                </button>
                                <button
                                    type="button"
                                    className="cancel-button"
                                    disabled={actionLoading}
                                    onClick={handleResetSetup}
                                >
                                    Reset
                                </button>
                            </div>
                        </form>
                    ) : (
                        <>
                            <div className="focus-controls-row is-centered">
                                {activeSession.status === "running" ? (
                                    <button
                                        type="button"
                                        className="primary-button"
                                        disabled={actionLoading}
                                        onClick={pauseSession}
                                    >
                                        {actionLoading ? "Pausing..." : "Pause"}
                                    </button>
                                ) : (
                                    <button
                                        type="button"
                                        className="primary-button"
                                        disabled={actionLoading}
                                        onClick={resumeSession}
                                    >
                                        {actionLoading ? "Resuming..." : "Resume"}
                                    </button>
                                )}

                                {!showEndConfirm && (
                                    <button
                                        type="button"
                                        className="focus-danger-btn"
                                        disabled={actionLoading}
                                        onClick={() => setConfirmEnd(true)}
                                    >
                                        End Session
                                    </button>
                                )}
                            </div>

                            {showEndConfirm && (
                                <div className="focus-end-confirm-box" role="alert">
                                    <span>
                                        End this session early? Elapsed focus time will be saved as{" "}
                                        <strong>
                                            {activeSession.session_type === "focus"
                                                ? "interrupted"
                                                : "cancelled"}
                                        </strong>{" "}
                                        and will not advance your Pomodoro cycle.
                                    </span>
                                    <div className="focus-end-confirm-actions">
                                        <button
                                            type="button"
                                            className="focus-danger-btn"
                                            disabled={actionLoading}
                                            onClick={handleConfirmEnd}
                                        >
                                            Confirm End
                                        </button>
                                        <button
                                            type="button"
                                            className="cancel-button"
                                            disabled={actionLoading}
                                            onClick={() => setConfirmEnd(false)}
                                        >
                                            Keep Going
                                        </button>
                                    </div>
                                </div>
                            )}
                        </>
                    )}
                </div>

                {/* Daily Focus Goal Card (hidden only in distraction-free mode while active) */}
                {!isImmersiveActive && (
                    <div className="tf-surface-panel focus-goal-panel">
                        <div className="focus-panel-title-row">
                            <div>
                                <h3>Daily Focus Goal</h3>
                                <p className="focus-panel-subtitle">
                                    Calculated from actual focused seconds (breaks & pauses excluded).
                                </p>
                            </div>
                        </div>

                        <div className="focus-goal-metrics">
                            <div className="focus-goal-metric">
                                <span className="focus-goal-metric-label">Daily Goal</span>
                                <span className="focus-goal-metric-value">
                                    {formatDurationFromMinutes(dailySummary.daily_goal_minutes)}
                                </span>
                            </div>
                            <div className="focus-goal-metric">
                                <span className="focus-goal-metric-label">Focused Today</span>
                                <span className="focus-goal-metric-value">
                                    {formatDurationFromSeconds(focusedTodaySeconds)}
                                </span>
                            </div>
                            <div className="focus-goal-metric">
                                <span className="focus-goal-metric-label">Remaining</span>
                                <span className="focus-goal-metric-value">
                                    {formatDurationFromSeconds(remainingTodaySeconds)}
                                </span>
                            </div>
                            <div className="focus-goal-metric">
                                <span className="focus-goal-metric-label">Completed</span>
                                <span className="focus-goal-metric-value">
                                    {dailySummary.completed_sessions_count} sessions
                                </span>
                            </div>
                        </div>

                        <div className="focus-goal-progress-wrap">
                            <div className="focus-goal-progress-labels">
                                <span>Today&apos;s Goal Progress</span>
                                <strong>{dailySummary.progress_percent}%</strong>
                            </div>
                            <div className="focus-progress-track">
                                <div
                                    className="focus-progress-fill"
                                    style={{ width: `${goalProgressPct}%` }}
                                />
                            </div>
                        </div>

                        <div className="focus-goal-controls">
                            <div className="focus-goal-presets">
                                {DAILY_GOAL_PRESETS.map((presetMins) => (
                                    <button
                                        key={presetMins}
                                        type="button"
                                        disabled={savingPrefs}
                                        className={`focus-goal-preset-btn ${
                                            Number(preferences.daily_goal_minutes) === presetMins
                                                ? "is-active"
                                                : ""
                                        }`}
                                        onClick={() => handleQuickGoal(presetMins)}
                                    >
                                        {formatDurationFromMinutes(presetMins)}
                                    </button>
                                ))}
                            </div>

                            <form onSubmit={handleSaveGoal} className="focus-goal-form">
                                <DurationPicker
                                    idPrefix="daily-goal-custom"
                                    label="Custom Daily Goal"
                                    valueMinutes={goalMinutesValue}
                                    minMinutes={5}
                                    maxMinutes={720}
                                    disabled={savingPrefs}
                                    onChange={(nextMins) => setDraftGoalMinutes(nextMins)}
                                />
                                <button
                                    type="submit"
                                    className="primary-button"
                                    disabled={savingPrefs}
                                >
                                    Save Goal
                                </button>
                            </form>
                        </div>
                    </div>
                )}
            </section>

            {/* Weekly Focus Report + History + Settings (hidden in distraction-free mode while active) */}
            {!isImmersiveActive && (
                <>
                    <FocusWeeklyReport refreshKey={historyRevision} />

                    <section className="focus-bottom-grid">
                        {/* Recent Focus History */}
                        <div className="tf-surface-panel focus-history-panel">
                            <div className="focus-panel-title-row">
                                <div>
                                    <h3>Recent Focus History</h3>
                                    <p className="focus-panel-subtitle">
                                        Persisted in PostgreSQL — break durations are kept separate from focused time.
                                    </p>
                                </div>
                            </div>

                            {historyData.daily_totals.length > 0 && (
                                <div className="focus-daily-totals-row">
                                    {historyData.daily_totals.slice(0, 5).map((dayItem) => (
                                        <span key={dayItem.date} className="focus-daily-chip">
                                            <strong>{dayItem.date}:</strong>{" "}
                                            {formatDurationFromSeconds(dayItem.focused_seconds)} (
                                            {dayItem.completed_sessions} done)
                                        </span>
                                    ))}
                                </div>
                            )}

                            {(() => {
                                const visibleSessions = showAllHistory
                                    ? historyData.sessions
                                    : historyData.sessions.slice(0, 5);
                                const totalSessionsCount = Math.max(
                                    Number(historyData.total_sessions) || 0,
                                    historyData.sessions.length
                                );
                                const canToggleHistory =
                                    totalSessionsCount > 5 || Boolean(historyData.has_more);

                                if (historyLoading && historyData.sessions.length === 0) {
                                    return (
                                        <p className="empty-state">Loading focus history...</p>
                                    );
                                }

                                if (historyData.sessions.length === 0) {
                                    return (
                                        <p className="empty-state">
                                            No completed or ended focus sessions yet.
                                        </p>
                                    );
                                }

                                return (
                                    <>
                                        <div className="focus-history-list">
                                            {visibleSessions.map((item) => (
                                                <div key={item.id} className="focus-history-item">
                                                    <div className="focus-history-main">
                                                        <span className="focus-history-title">
                                                            {item.session_type === "focus"
                                                                ? item.todo_title || "General Focus"
                                                                : getSessionLabel(item.session_type)}
                                                        </span>
                                                        <div className="focus-history-sub">
                                                            <span>{item.session_date}</span>
                                                            <span>
                                                                Planned:{" "}
                                                                {formatDurationFromMinutes(
                                                                    item.planned_duration_minutes
                                                                )}
                                                            </span>
                                                            <span>
                                                                Type: {getSessionLabel(item.session_type)}
                                                            </span>
                                                        </div>
                                                    </div>
                                                    <div className="focus-history-right">
                                                        <span className="focus-history-duration">
                                                            {item.session_type === "focus"
                                                                ? `${formatDurationFromSeconds(
                                                                      item.actual_focused_seconds
                                                                  )} focused`
                                                                : "0 min focused (Break)"}
                                                        </span>
                                                        <span
                                                            className={`focus-history-status is-${item.status}`}
                                                        >
                                                            {item.status}
                                                        </span>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>

                                        {canToggleHistory && (
                                            <div className="focus-history-actions">
                                                <button
                                                    type="button"
                                                    className="focus-history-toggle-btn"
                                                    disabled={historyLoading}
                                                    onClick={handleToggleHistoryView}
                                                >
                                                    {showAllHistory
                                                        ? historyLoading
                                                            ? "Loading..."
                                                            : "Show Recent"
                                                        : historyLoading
                                                            ? "Loading History..."
                                                            : "View All History"}
                                                </button>
                                            </div>
                                        )}
                                    </>
                                );
                            })()}
                        </div>

                        {/* Timer, Sound, and Daily Reminder Settings */}
                        <div className="tf-surface-panel focus-prefs-panel">
                            <div className="focus-panel-title-row">
                                <div>
                                    <h3>Focus Preferences</h3>
                                    <p className="focus-panel-subtitle">
                                        Configure default durations, subtle audio cues, and daily focus reminders.
                                    </p>
                                </div>
                            </div>

                            <form onSubmit={handleSaveSettings} className="focus-settings-form">
                                <div className="focus-pref-group">
                                    <p className="focus-pref-group-title">Timer Durations</p>

                                    <DurationPicker
                                        idPrefix="pref-focus-default"
                                        label="Default Focus Duration"
                                        valueMinutes={focusPrefValue}
                                        minMinutes={1}
                                        maxMinutes={240}
                                        disabled={savingPrefs}
                                        onChange={(nextMins) =>
                                            setDraftFocusPrefMinutes(nextMins)
                                        }
                                    />

                                    <div className="focus-break-durations-row">
                                        <div className="focus-field">
                                            <label htmlFor="pref-short-mins">
                                                Short Break (min)
                                            </label>
                                            <input
                                                id="pref-short-mins"
                                                type="number"
                                                min="1"
                                                max="60"
                                                value={shortBreakPrefValue}
                                                onChange={(e) =>
                                                    setDraftShortBreakPref(e.target.value)
                                                }
                                            />
                                        </div>
                                        <div className="focus-field">
                                            <label htmlFor="pref-long-mins">
                                                Long Break (min)
                                            </label>
                                            <input
                                                id="pref-long-mins"
                                                type="number"
                                                min="1"
                                                max="90"
                                                value={longBreakPrefValue}
                                                onChange={(e) =>
                                                    setDraftLongBreakPref(e.target.value)
                                                }
                                            />
                                        </div>
                                    </div>
                                </div>

                                <div className="focus-pref-group">
                                    <p className="focus-pref-group-title">Sound Effects</p>
                                    <label className="focus-switch-row">
                                        <div className="focus-switch-copy">
                                            <strong>Subtle Sound Effects</strong>
                                            <span>
                                                Soft Web Audio tones on focus and break transitions.
                                            </span>
                                        </div>
                                        <input
                                            type="checkbox"
                                            aria-label="Enable focus sound effects"
                                            checked={Boolean(preferences.sound_enabled)}
                                            onChange={handleToggleSound}
                                        />
                                    </label>
                                </div>

                                <div className="focus-pref-group">
                                    <p className="focus-pref-group-title">Focus Reminder</p>
                                    <label className="focus-switch-row">
                                        <div className="focus-switch-copy">
                                            <strong>Daily Focus Reminder</strong>
                                            <span>
                                                Browser notification reminding you to begin focusing.
                                            </span>
                                        </div>
                                        <input
                                            type="checkbox"
                                            aria-label="Enable daily focus reminder"
                                            checked={Boolean(preferences.reminder_enabled)}
                                            onChange={handleToggleReminder}
                                        />
                                    </label>

                                    <div className="focus-field">
                                        <label htmlFor="pref-reminder-time">
                                            Daily Focus Reminder Time
                                        </label>
                                        <input
                                            id="pref-reminder-time"
                                            type="time"
                                            value={reminderTimeValue}
                                            onChange={(e) =>
                                                setDraftReminderTime(e.target.value)
                                            }
                                        />
                                    </div>

                                    <p className="focus-reminder-note">
                                        Note: Browser focus reminders and sound cues require TaskFlow to remain open in a browser tab. TaskFlow&apos;s existing task reminders and email alerts remain unaffected.
                                    </p>
                                </div>

                                <button
                                    type="submit"
                                    className="primary-button"
                                    disabled={savingPrefs}
                                >
                                    {savingPrefs ? "Saving..." : "Save Focus Preferences"}
                                </button>
                            </form>
                        </div>
                    </section>
                </>
            )}
        </main>
    );
}

export default FocusMode;
