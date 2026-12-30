import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext";
import api from "../lib/api";
import "../styles/admin-shared.css";
import "./AdminSystemHealth.css";

const STATUS_LABELS = {
    healthy: "Healthy",
    warning: "Warning",
    critical: "Critical",
    unknown: "Unknown",
    not_monitored: "Not Monitored",
    not_applicable: "Not Applicable — Synchronous Processing",
};

const SHORT_STATUS_LABELS = {
    healthy: "Healthy",
    warning: "Warning",
    critical: "Critical",
    unknown: "Unknown",
    not_monitored: "Not Monitored",
    not_applicable: "Not Applicable",
};

const SEVERITY_LABELS = {
    low: "Low",
    medium: "Medium",
    high: "High",
    critical: "Critical",
    warning: "Warning",
};

const ERROR_RANGE_OPTIONS = [
    { value: "24h", label: "Last 24 hours" },
    { value: "7d", label: "Last 7 days" },
    { value: "30d", label: "Last 30 days" },
];

const INCIDENT_RANGE_OPTIONS = [
    { value: "24h", label: "Last 24 hours" },
    { value: "7d", label: "Last 7 days" },
    { value: "30d", label: "Last 30 days" },
    { value: "all", label: "All Time" },
];

function formatIstDateTime(iso) {
    if (!iso) return "Never";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "Never";
    return (
        new Intl.DateTimeFormat("en-IN", {
            timeZone: "Asia/Kolkata",
            day: "numeric",
            month: "short",
            year: "numeric",
            hour: "numeric",
            minute: "2-digit",
            second: "2-digit",
        }).format(date) + " IST"
    );
}

function getStatusIconClass(status) {
    if (status === "healthy") return "is-success";
    if (status === "warning") return "is-warning";
    if (status === "critical") return "is-danger";
    return "is-info";
}

function getApiError(error, fallback) {
    const errs = error.response?.data?.errors;
    if (errs) {
        const first = Object.values(errs).flat()[0];
        if (first) return first;
    }
    return error.response?.data?.message || error.message || fallback;
}

function AdminSystemHealth({ onNavigate, onOpenGuide }) {
    const { isSuperAdmin } = useAuth();

    const [health, setHealth] = useState(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState("");
    const [autoRefresh, setAutoRefresh] = useState(true);
    const [selectedFailure, setSelectedFailure] = useState(null);

    const [errorRange, setErrorRange] = useState("24h");
    const [incidentRange, setIncidentRange] = useState("30d");
    const [incidentPage, setIncidentPage] = useState(1);

    // Super Admin restricted technical diagnostics state (explicit opt-in request + audited)
    const [techDiagnostics, setTechDiagnostics] = useState(null);
    const [techLoading, setTechLoading] = useState(false);
    const [techError, setTechError] = useState("");

    const hasLoadedRef = useRef(false);
    const errorsSectionRef = useRef(null);

    const fetchHealth = useCallback(
        async (forceRefresh = false) => {
            if (forceRefresh) {
                setRefreshing(true);
            } else if (!hasLoadedRef.current) {
                setLoading(true);
            }

            try {
                const response = await api.get("/api/admin/system-health", {
                    params: {
                        ...(forceRefresh ? { refresh: 1 } : {}),
                        error_range: errorRange,
                        incident_range: incidentRange,
                        incident_page: incidentPage,
                    },
                });
                setHealth(response.data);
                hasLoadedRef.current = true;
                setError("");
            } catch (err) {
                setError(getApiError(err, "Unable to load System Health status."));
            } finally {
                setLoading(false);
                setRefreshing(false);
            }
        },
        [errorRange, incidentPage, incidentRange]
    );

    useEffect(() => {
        fetchHealth(false);
    }, [fetchHealth]);

    useEffect(() => {
        if (!autoRefresh) return () => {};
        const intervalId = window.setInterval(() => {
            fetchHealth(false);
        }, 60000);
        return () => window.clearInterval(intervalId);
    }, [autoRefresh, fetchHealth]);

    useEffect(() => {
        if (!selectedFailure) return () => {};
        const handleKeyDown = (event) => {
            if (event.key === "Escape") {
                setSelectedFailure(null);
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [selectedFailure]);

    const openGuideAnchor = (anchor = "") => {
        if (onOpenGuide) {
            onOpenGuide(anchor);
        } else {
            onNavigate?.(anchor ? `/admin/system-health/guide#${anchor}` : "/admin/system-health/guide");
        }
    };

    const handleLoadTechnicalDiagnostics = async () => {
        if (!isSuperAdmin || techLoading) return;
        setTechLoading(true);
        setTechError("");
        try {
            const response = await api.get("/api/admin/system-health/technical-diagnostics", {
                params: { refresh: 1 },
            });
            setTechDiagnostics(response.data);
        } catch (err) {
            setTechError(getApiError(err, "Unable to load restricted technical diagnostics."));
        } finally {
            setTechLoading(false);
        }
    };

    const overview = health?.overview || null;
    const servicesList = health?.services
        ? [
              health.services.application,
              health.services.database,
              health.services.storage,
              health.services.scheduler,
              health.services.queue,
          ].filter(Boolean)
        : [];
    const scheduledCommands = Array.isArray(health?.scheduled_commands)
        ? health.scheduled_commands
        : [];
    const modules = Array.isArray(health?.modules) ? health.modules : [];
    const errorInsights = health?.error_insights || null;
    const recentErrors = Array.isArray(errorInsights?.recent_errors)
        ? errorInsights.recent_errors
        : [];
    const failedJobs = Array.isArray(health?.failed_jobs) ? health.failed_jobs : [];
    const incidentsData = Array.isArray(health?.incidents?.data)
        ? health.incidents.data
        : [];
    const incidentsMeta = health?.incidents?.meta || {
        current_page: 1,
        last_page: 1,
        total: 0,
    };

    const failedJobsStatus =
        overview && overview.failed_jobs_count >= 5
            ? "critical"
            : overview && overview.failed_jobs_count > 0
              ? "warning"
              : overview
                ? "healthy"
                : "unknown";

    return (
        <main className="page-container admin-health-page">
            {/* 1. System Health Overview Header */}
            <header className="admin-header-row">
                <div>
                    <p className="tf-eyebrow">OPERATIONS &amp; RELIABILITY</p>
                    <h2>System Health</h2>
                    <p className="admin-subtitle">
                        Understand whether TaskFlow services, automatic jobs, and user features are running smoothly.{" "}
                        <button
                            type="button"
                            className="admin-inline-guide-link"
                            onClick={() => openGuideAnchor("")}
                        >
                            How does System Health work?
                        </button>
                    </p>
                </div>

                <div className="admin-health-controls">
                    <label className="admin-autorefresh-toggle">
                        <input
                            type="checkbox"
                            checked={autoRefresh}
                            onChange={(e) => setAutoRefresh(e.target.checked)}
                        />
                        <span>Auto-refresh (60s)</span>
                    </label>

                    <button
                        type="button"
                        className="admin-secondary-btn"
                        onClick={() => openGuideAnchor("")}
                    >
                        System Health Guide
                    </button>

                    <button
                        type="button"
                        className="admin-secondary-btn"
                        onClick={() => fetchHealth(true)}
                        disabled={refreshing || loading}
                    >
                        {refreshing ? "Checking..." : "Refresh Now"}
                    </button>
                </div>
            </header>

            {health?.checked_at && (
                <div className="admin-health-meta-strip">
                    <span>
                        Last checked: <strong>{formatIstDateTime(health.checked_at)}</strong>
                    </span>
                    <span>
                        Queue Mode:{" "}
                        <strong>
                            {overview?.queue_status_label ||
                                SHORT_STATUS_LABELS[overview?.queue_status] ||
                                "Unknown"}
                        </strong>
                    </span>
                </div>
            )}

            {error && (
                <div className="notification error-message" role="alert">
                    <span>{error}</span>
                    <button type="button" onClick={() => fetchHealth(true)}>
                        Retry
                    </button>
                </div>
            )}

            {loading && !health ? (
                <section className="tf-surface-panel admin-empty-state" aria-busy="true">
                    Checking TaskFlow services and modules...
                </section>
            ) : (
                <>
                    {/* Overview Cards */}
                    <section className="admin-health-cards-grid" aria-label="System health overview cards">
                        <article className="tf-metric-card">
                            <div className={`tf-metric-icon ${getStatusIconClass(overview?.application_status)}`} aria-hidden="true">
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
                                </svg>
                            </div>
                            <div className="tf-metric-copy">
                                <div className="admin-card-title-line">
                                    <span className="tf-metric-label">Application Status</span>
                                    <button
                                        type="button"
                                        className="admin-info-icon-btn"
                                        title="Learn about Application Health"
                                        aria-label="Learn about Application Health"
                                        onClick={() => openGuideAnchor("application")}
                                    >
                                        ?
                                    </button>
                                </div>
                                <strong className="tf-metric-value">
                                    {SHORT_STATUS_LABELS[overview?.application_status] || "Unknown"}
                                </strong>
                            </div>
                        </article>

                        <article className="tf-metric-card">
                            <div className={`tf-metric-icon ${getStatusIconClass(overview?.database_status)}`} aria-hidden="true">
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <ellipse cx="12" cy="5" rx="9" ry="3" />
                                    <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
                                    <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
                                </svg>
                            </div>
                            <div className="tf-metric-copy">
                                <div className="admin-card-title-line">
                                    <span className="tf-metric-label">Database Status</span>
                                    <button
                                        type="button"
                                        className="admin-info-icon-btn"
                                        title="Learn about Database Health"
                                        aria-label="Learn about Database Health"
                                        onClick={() => openGuideAnchor("database")}
                                    >
                                        ?
                                    </button>
                                </div>
                                <strong className="tf-metric-value">
                                    {SHORT_STATUS_LABELS[overview?.database_status] || "Unknown"}
                                </strong>
                            </div>
                        </article>

                        <article className="tf-metric-card">
                            <div className={`tf-metric-icon ${getStatusIconClass(overview?.storage_status)}`} aria-hidden="true">
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M22 12H2" />
                                    <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
                                    <line x1="6" y1="16" x2="6.01" y2="16" />
                                    <line x1="10" y1="16" x2="10.01" y2="16" />
                                </svg>
                            </div>
                            <div className="tf-metric-copy">
                                <div className="admin-card-title-line">
                                    <span className="tf-metric-label">Storage Status</span>
                                    <button
                                        type="button"
                                        className="admin-info-icon-btn"
                                        title="Learn about Storage Health"
                                        aria-label="Learn about Storage Health"
                                        onClick={() => openGuideAnchor("storage")}
                                    >
                                        ?
                                    </button>
                                </div>
                                <strong className="tf-metric-value">
                                    {SHORT_STATUS_LABELS[overview?.storage_status] || "Unknown"}
                                </strong>
                            </div>
                        </article>

                        <article className="tf-metric-card">
                            <div className={`tf-metric-icon ${getStatusIconClass(overview?.scheduler_status)}`} aria-hidden="true">
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <circle cx="12" cy="12" r="10" />
                                    <polyline points="12 6 12 12 16 14" />
                                </svg>
                            </div>
                            <div className="tf-metric-copy">
                                <div className="admin-card-title-line">
                                    <span className="tf-metric-label">Scheduler Status</span>
                                    <button
                                        type="button"
                                        className="admin-info-icon-btn"
                                        title="Learn about Scheduler Health"
                                        aria-label="Learn about Scheduler Health"
                                        onClick={() => openGuideAnchor("scheduler")}
                                    >
                                        ?
                                    </button>
                                </div>
                                <strong className="tf-metric-value">
                                    {SHORT_STATUS_LABELS[overview?.scheduler_status] || "Unknown"}
                                </strong>
                            </div>
                        </article>

                        <article className="tf-metric-card">
                            <div className={`tf-metric-icon ${getStatusIconClass(overview?.queue_status)}`} aria-hidden="true">
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <line x1="8" y1="6" x2="21" y2="6" />
                                    <line x1="8" y1="12" x2="21" y2="12" />
                                    <line x1="8" y1="18" x2="21" y2="18" />
                                    <line x1="3" y1="6" x2="3.01" y2="6" />
                                    <line x1="3" y1="12" x2="3.01" y2="12" />
                                    <line x1="3" y1="18" x2="3.01" y2="18" />
                                </svg>
                            </div>
                            <div className="tf-metric-copy">
                                <div className="admin-card-title-line">
                                    <span className="tf-metric-label">Queue Status</span>
                                    <button
                                        type="button"
                                        className="admin-info-icon-btn"
                                        title="Learn about Queue Health"
                                        aria-label="Learn about Queue Health"
                                        onClick={() => openGuideAnchor("queue")}
                                    >
                                        ?
                                    </button>
                                </div>
                                <strong className="tf-metric-value">
                                    {SHORT_STATUS_LABELS[overview?.queue_status] || "Unknown"}
                                </strong>
                            </div>
                        </article>

                        <article className="tf-metric-card">
                            <div className={`tf-metric-icon ${getStatusIconClass(failedJobsStatus)}`} aria-hidden="true">
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                                    <line x1="12" y1="9" x2="12" y2="13" />
                                    <line x1="12" y1="17" x2="12.01" y2="17" />
                                </svg>
                            </div>
                            <div className="tf-metric-copy">
                                <div className="admin-card-title-line">
                                    <span className="tf-metric-label">Failed Jobs</span>
                                    <button
                                        type="button"
                                        className="admin-info-icon-btn"
                                        title="Learn about Errors & Failed Jobs"
                                        aria-label="Learn about Errors & Failed Jobs"
                                        onClick={() => openGuideAnchor("errors")}
                                    >
                                        ?
                                    </button>
                                </div>
                                <strong className="tf-metric-value">
                                    {overview?.failed_jobs_count ?? 0}
                                </strong>
                            </div>
                        </article>
                    </section>

                    {/* 2. Infrastructure Health */}
                    <section className="tf-surface-panel admin-health-section" aria-label="Infrastructure health">
                        <div className="admin-health-section-head admin-health-head-flex">
                            <div>
                                <h3>Infrastructure Health</h3>
                                <p className="admin-muted-copy">
                                    Core foundation services that keep TaskFlow online and responsive.
                                </p>
                            </div>
                            <button
                                type="button"
                                className="admin-link-btn"
                                onClick={() => openGuideAnchor("statuses")}
                            >
                                Status definitions →
                            </button>
                        </div>

                        <div className="admin-service-list">
                            {servicesList.map((service) => (
                                <div key={service.key} className="admin-service-row">
                                    <div className="admin-service-main">
                                        <div className="admin-service-title-row">
                                            <strong>{service.name}</strong>
                                            <span className={`admin-health-badge status-${service.status}`}>
                                                {STATUS_LABELS[service.status] || service.status}
                                            </span>
                                            <button
                                                type="button"
                                                className="admin-know-more-btn"
                                                onClick={() => openGuideAnchor(service.guide_anchor || service.key)}
                                            >
                                                Know more
                                            </button>
                                        </div>
                                        <p>{service.diagnostic}</p>
                                        {service.user_impact && (
                                            <p className="admin-service-impact">
                                                <strong>User impact:</strong> {service.user_impact}
                                            </p>
                                        )}
                                        {service.suggested_action && service.status !== "healthy" && service.status !== "not_applicable" && (
                                            <p className="admin-service-action-note">
                                                <strong>Suggested action:</strong> {service.suggested_action}
                                            </p>
                                        )}

                                        {service.key === "storage" && service.disk_space_supported && (
                                            <div className="admin-storage-bar-wrap">
                                                <div className="admin-storage-bar-track">
                                                    <div
                                                        className={`admin-storage-bar-fill status-${service.status}`}
                                                        style={{ width: `${Math.min(100, service.used_percent || 0)}%` }}
                                                    />
                                                </div>
                                                <span>
                                                    {service.free_gb} GB available of {service.total_gb} GB ({service.used_percent}% used)
                                                </span>
                                            </div>
                                        )}
                                    </div>

                                    <div className="admin-service-metrics">
                                        <strong>{service.metric_label}</strong>
                                        <span>Checked: {formatIstDateTime(service.last_checked_at)}</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </section>

                    {/* 3. Background Jobs & Scheduled Tasks */}
                    <section className="tf-surface-panel admin-table-panel" aria-label="Background jobs and scheduled tasks">
                        <div className="admin-health-section-head admin-health-head-flex">
                            <div>
                                <h3>Background Jobs &amp; Scheduled Tasks</h3>
                                <p className="admin-muted-copy">
                                    Automated background processes responsible for reminders, recurring tasks, and Trash cleanup.
                                </p>
                            </div>
                            <button
                                type="button"
                                className="admin-link-btn"
                                onClick={() => openGuideAnchor("scheduler")}
                            >
                                Know more →
                            </button>
                        </div>

                        {scheduledCommands.length === 0 ? (
                            <div className="admin-empty-state">
                                Scheduled task telemetry is unavailable while database connectivity is interrupted.
                            </div>
                        ) : (
                            <div className="admin-table-scroll">
                                <table className="admin-table">
                                    <thead>
                                        <tr>
                                            <th>Background Process</th>
                                            <th>Schedule Frequency</th>
                                            <th>Last Execution</th>
                                            <th>Last Success</th>
                                            <th>Status &amp; Impact</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {scheduledCommands.map((cmd) => (
                                            <tr key={cmd.display_name}>
                                                <td>
                                                    <strong>{cmd.display_name}</strong>
                                                    <div className="admin-cell-muted">
                                                        {cmd.user_impact}
                                                    </div>
                                                </td>
                                                <td className="admin-cell-muted">{cmd.cadence}</td>
                                                <td className="admin-cell-muted">
                                                    {formatIstDateTime(cmd.last_run_at)}
                                                </td>
                                                <td className="admin-cell-muted">
                                                    {formatIstDateTime(cmd.last_success_at)}
                                                </td>
                                                <td>
                                                    <div className="admin-health-cmd-status">
                                                        <span className={`admin-health-badge status-${cmd.health_status}`}>
                                                            {SHORT_STATUS_LABELS[cmd.health_status] || cmd.health_status}
                                                        </span>
                                                        <small>{cmd.health_note}</small>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </section>

                    {/* 4. Application Modules Health */}
                    <section className="tf-surface-panel admin-health-section" aria-label="Application modules health">
                        <div className="admin-health-section-head admin-health-head-flex">
                            <div>
                                <h3>Application Modules Health</h3>
                                <p className="admin-muted-copy">
                                    Live operational health of each user-facing TaskFlow feature based on real system evidence.
                                </p>
                            </div>
                            <button
                                type="button"
                                className="admin-link-btn"
                                onClick={() => openGuideAnchor("modules")}
                            >
                                Know more →
                            </button>
                        </div>

                        <div className="admin-modules-grid">
                            {modules.map((mod) => (
                                <article key={mod.key} className="admin-module-card">
                                    <div className="admin-module-card-head">
                                        <div>
                                            <h4>{mod.name}</h4>
                                            <p className="admin-module-desc">{mod.description}</p>
                                        </div>
                                        <span className={`admin-health-badge status-${mod.status}`}>
                                            {SHORT_STATUS_LABELS[mod.status] || mod.status}
                                        </span>
                                    </div>

                                    <p className="admin-module-diagnostic">{mod.diagnostic}</p>

                                    <div className="admin-module-stats-row">
                                        <span>
                                            Errors (24h):{" "}
                                            <strong>
                                                {mod.error_count !== null && mod.error_count !== undefined
                                                    ? mod.error_count
                                                    : "—"}
                                            </strong>
                                        </span>
                                        <span>
                                            Last success:{" "}
                                            <strong>
                                                {mod.last_success_at ? formatIstDateTime(mod.last_success_at) : "Not recorded"}
                                            </strong>
                                        </span>
                                    </div>

                                    {mod.last_error_summary && (
                                        <div className="admin-module-error-note">
                                            <strong>Latest error:</strong> {mod.last_error_summary}
                                        </div>
                                    )}

                                    <div className="admin-module-guidance">
                                        <div>
                                            <strong>User impact:</strong> {mod.user_impact}
                                        </div>
                                        {mod.status !== "healthy" && (
                                            <div>
                                                <strong>Suggested action:</strong> {mod.suggested_action}
                                            </div>
                                        )}
                                    </div>

                                    <div className="admin-module-footer">
                                        <button
                                            type="button"
                                            className="admin-know-more-btn"
                                            onClick={() => openGuideAnchor(mod.guide_anchor || "modules")}
                                        >
                                            Guide
                                        </button>
                                        {mod.error_count > 0 && (
                                            <button
                                                type="button"
                                                className="admin-know-more-btn"
                                                onClick={() =>
                                                    errorsSectionRef.current?.scrollIntoView({
                                                        behavior: "smooth",
                                                        block: "start",
                                                    })
                                                }
                                            >
                                                View Errors →
                                            </button>
                                        )}
                                    </div>
                                </article>
                            ))}
                        </div>
                    </section>

                    {/* 5. Error Insights */}
                    <section
                        ref={errorsSectionRef}
                        className="tf-surface-panel admin-health-section"
                        aria-label="Error insights"
                    >
                        <div className="admin-health-section-head admin-health-head-flex">
                            <div>
                                <h3>Error Insights</h3>
                                <p className="admin-muted-copy">
                                    Grouped, plain-language system error summaries showing affected modules and suggested next actions.
                                </p>
                            </div>

                            <div className="admin-health-inline-controls">
                                <div className="admin-range-group is-compact" role="group" aria-label="Error range">
                                    {ERROR_RANGE_OPTIONS.map((opt) => (
                                        <button
                                            key={opt.value}
                                            type="button"
                                            className={`admin-range-btn ${
                                                errorRange === opt.value ? "is-active" : ""
                                            }`}
                                            onClick={() => setErrorRange(opt.value)}
                                        >
                                            {opt.label}
                                        </button>
                                    ))}
                                </div>
                                <button
                                    type="button"
                                    className="admin-link-btn"
                                    onClick={() => openGuideAnchor("errors")}
                                >
                                    Know more →
                                </button>
                            </div>
                        </div>

                        <div className="admin-error-summary-strip">
                            <div className="admin-error-stat-box">
                                <span>Total Errors</span>
                                <strong>{errorInsights?.summary?.total_errors ?? 0}</strong>
                            </div>
                            <div className="admin-error-stat-box">
                                <span>Affected Modules</span>
                                <strong>{errorInsights?.summary?.affected_modules_count ?? 0}</strong>
                            </div>
                            <div className="admin-error-stat-box">
                                <span>Critical Errors</span>
                                <strong>{errorInsights?.summary?.critical_errors ?? 0}</strong>
                            </div>
                            <div className="admin-error-stat-box">
                                <span>Warning / Other Errors</span>
                                <strong>{errorInsights?.summary?.warning_errors ?? 0}</strong>
                            </div>
                            <div className="admin-error-stat-box">
                                <span>Most Affected Module</span>
                                <strong>{errorInsights?.summary?.most_affected_module || "None"}</strong>
                            </div>
                        </div>

                        {recentErrors.length === 0 ? (
                            <div className="admin-empty-state">
                                <h3>No system errors recorded in this period.</h3>
                                <p className="admin-muted-copy">
                                    Normal user input or validation errors are excluded from system health metrics.
                                </p>
                            </div>
                        ) : (
                            <ul className="admin-failure-list">
                                {recentErrors.map((errItem) => (
                                    <li key={errItem.id} className="admin-failure-item">
                                        <div className="admin-failure-copy">
                                            <div className="admin-failure-title-row">
                                                <strong>{errItem.friendly_title}</strong>
                                                <span className="admin-health-chip">{errItem.affected_module}</span>
                                                <span className={`admin-sec-sev-badge sev-${errItem.severity}`}>
                                                    {SEVERITY_LABELS[errItem.severity] || errItem.severity}
                                                </span>
                                                <span className="admin-occurrence-pill">
                                                    ×{errItem.occurrence_count}
                                                </span>
                                            </div>
                                            <p>{errItem.sanitized_summary}</p>
                                            <small>
                                                First seen: {formatIstDateTime(errItem.first_seen_at)} · Last seen:{" "}
                                                {formatIstDateTime(errItem.last_seen_at)}
                                            </small>
                                        </div>
                                        <button
                                            type="button"
                                            className="admin-row-btn"
                                            onClick={() => setSelectedFailure(errItem)}
                                        >
                                            Details
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}

                        {failedJobs.length > 0 && (
                            <div className="admin-failed-jobs-subbox">
                                <h4>Failed Background Jobs ({overview?.failed_jobs_count ?? failedJobs.length})</h4>
                                <ul className="admin-failure-list">
                                    {failedJobs.map((job) => (
                                        <li key={job.id} className="admin-failure-item">
                                            <div className="admin-failure-copy">
                                                <strong>{job.summary}</strong>
                                                <p>{job.user_impact}</p>
                                                <small>{formatIstDateTime(job.failed_at)}</small>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}
                    </section>

                    {/* 6. Incident History */}
                    <section className="tf-surface-panel admin-table-panel" aria-label="Incident history">
                        <div className="admin-health-section-head admin-health-head-flex">
                            <div>
                                <h3>Incident History</h3>
                                <p className="admin-muted-copy">
                                    Timeline showing when components developed issues and when they recovered.
                                </p>
                            </div>

                            <div className="admin-health-inline-controls">
                                <div className="admin-range-group is-compact" role="group" aria-label="Incident range">
                                    {INCIDENT_RANGE_OPTIONS.map((opt) => (
                                        <button
                                            key={opt.value}
                                            type="button"
                                            className={`admin-range-btn ${
                                                incidentRange === opt.value ? "is-active" : ""
                                            }`}
                                            onClick={() => {
                                                setIncidentRange(opt.value);
                                                setIncidentPage(1);
                                            }}
                                        >
                                            {opt.label}
                                        </button>
                                    ))}
                                </div>
                                <button
                                    type="button"
                                    className="admin-link-btn"
                                    onClick={() => openGuideAnchor("errors")}
                                >
                                    Know more →
                                </button>
                            </div>
                        </div>

                        {incidentsData.length === 0 ? (
                            <div className="admin-empty-state">
                                <h3>No incidents recorded in this timeframe.</h3>
                                <p className="admin-muted-copy">
                                    State transitions such as service outages or recoveries will be logged here automatically.
                                </p>
                            </div>
                        ) : (
                            <>
                                <div className="admin-table-scroll">
                                    <table className="admin-table">
                                        <thead>
                                            <tr>
                                                <th>Incident</th>
                                                <th>Service / Module</th>
                                                <th>Severity</th>
                                                <th>Started</th>
                                                <th>Recovered</th>
                                                <th>Status</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {incidentsData.map((inc) => (
                                                <tr key={inc.id}>
                                                    <td>
                                                        <strong>{inc.title}</strong>
                                                        {inc.resolution_summary && (
                                                            <div className="admin-cell-muted">
                                                                {inc.resolution_summary}
                                                            </div>
                                                        )}
                                                        {!inc.resolution_summary && inc.user_impact && (
                                                            <div className="admin-cell-muted">
                                                                {inc.user_impact}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="admin-cell-muted">{inc.component_name}</td>
                                                    <td>
                                                        <span className={`admin-health-badge status-${inc.severity}`}>
                                                            {SEVERITY_LABELS[inc.severity] || inc.severity}
                                                        </span>
                                                    </td>
                                                    <td className="admin-cell-muted">
                                                        {formatIstDateTime(inc.started_at)}
                                                    </td>
                                                    <td className="admin-cell-muted">
                                                        {inc.resolved_at ? formatIstDateTime(inc.resolved_at) : "Ongoing"}
                                                    </td>
                                                    <td>
                                                        <span
                                                            className={`admin-health-badge ${
                                                                inc.status === "resolved"
                                                                    ? "status-healthy"
                                                                    : "status-warning"
                                                            }`}
                                                        >
                                                            {inc.status === "resolved" ? "Resolved" : "Ongoing"}
                                                        </span>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>

                                {incidentsMeta.last_page > 1 && (
                                    <div className="admin-pagination">
                                        <button
                                            type="button"
                                            className="admin-secondary-btn"
                                            disabled={incidentsMeta.current_page <= 1}
                                            onClick={() => setIncidentPage((p) => Math.max(1, p - 1))}
                                        >
                                            Previous
                                        </button>
                                        <span>
                                            Page {incidentsMeta.current_page} of {incidentsMeta.last_page} ({incidentsMeta.total} incidents)
                                        </span>
                                        <button
                                            type="button"
                                            className="admin-secondary-btn"
                                            disabled={incidentsMeta.current_page >= incidentsMeta.last_page}
                                            onClick={() =>
                                                setIncidentPage((p) =>
                                                    Math.min(incidentsMeta.last_page, p + 1)
                                                )
                                            }
                                        >
                                            Next
                                        </button>
                                    </div>
                                )}
                            </>
                        )}
                    </section>

                    {/* 7. Guide Banner + Super Admin Restricted Technical Diagnostics */}
                    <section className="tf-surface-panel admin-guide-banner">
                        <div>
                            <h3>Understanding System Health</h3>
                            <p className="admin-muted-copy">
                                Read plain-language explanations for every health check, module indicator, and recommended response.
                            </p>
                        </div>
                        <button
                            type="button"
                            className="primary-button admin-guide-cta-btn"
                            onClick={() => openGuideAnchor("")}
                        >
                            Open System Health Guide →
                        </button>
                    </section>

                    {isSuperAdmin && (
                        <section
                            className="tf-surface-panel admin-tech-panel"
                            aria-label="Restricted Super Admin technical diagnostics"
                        >
                            <div className="admin-health-section-head admin-health-head-flex">
                                <div>
                                    <p className="tf-eyebrow">SUPER ADMIN RESTRICTED DIAGNOSTICS</p>
                                    <h3>Technical Diagnostics</h3>
                                    <p className="admin-muted-copy">
                                        Authorized technical metrics (driver names, runtime versions, latencies, command signatures). Access is recorded in the admin audit log.
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    className="admin-secondary-btn"
                                    onClick={handleLoadTechnicalDiagnostics}
                                    disabled={techLoading}
                                >
                                    {techLoading
                                        ? "Loading..."
                                        : techDiagnostics
                                          ? "Refresh Technical View"
                                          : "Load Technical Diagnostics"}
                                </button>
                            </div>

                            {techError && (
                                <div className="notification error-message" role="alert">
                                    {techError}
                                </div>
                            )}

                            {techDiagnostics && (
                                <div className="admin-tech-body">
                                    <div className="admin-tech-grid">
                                        <div>
                                            <span>Runtime</span>
                                            <strong>
                                                Laravel {techDiagnostics.runtime?.laravel_version} · PHP{" "}
                                                {techDiagnostics.runtime?.php_version}
                                            </strong>
                                        </div>
                                        <div>
                                            <span>Database Driver &amp; Latency</span>
                                            <strong>
                                                {techDiagnostics.infrastructure?.database_driver} (
                                                {techDiagnostics.infrastructure?.database_latency_ms} ms)
                                            </strong>
                                        </div>
                                        <div>
                                            <span>Storage Disk &amp; Latency</span>
                                            <strong>
                                                {techDiagnostics.infrastructure?.storage_disk} (
                                                {techDiagnostics.infrastructure?.storage_driver},{" "}
                                                {techDiagnostics.infrastructure?.storage_latency_ms} ms)
                                            </strong>
                                        </div>
                                        <div>
                                            <span>Queue Driver &amp; Pending</span>
                                            <strong>
                                                {techDiagnostics.infrastructure?.queue_driver} (
                                                {techDiagnostics.infrastructure?.queue_pending_jobs ?? "N/A"} pending)
                                            </strong>
                                        </div>
                                    </div>

                                    {Array.isArray(techDiagnostics.scheduled_commands_technical) && (
                                        <div className="admin-table-scroll">
                                            <table className="admin-table">
                                                <thead>
                                                    <tr>
                                                        <th>Command Signature</th>
                                                        <th>Cadence</th>
                                                        <th>Runs / Failures</th>
                                                        <th>Duration</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {techDiagnostics.scheduled_commands_technical.map((cmd) => (
                                                        <tr key={cmd.command}>
                                                            <td>
                                                                <code>{cmd.command}</code>
                                                            </td>
                                                            <td className="admin-cell-muted">{cmd.cadence}</td>
                                                            <td className="admin-cell-muted">
                                                                {cmd.run_count} runs · {cmd.failure_count} failed
                                                            </td>
                                                            <td className="admin-cell-muted">
                                                                {cmd.last_duration_ms !== null &&
                                                                cmd.last_duration_ms !== undefined
                                                                    ? `${cmd.last_duration_ms} ms`
                                                                    : "—"}
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    )}
                                </div>
                            )}
                        </section>
                    )}
                </>
            )}

            {/* Admin-Friendly Error Detail Modal */}
            {selectedFailure && (
                <div
                    className="admin-modal-backdrop"
                    onClick={() => setSelectedFailure(null)}
                >
                    <div
                        className="admin-modal"
                        role="dialog"
                        aria-modal="true"
                        aria-label="Friendly error details"
                        onClick={(event) => event.stopPropagation()}
                    >
                        <div className="admin-modal-header">
                            <div>
                                <p className="tf-eyebrow">{selectedFailure.affected_module}</p>
                                <h3>{selectedFailure.friendly_title}</h3>
                            </div>
                            <button
                                type="button"
                                className="admin-modal-close"
                                onClick={() => setSelectedFailure(null)}
                                aria-label="Close"
                            >
                                ×
                            </button>
                        </div>

                        <div className="admin-modal-body">
                            <div className="admin-detail-meta-grid">
                                <div>
                                    <span>Affected Module</span>
                                    <strong>{selectedFailure.affected_module}</strong>
                                </div>
                                <div>
                                    <span>Severity</span>
                                    <strong>{SEVERITY_LABELS[selectedFailure.severity] || selectedFailure.severity}</strong>
                                </div>
                                <div>
                                    <span>Occurrences</span>
                                    <strong>{selectedFailure.occurrence_count}</strong>
                                </div>
                                <div>
                                    <span>Last Seen (IST)</span>
                                    <strong>{formatIstDateTime(selectedFailure.last_seen_at)}</strong>
                                </div>
                            </div>

                            <div className="admin-detail-message-box">
                                <span>Summary</span>
                                <p>{selectedFailure.sanitized_summary}</p>
                            </div>

                            <div className="admin-detail-message-box">
                                <span>Possible User Impact</span>
                                <p>{selectedFailure.user_impact}</p>
                            </div>

                            <div className="admin-detail-message-box">
                                <span>Suggested Next Action</span>
                                <p>{selectedFailure.suggested_action}</p>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </main>
    );
}

export default AdminSystemHealth;
