import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../context/AuthContext";
import api from "../lib/api";
import "../styles/admin-shared.css";
import "./AdminOverview.css";

const RANGE_OPTIONS = [
    { value: "7d", label: "Last 7 Days" },
    { value: "30d", label: "Last 30 Days" },
    { value: "all", label: "All Time" },
];

const CHART_RANGE_OPTIONS = [
    { value: "7d", label: "Last 7 Days" },
    { value: "30d", label: "Last 30 Days" },
];

const ROLE_LABELS = {
    user: "User",
    admin: "Admin",
    super_admin: "Super Admin",
};

const USER_STATUS_LABELS = {
    active: "Active",
    suspended: "Suspended",
};

const FEEDBACK_CATEGORY_LABELS = {
    general: "General Inquiry",
    feedback: "Feedback",
    bug: "Bug Report",
    feature: "Feature Request",
};

const FEEDBACK_STATUS_LABELS = {
    new: "New",
    in_progress: "In Progress",
    resolved: "Resolved",
};

const EVENT_BREAKDOWN_META = [
    { key: "app_visit", label: "App Visits" },
    { key: "task_created", label: "Task Created" },
    { key: "task_updated", label: "Task Updated" },
    { key: "task_completed", label: "Task Completed" },
    { key: "task_deleted", label: "Task Deleted" },
    { key: "focus_started", label: "Focus Started" },
    { key: "focus_completed", label: "Focus Completed" },
    { key: "focus_interrupted", label: "Focus Interrupted" },
];

function formatDate(iso) {
    if (!iso) return "—";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
    }).format(date);
}

function formatDateTime(iso) {
    if (!iso) return "—";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat(undefined, {
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
    }).format(date);
}

function getInitials(name) {
    return (name || "U")
        .split(" ")
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() || "")
        .join("");
}

function getApiError(error, fallback) {
    const errs = error.response?.data?.errors;
    if (errs) {
        const first = Object.values(errs).flat()[0];
        if (first) return first;
    }
    return error.response?.data?.message || error.message || fallback;
}

function AdminOverview({ onNavigate, onOpenFeedback }) {
    const { isSuperAdmin } = useAuth();

    const [range, setRange] = useState("7d");
    const [chartRange, setChartRange] = useState("7d");
    const [overview, setOverview] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [hoveredDay, setHoveredDay] = useState(null);

    const fetchOverview = useCallback(async (selectedRange, selectedChartRange) => {
        setLoading(true);
        try {
            const response = await api.get("/api/admin/overview", {
                params: {
                    range: selectedRange,
                    chart_range: selectedChartRange,
                },
            });
            setOverview(response.data);
            setError("");
        } catch (err) {
            setError(getApiError(err, "Unable to load Admin Overview metrics."));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchOverview(range, chartRange);
    }, [fetchOverview, range, chartRange]);

    const handleMainRangeChange = (nextRange) => {
        setRange(nextRange);
        if (nextRange === "7d") {
            setChartRange("7d");
        } else if (nextRange === "30d" || nextRange === "all") {
            setChartRange("30d");
        }
        setHoveredDay(null);
    };

    const handleChartRangeChange = (nextChartRange) => {
        setChartRange(nextChartRange);
        setHoveredDay(null);
    };

    const stats = overview?.stats || null;
    const chart = overview?.activity_chart || null;
    const recentRegistrations = Array.isArray(overview?.recent_registrations)
        ? overview.recent_registrations
        : [];
    const recentFeedback = Array.isArray(overview?.recent_feedback)
        ? overview.recent_feedback
        : [];
    const recentActivities = Array.isArray(overview?.recent_activities)
        ? overview.recent_activities
        : [];
    const recentAdminActions = Array.isArray(overview?.recent_admin_actions)
        ? overview.recent_admin_actions
        : [];

    const maxChartDayTotal = useMemo(() => {
        if (!chart?.series?.length) return 1;
        return Math.max(1, ...chart.series.map((day) => Number(day.total) || 0));
    }, [chart]);

    const activeDayDetails = useMemo(() => {
        if (!chart?.series?.length) return null;
        if (hoveredDay) {
            const found = chart.series.find((day) => day.date === hoveredDay);
            if (found) return found;
        }
        return chart.series[chart.series.length - 1];
    }, [chart, hoveredDay]);

    const rangeCaption =
        range === "7d"
            ? "Last 7 days"
            : range === "30d"
              ? "Last 30 days"
              : "All time";

    return (
        <main className="page-container admin-overview-page">
            {/* Section 1: Welcome Header */}
            <header className="admin-overview-header">
                <div>
                    <p className="tf-eyebrow">ADMINISTRATION</p>
                    <h2>Admin Overview</h2>
                    <p className="admin-subtitle">
                        Monitor TaskFlow users, application activity and feedback from one place.
                    </p>
                </div>

                <div className="admin-overview-controls">
                    <div
                        className="admin-range-group"
                        role="group"
                        aria-label="Overview date range filter"
                    >
                        {RANGE_OPTIONS.map((option) => (
                            <button
                                key={option.value}
                                type="button"
                                className={`admin-range-btn ${
                                    range === option.value ? "is-active" : ""
                                }`}
                                onClick={() => handleMainRangeChange(option.value)}
                                aria-pressed={range === option.value}
                            >
                                {option.label}
                            </button>
                        ))}
                    </div>

                    <button
                        type="button"
                        className="admin-secondary-btn"
                        onClick={() => fetchOverview(range, chartRange)}
                        disabled={loading}
                    >
                        {loading ? "Refreshing..." : "Refresh"}
                    </button>
                </div>
            </header>

            {error && (
                <div className="notification error-message" role="alert">
                    <span>{error}</span>
                    <button
                        type="button"
                        onClick={() => fetchOverview(range, chartRange)}
                    >
                        Retry
                    </button>
                </div>
            )}

            {/* Quick Navigation & Compact Administrator Indicator */}
            <section className="admin-overview-subbar" aria-label="Admin navigation shortcuts">
                <div className="admin-admincount-pill">
                    <span className="admin-admincount-dot" aria-hidden="true" />
                    <span>
                        Administrators:{" "}
                        <strong>
                            {loading && !stats ? "—" : stats?.total_admins ?? 0}
                        </strong>{" "}
                        (Admin &amp; Super Admin)
                    </span>
                </div>

                <div className="admin-quick-links">
                    <button
                        type="button"
                        className="admin-secondary-btn"
                        onClick={() => onNavigate("/admin/users")}
                    >
                        User Management
                    </button>
                    <button
                        type="button"
                        className="admin-secondary-btn"
                        onClick={() => onNavigate("/admin/feedback")}
                    >
                        Feedback Inbox
                    </button>
                    {isSuperAdmin && (
                        <button
                            type="button"
                            className="admin-secondary-btn"
                            onClick={() => onNavigate("/admin/manage-admins")}
                        >
                            Admin Management
                        </button>
                    )}
                </div>
            </section>

            {/* Initial full loading state — never displays fake zero values while loading */}
            {loading && !overview ? (
                <section className="tf-surface-panel admin-empty-state" aria-busy="true">
                    Loading Admin Overview from PostgreSQL...
                </section>
            ) : (
                <>
                    {/* Section 2: Primary Statistics Cards */}
                    <section
                        className="admin-stats-grid"
                        aria-label="Primary overview statistics"
                    >
                        <article className="tf-metric-card">
                            <div className="tf-metric-icon" aria-hidden="true">
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                                    <circle cx="9" cy="7" r="4" />
                                    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                                </svg>
                            </div>
                            <div className="tf-metric-copy">
                                <span className="tf-metric-label">Total Users</span>
                                <strong className="tf-metric-value">
                                    {loading ? "…" : stats?.total_users ?? 0}
                                </strong>
                                <span className="tf-metric-caption">
                                    Registered normal accounts
                                </span>
                            </div>
                        </article>

                        <article className="tf-metric-card">
                            <div className="tf-metric-icon is-success" aria-hidden="true">
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
                                </svg>
                            </div>
                            <div className="tf-metric-copy">
                                <span className="tf-metric-label">Active Users</span>
                                <strong className="tf-metric-value">
                                    {loading ? "…" : stats?.active_users ?? 0}
                                </strong>
                                <span className="tf-metric-caption">
                                    With activity · {rangeCaption}
                                </span>
                            </div>
                        </article>

                        <article className="tf-metric-card">
                            <div className="tf-metric-icon is-warning" aria-hidden="true">
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
                                    <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
                                </svg>
                            </div>
                            <div className="tf-metric-copy">
                                <span className="tf-metric-label">New Feedback</span>
                                <strong className="tf-metric-value">
                                    {loading ? "…" : stats?.new_feedback ?? 0}
                                </strong>
                                <span className="tf-metric-caption">
                                    New submissions · {rangeCaption}
                                </span>
                            </div>
                        </article>

                        <article className="tf-metric-card">
                            <div className="tf-metric-icon is-danger" aria-hidden="true">
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <circle cx="12" cy="12" r="10" />
                                    <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
                                </svg>
                            </div>
                            <div className="tf-metric-copy">
                                <span className="tf-metric-label">Suspended Users</span>
                                <strong className="tf-metric-value">
                                    {loading ? "…" : stats?.suspended_users ?? 0}
                                </strong>
                                <span className="tf-metric-caption">
                                    Currently suspended
                                </span>
                            </div>
                        </article>
                    </section>

                    {/* Section 3: User Activity Chart */}
                    <section
                        className="tf-surface-panel admin-chart-panel"
                        aria-label="User Activity chart"
                    >
                        <div className="admin-panel-head">
                            <div>
                                <h3>User Activity</h3>
                                <p className="admin-muted-copy">
                                    Track application activity over the selected period ({overview?.timezone || "Asia/Kolkata"}).
                                </p>
                            </div>

                            <div className="admin-chart-controls">
                                <div
                                    className="admin-range-group is-compact"
                                    role="group"
                                    aria-label="Chart timeframe"
                                >
                                    {CHART_RANGE_OPTIONS.map((option) => (
                                        <button
                                            key={option.value}
                                            type="button"
                                            className={`admin-range-btn ${
                                                chartRange === option.value ? "is-active" : ""
                                            }`}
                                            onClick={() => handleChartRangeChange(option.value)}
                                            aria-pressed={chartRange === option.value}
                                        >
                                            {option.label}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>

                        <div className="admin-chart-legend-row">
                            <div className="admin-chart-legend">
                                <span className="admin-legend-item">
                                    <i className="admin-legend-dot is-tasks" />
                                    Tasks ({chart?.category_totals?.tasks ?? 0})
                                </span>
                                <span className="admin-legend-item">
                                    <i className="admin-legend-dot is-focus" />
                                    Focus ({chart?.category_totals?.focus ?? 0})
                                </span>
                                <span className="admin-legend-item">
                                    <i className="admin-legend-dot is-visits" />
                                    App Visits ({chart?.category_totals?.visits ?? 0})
                                </span>
                            </div>
                            <span className="admin-chart-total">
                                Total logged events: <strong>{chart?.total_events ?? 0}</strong>
                            </span>
                        </div>

                        {!chart || chart.total_events === 0 ? (
                            <div className="admin-empty-state admin-chart-empty">
                                <h3>No activity recorded in this window.</h3>
                                <p className="admin-muted-copy">
                                    Daily activity counts appear automatically as users visit TaskFlow, manage tasks, or run focus sessions.
                                </p>
                            </div>
                        ) : (
                            <>
                                <div
                                    className={`admin-activity-chart ${
                                        chart.days_count > 10 ? "is-dense" : ""
                                    }`}
                                    role="img"
                                    aria-label={`Daily activity bar chart for the last ${chart.days_count} days`}
                                >
                                    {chart.series.map((day) => {
                                        const total = Number(day.total) || 0;
                                        const heightPct = total > 0 ? Math.max(4, (total / maxChartDayTotal) * 100) : 0;
                                        const tasksPct = total > 0 ? (day.tasks / total) * 100 : 0;
                                        const focusPct = total > 0 ? (day.focus / total) * 100 : 0;
                                        const visitsPct = total > 0 ? (day.visits / total) * 100 : 0;
                                        const isSelected = activeDayDetails?.date === day.date;

                                        return (
                                            <button
                                                key={day.date}
                                                type="button"
                                                className={`admin-chart-col ${isSelected ? "is-selected" : ""}`}
                                                onMouseEnter={() => setHoveredDay(day.date)}
                                                onFocus={() => setHoveredDay(day.date)}
                                                onClick={() => setHoveredDay(day.date)}
                                                aria-label={`${day.label}: ${total} events`}
                                            >
                                                <span className="admin-chart-col-value">
                                                    {total > 0 ? total : ""}
                                                </span>
                                                <div className="admin-chart-track">
                                                    <div
                                                        className="admin-chart-bar-stack"
                                                        style={{ height: `${heightPct}%` }}
                                                    >
                                                        {day.visits > 0 && (
                                                            <span
                                                                className="admin-chart-seg is-visits"
                                                                style={{ height: `${visitsPct}%` }}
                                                            />
                                                        )}
                                                        {day.focus > 0 && (
                                                            <span
                                                                className="admin-chart-seg is-focus"
                                                                style={{ height: `${focusPct}%` }}
                                                            />
                                                        )}
                                                        {day.tasks > 0 && (
                                                            <span
                                                                className="admin-chart-seg is-tasks"
                                                                style={{ height: `${tasksPct}%` }}
                                                            />
                                                        )}
                                                    </div>
                                                </div>
                                                <span className="admin-chart-col-label">
                                                    {day.short_label}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>

                                {activeDayDetails && (
                                    <div className="admin-chart-inspector">
                                        <div className="admin-chart-inspector-head">
                                            <strong>
                                                {activeDayDetails.label} ({activeDayDetails.date})
                                            </strong>
                                            <span>{activeDayDetails.total} recorded events</span>
                                        </div>
                                        <div className="admin-chart-inspector-grid">
                                            {EVENT_BREAKDOWN_META.map((item) => (
                                                <span key={item.key} className="admin-event-chip">
                                                    <span>{item.label}:</span>{" "}
                                                    <strong>
                                                        {activeDayDetails.breakdown?.[item.key] ?? 0}
                                                    </strong>
                                                </span>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </>
                        )}
                    </section>

                    {/* Section 4 & 5: Recent Registrations + Recent Feedback */}
                    <section className="admin-overview-split-grid">
                        {/* Recent Registrations */}
                        <article
                            className="tf-surface-panel admin-overview-card"
                            aria-label="Recent user registrations"
                        >
                            <div className="admin-panel-head">
                                <div>
                                    <h3>Recent Registrations</h3>
                                    <p className="admin-muted-copy">
                                        Five most recently registered TaskFlow accounts.
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    className="admin-link-btn"
                                    onClick={() => onNavigate("/admin/users")}
                                >
                                    View All →
                                </button>
                            </div>

                            {recentRegistrations.length === 0 ? (
                                <div className="admin-empty-state">
                                    No registered users found.
                                </div>
                            ) : (
                                <ul className="admin-overview-list">
                                    {recentRegistrations.map((entry) => (
                                        <li key={entry.id}>
                                            <button
                                                type="button"
                                                className="admin-overview-list-btn"
                                                onClick={() =>
                                                    onNavigate(`/admin/users/${entry.id}`)
                                                }
                                            >
                                                <div className="admin-user-avatar" aria-hidden="true">
                                                    {entry.profile_image_url ? (
                                                        <img src={entry.profile_image_url} alt="" />
                                                    ) : (
                                                        <span>{getInitials(entry.name)}</span>
                                                    )}
                                                </div>

                                                <div className="admin-overview-item-main">
                                                    <div className="admin-overview-item-title">
                                                        <strong>{entry.name}</strong>
                                                        <span
                                                            className={`admin-user-role-badge role-${entry.role}`}
                                                        >
                                                            {ROLE_LABELS[entry.role] || entry.role}
                                                        </span>
                                                        <span
                                                            className={`admin-account-status-badge status-${entry.status}`}
                                                        >
                                                            {USER_STATUS_LABELS[entry.status] || entry.status}
                                                        </span>
                                                    </div>
                                                    <span className="admin-overview-item-sub">
                                                        {entry.email}
                                                    </span>
                                                </div>

                                                <span className="admin-overview-item-date">
                                                    {formatDate(entry.created_at)}
                                                </span>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </article>

                        {/* Recent Feedback */}
                        <article
                            className="tf-surface-panel admin-overview-card"
                            aria-label="Recent feedback submissions"
                        >
                            <div className="admin-panel-head">
                                <div>
                                    <h3>Recent Feedback</h3>
                                    <p className="admin-muted-copy">
                                        Latest Contact &amp; Feedback messages from users.
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    className="admin-link-btn"
                                    onClick={() => onNavigate("/admin/feedback")}
                                >
                                    View All →
                                </button>
                            </div>

                            {recentFeedback.length === 0 ? (
                                <div className="admin-empty-state">
                                    No feedback submissions yet.
                                </div>
                            ) : (
                                <ul className="admin-overview-list">
                                    {recentFeedback.map((item) => (
                                        <li key={item.id}>
                                            <button
                                                type="button"
                                                className="admin-overview-list-btn"
                                                onClick={() => onOpenFeedback(item.id)}
                                            >
                                                <div className="admin-overview-item-main">
                                                    <div className="admin-overview-item-title">
                                                        <strong>{item.subject}</strong>
                                                    </div>
                                                    <div className="admin-overview-item-meta">
                                                        <span className={`admin-cat-badge cat-${item.category}`}>
                                                            {FEEDBACK_CATEGORY_LABELS[item.category] ||
                                                                item.category}
                                                        </span>
                                                        <span className={`admin-status-badge status-${item.status}`}>
                                                            {FEEDBACK_STATUS_LABELS[item.status] ||
                                                                item.status}
                                                        </span>
                                                        <span className="admin-overview-item-sub">
                                                            by {item.submitter_name}
                                                        </span>
                                                    </div>
                                                </div>

                                                <span className="admin-overview-item-date">
                                                    {formatDate(item.created_at)}
                                                </span>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </article>
                    </section>

                    {/* Section 6 & 7: Recent Activities + Recent Admin Actions */}
                    <section
                        className={`admin-overview-split-grid ${
                            recentAdminActions.length === 0 ? "is-single" : ""
                        }`}
                    >
                        {/* Recent User Activities */}
                        <article
                            className="tf-surface-panel admin-overview-card"
                            aria-label="Recent user activities"
                        >
                            <div className="admin-panel-head">
                                <div>
                                    <h3>Recent Activities</h3>
                                    <p className="admin-muted-copy">
                                        Latest recorded user actions across TaskFlow.
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    className="admin-link-btn"
                                    onClick={() => onNavigate("/admin/users")}
                                >
                                    View All Activities →
                                </button>
                            </div>

                            {recentActivities.length === 0 ? (
                                <div className="admin-empty-state">
                                    No activity logs recorded yet.
                                </div>
                            ) : (
                                <ul className="admin-overview-list">
                                    {recentActivities.map((act) => (
                                        <li key={act.id}>
                                            <button
                                                type="button"
                                                className="admin-overview-list-btn"
                                                onClick={() =>
                                                    onNavigate(`/admin/users/${act.user_id}/activities`)
                                                }
                                            >
                                                <div className="admin-overview-item-main">
                                                    <div className="admin-overview-item-title">
                                                        <strong>{act.user_name}</strong>
                                                        <span className={`admin-act-badge cat-${act.category}`}>
                                                            {act.label}
                                                        </span>
                                                    </div>
                                                    <span className="admin-overview-item-sub">
                                                        {act.description}
                                                    </span>
                                                </div>

                                                <span className="admin-overview-item-date">
                                                    {formatDateTime(act.created_at)}
                                                </span>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </article>

                        {/* Recent Admin Actions (omitted when empty) */}
                        {recentAdminActions.length > 0 && (
                            <article
                                className="tf-surface-panel admin-overview-card"
                                aria-label="Recent administrator actions"
                            >
                                <div className="admin-panel-head">
                                    <div>
                                        <h3>Recent Admin Actions</h3>
                                        <p className="admin-muted-copy">
                                            Audit summary of administrative and moderation actions.
                                        </p>
                                    </div>
                                    {isSuperAdmin && (
                                        <button
                                            type="button"
                                            className="admin-link-btn"
                                            onClick={() => onNavigate("/admin/manage-admins")}
                                        >
                                            Audit History →
                                        </button>
                                    )}
                                </div>

                                <ul className="admin-overview-list">
                                    {recentAdminActions.map((entry) => (
                                        <li key={entry.id} className="admin-audit-row-static">
                                            <div className="admin-overview-item-main">
                                                <div className="admin-overview-item-title">
                                                    <span className="admin-audit-action-pill">
                                                        {entry.action_label}
                                                    </span>
                                                    <strong>{entry.target_label}</strong>
                                                </div>
                                                <span className="admin-overview-item-sub">
                                                    by {entry.actor_name}
                                                </span>
                                            </div>

                                            <span className="admin-overview-item-date">
                                                {formatDateTime(entry.created_at)}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            </article>
                        )}
                    </section>
                </>
            )}
        </main>
    );
}

export default AdminOverview;
