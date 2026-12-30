import { useEffect, useState } from "react";
import api from "../lib/api";
import { formatDurationFromSeconds } from "../utils/formatDuration";
import "./FocusWeeklyReport.css";

function ClockIcon() {
    return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <polyline points="12 7 12 12 15.5 14" />
        </svg>
    );
}

function CheckCircleIcon() {
    return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <polyline points="9 12.5 11 14.5 15.5 10" />
        </svg>
    );
}

function ActivityChartIcon() {
    return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="22 12 18 12 15 20 9 4 6 12 2 12" />
        </svg>
    );
}

function TrophyIcon() {
    return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
            <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
            <path d="M4 22h16" />
            <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
            <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
            <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
        </svg>
    );
}

function FocusWeeklyReport({ refreshKey = 0, title = "Weekly Focus Report" }) {
    const [report, setReport] = useState(null);
    const [error, setError] = useState("");

    useEffect(() => {
        let active = true;

        const loadWeeklyReport = async () => {
            try {
                const res = await api.get("/api/focus/weekly-report");
                if (active) {
                    setError("");
                    setReport(res.data);
                }
            } catch (err) {
                if (active) {
                    setError(
                        err?.response?.data?.message ||
                            "Unable to load weekly focus report."
                    );
                }
            }
        };

        loadWeeklyReport();

        return () => {
            active = false;
        };
    }, [refreshKey]);

    if (!report && !error) {
        return (
            <section className="tf-surface-panel focus-weekly-section">
                <div className="focus-weekly-header">
                    <div>
                        <h3>{title}</h3>
                        <p className="focus-weekly-subtitle">
                            Loading weekly focus statistics...
                        </p>
                    </div>
                </div>
            </section>
        );
    }

    if (error && !report) {
        return (
            <section className="tf-surface-panel focus-weekly-section">
                <div className="focus-weekly-header">
                    <div>
                        <h3>{title}</h3>
                        <p className="focus-weekly-subtitle">{error}</p>
                    </div>
                </div>
            </section>
        );
    }

    const dailyBreakdown = report?.daily_breakdown || [];
    const byTask = report?.by_task || [];
    const maxSeconds = Math.max(
        1,
        ...dailyBreakdown.map((item) => Number(item.focused_seconds) || 0)
    );
    const bestDay = report?.best_day;

    const totalFocusedSeconds = Number(report?.total_focused_seconds) || 0;
    const averageDailySeconds =
        report?.average_daily_seconds !== undefined
            ? Number(report.average_daily_seconds) || 0
            : Math.round((Number(report?.average_daily_minutes) || 0) * 60);
    const totalBreakSeconds =
        report?.total_break_seconds !== undefined
            ? Number(report.total_break_seconds) || 0
            : Math.round((Number(report?.total_break_minutes) || 0) * 60);

    return (
        <section className="tf-surface-panel focus-weekly-section">
            <div className="focus-weekly-header">
                <div>
                    <h3>{title}</h3>
                    <p className="focus-weekly-subtitle">
                        Calculated from actual focused seconds — breaks and paused durations are excluded.
                    </p>
                </div>
                {report?.week_start && report?.week_end && (
                    <span className="focus-weekly-range-badge">
                        {report.week_start} to {report.week_end}
                    </span>
                )}
            </div>

            <div className="focus-weekly-stats-grid">
                <article className="tf-metric-card">
                    <div className="tf-metric-top">
                        <span className="tf-metric-label">Total Focus This Week</span>
                        <span className="tf-metric-icon">
                            <ClockIcon />
                        </span>
                    </div>
                    <strong className="tf-metric-value">
                        {formatDurationFromSeconds(totalFocusedSeconds)}
                    </strong>
                    <small className="tf-metric-caption">
                        {totalFocusedSeconds > 0
                            ? `${totalFocusedSeconds} seconds recorded`
                            : "No focus time logged yet"}
                    </small>
                </article>

                <article className="tf-metric-card">
                    <div className="tf-metric-top">
                        <span className="tf-metric-label">Completed Sessions</span>
                        <span className="tf-metric-icon">
                            <CheckCircleIcon />
                        </span>
                    </div>
                    <strong className="tf-metric-value">
                        {report?.completed_sessions_count ?? 0}
                    </strong>
                    <small className="tf-metric-caption">
                        Finished Pomodoro focus blocks
                    </small>
                </article>

                <article className="tf-metric-card">
                    <div className="tf-metric-top">
                        <span className="tf-metric-label">Average Daily Focus</span>
                        <span className="tf-metric-icon">
                            <ActivityChartIcon />
                        </span>
                    </div>
                    <strong className="tf-metric-value">
                        {formatDurationFromSeconds(averageDailySeconds)}
                    </strong>
                    <small className="tf-metric-caption">
                        Average across elapsed days this week
                    </small>
                </article>

                <article className="tf-metric-card">
                    <div className="tf-metric-top">
                        <span className="tf-metric-label">Best Day</span>
                        <span className="tf-metric-icon">
                            <TrophyIcon />
                        </span>
                    </div>
                    <strong className="tf-metric-value">
                        {bestDay ? bestDay.day : "—"}
                    </strong>
                    <small className="tf-metric-caption">
                        {bestDay
                            ? `${formatDurationFromSeconds(bestDay.focused_seconds)} (${bestDay.date})`
                            : "No completed focus yet"}
                    </small>
                </article>
            </div>

            <div className="focus-weekly-grid">
                <div className="focus-weekly-card">
                    <h4>Daily Focused Time (Mon - Sun)</h4>
                    <div
                        className="focus-weekly-bars"
                        role="img"
                        aria-label="Weekly daily focused time bar chart"
                    >
                        {dailyBreakdown.map((item) => {
                            const secs = Number(item.focused_seconds) || 0;
                            const heightPercent =
                                secs > 0
                                    ? Math.max(8, Math.round((secs / maxSeconds) * 100))
                                    : 0;
                            const barLabel =
                                secs === 0 ? "0m" : formatDurationFromSeconds(secs);

                            return (
                                <div
                                    key={item.date}
                                    className="focus-weekly-bar-col"
                                    title={`${item.day} (${item.date}): ${formatDurationFromSeconds(
                                        secs
                                    )}, ${item.completed_sessions} completed sessions`}
                                >
                                    <span className="focus-weekly-bar-value">
                                        {barLabel}
                                    </span>
                                    <div className="focus-weekly-bar-track">
                                        <div
                                            className={`focus-weekly-bar-fill ${
                                                secs === 0 ? "is-empty" : ""
                                            }`}
                                            style={{ height: `${heightPercent}%` }}
                                        />
                                    </div>
                                    <span className="focus-weekly-bar-day">{item.day}</span>
                                </div>
                            );
                        })}
                    </div>
                    <div className="focus-weekly-legend">
                        <span>
                            Focus time:{" "}
                            <strong>{formatDurationFromSeconds(totalFocusedSeconds)}</strong>
                        </span>
                        <span>
                            Break time (separate):{" "}
                            <strong>
                                {formatDurationFromSeconds(totalBreakSeconds)} (
                                {report?.break_sessions_count ?? 0} breaks)
                            </strong>
                        </span>
                    </div>
                </div>

                <div className="focus-weekly-card">
                    <h4>Focused Time by Task</h4>
                    {byTask.length === 0 ? (
                        <p className="focus-weekly-empty">
                            No task focus time recorded for this week yet.
                        </p>
                    ) : (
                        <div className="focus-weekly-task-list">
                            {byTask.map((row) => (
                                <div
                                    key={row.todo_id ?? "general-focus"}
                                    className="focus-weekly-task-row"
                                >
                                    <span className="focus-weekly-task-name">
                                        {row.title}
                                    </span>
                                    <span className="focus-weekly-task-meta">
                                        <span>
                                            {row.sessions_count}{" "}
                                            {row.sessions_count === 1
                                                ? "session"
                                                : "sessions"}
                                        </span>
                                        <span className="focus-weekly-task-duration">
                                            {formatDurationFromSeconds(row.focused_seconds)}
                                        </span>
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
}

export default FocusWeeklyReport;
