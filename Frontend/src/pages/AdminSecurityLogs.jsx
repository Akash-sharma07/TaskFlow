import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import api from "../lib/api";
import "../styles/admin-shared.css";
import "./AdminSecurityLogs.css";

const SEVERITY_LABELS = {
    low: "Low",
    medium: "Medium",
    high: "High",
};

const ROLE_LABELS = {
    user: "User",
    admin: "Admin",
    super_admin: "Super Admin",
};

function formatIstDateTime(iso) {
    if (!iso) return "Unknown";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "Unknown";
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

function getApiError(error, fallback) {
    const errs = error.response?.data?.errors;
    if (errs) {
        const first = Object.values(errs).flat()[0];
        if (first) return first;
    }
    return error.response?.data?.message || error.message || fallback;
}

function AdminSecurityLogs() {
    const { isSuperAdmin } = useAuth();

    const [activeTab, setActiveTab] = useState("logs");

    // Statistics
    const [stats, setStats] = useState(null);
    const [statsLoading, setStatsLoading] = useState(true);

    // Event History
    const [events, setEvents] = useState([]);
    const [meta, setMeta] = useState({
        current_page: 1,
        last_page: 1,
        per_page: 20,
        total: 0,
    });
    const [loadingLogs, setLoadingLogs] = useState(true);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    // Filters
    const [filter, setFilter] = useState("all");
    const [severity, setSeverity] = useState("all");
    const [dateFrom, setDateFrom] = useState("");
    const [dateTo, setDateTo] = useState("");
    const [search, setSearch] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [page, setPage] = useState(1);

    // Event Details Modal
    const [selectedEvent, setSelectedEvent] = useState(null);

    // Active Sessions (Super Admin only)
    const [sessionsSupported, setSessionsSupported] = useState(true);
    const [sessionsUnsupportedReason, setSessionsUnsupportedReason] = useState("");
    const [sessions, setSessions] = useState([]);
    const [sessionsLoading, setSessionsLoading] = useState(false);
    const [sessionSearch, setSessionSearch] = useState("");
    const [debouncedSessionSearch, setDebouncedSessionSearch] = useState("");
    const [sessionToRevoke, setSessionToRevoke] = useState(null);
    const [revokingSession, setRevokingSession] = useState(false);

    useEffect(() => {
        const timer = window.setTimeout(() => {
            setDebouncedSearch(search.trim());
            setPage(1);
        }, 220);
        return () => window.clearTimeout(timer);
    }, [search]);

    useEffect(() => {
        const timer = window.setTimeout(() => {
            setDebouncedSessionSearch(sessionSearch.trim());
        }, 220);
        return () => window.clearTimeout(timer);
    }, [sessionSearch]);

    const fetchStatistics = useCallback(async () => {
        setStatsLoading(true);
        try {
            const params = {};
            if (dateFrom) params.date_from = dateFrom;
            if (dateTo) params.date_to = dateTo;
            const response = await api.get("/api/admin/security-logs/statistics", {
                params,
            });
            setStats({
                successful_logins: Number(response.data?.successful_logins) || 0,
                failed_logins: Number(response.data?.failed_logins) || 0,
                suspicious_events: Number(response.data?.suspicious_events) || 0,
                admin_actions: Number(response.data?.admin_actions) || 0,
            });
        } catch {
            // Main table handler captures auth/API errors cleanly
        } finally {
            setStatsLoading(false);
        }
    }, [dateFrom, dateTo]);

    const fetchLogs = useCallback(async () => {
        setLoadingLogs(true);
        try {
            const params = {
                filter,
                severity,
                per_page: 20,
                page,
            };
            if (dateFrom) params.date_from = dateFrom;
            if (dateTo) params.date_to = dateTo;
            if (debouncedSearch) params.search = debouncedSearch;

            const response = await api.get("/api/admin/security-logs", { params });
            setEvents(Array.isArray(response.data?.data) ? response.data.data : []);
            setMeta(
                response.data?.meta || {
                    current_page: page,
                    last_page: 1,
                    per_page: 20,
                    total: 0,
                }
            );
            setError("");
        } catch (err) {
            setError(getApiError(err, "Unable to load security and access logs."));
        } finally {
            setLoadingLogs(false);
        }
    }, [dateFrom, dateTo, debouncedSearch, filter, page, severity]);

    const fetchSessions = useCallback(async () => {
        if (!isSuperAdmin) return;
        setSessionsLoading(true);
        try {
            const params = {};
            if (debouncedSessionSearch) params.search = debouncedSessionSearch;
            const response = await api.get("/api/admin/security-sessions", { params });
            setSessionsSupported(response.data?.supported !== false);
            setSessionsUnsupportedReason(response.data?.reason || "");
            setSessions(Array.isArray(response.data?.data) ? response.data.data : []);
            setError("");
        } catch (err) {
            setError(getApiError(err, "Unable to load active sessions."));
        } finally {
            setSessionsLoading(false);
        }
    }, [debouncedSessionSearch, isSuperAdmin]);

    useEffect(() => {
        fetchStatistics();
    }, [fetchStatistics]);

    useEffect(() => {
        fetchLogs();
    }, [fetchLogs]);

    useEffect(() => {
        if (isSuperAdmin && activeTab === "sessions") {
            fetchSessions();
        }
    }, [activeTab, fetchSessions, isSuperAdmin]);

    useEffect(() => {
        if (!selectedEvent && !sessionToRevoke) return () => {};
        const handleKeyDown = (event) => {
            if (event.key === "Escape") {
                setSelectedEvent(null);
                if (!revokingSession) setSessionToRevoke(null);
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [revokingSession, selectedEvent, sessionToRevoke]);

    const handleResetFilters = () => {
        setFilter("all");
        setSeverity("all");
        setDateFrom("");
        setDateTo("");
        setSearch("");
        setDebouncedSearch("");
        setPage(1);
    };

    const handleConfirmRevokeSession = async () => {
        if (!sessionToRevoke || revokingSession) return;
        setRevokingSession(true);
        setError("");
        setNotice("");

        try {
            const response = await api.delete(
                `/api/admin/security-sessions/${sessionToRevoke.public_id}`
            );
            setSessionToRevoke(null);
            setNotice(response.data?.message || "Session revoked successfully.");
            await Promise.all([fetchSessions(), fetchLogs(), fetchStatistics()]);
        } catch (err) {
            setError(getApiError(err, "Unable to revoke the selected session."));
            setSessionToRevoke(null);
        } finally {
            setRevokingSession(false);
        }
    };

    const hasActiveFilters =
        filter !== "all" ||
        severity !== "all" ||
        Boolean(dateFrom) ||
        Boolean(dateTo) ||
        Boolean(search.trim());

    return (
        <main className="page-container admin-security-page">
            <div className="admin-header-row">
                <div>
                    <p className="tf-eyebrow">SECURITY &amp; GOVERNANCE</p>
                    <h2>Security &amp; Access Logs</h2>
                    <p className="admin-subtitle">
                        Monitor authentication history, suspicious activity detections, and administrative actions in Asia/Kolkata.
                    </p>
                </div>

                {isSuperAdmin && (
                    <div
                        className="admin-sec-tabs"
                        role="tablist"
                        aria-label="Security console sections"
                    >
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === "logs"}
                            className={`admin-sec-tab ${activeTab === "logs" ? "is-active" : ""}`}
                            onClick={() => setActiveTab("logs")}
                        >
                            Event History
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === "sessions"}
                            className={`admin-sec-tab ${activeTab === "sessions" ? "is-active" : ""}`}
                            onClick={() => setActiveTab("sessions")}
                        >
                            Active Sessions
                        </button>
                    </div>
                )}
            </div>

            {error && (
                <div className="notification error-message" role="alert">
                    {error}
                    <button type="button" onClick={() => setError("")}>
                        ×
                    </button>
                </div>
            )}

            {notice && (
                <div className="notification success-message" role="status">
                    {notice}
                    <button type="button" onClick={() => setNotice("")}>
                        ×
                    </button>
                </div>
            )}

            {/* Security Overview Cards */}
            <section className="admin-stats-grid" aria-label="Security summary statistics">
                <article className="tf-metric-card">
                    <div className="tf-metric-icon is-success" aria-hidden="true">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                            <polyline points="10 17 15 12 10 7" />
                            <line x1="15" y1="12" x2="3" y2="12" />
                        </svg>
                    </div>
                    <div className="tf-metric-copy">
                        <span className="tf-metric-label">Successful Logins</span>
                        <strong className="tf-metric-value">
                            {statsLoading && !stats ? "…" : stats?.successful_logins ?? 0}
                        </strong>
                    </div>
                </article>

                <article className="tf-metric-card">
                    <div className="tf-metric-icon is-warning" aria-hidden="true">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <circle cx="12" cy="12" r="10" />
                            <line x1="12" y1="8" x2="12" y2="12" />
                            <line x1="12" y1="16" x2="12.01" y2="16" />
                        </svg>
                    </div>
                    <div className="tf-metric-copy">
                        <span className="tf-metric-label">Failed Login Attempts</span>
                        <strong className="tf-metric-value">
                            {statsLoading && !stats ? "…" : stats?.failed_logins ?? 0}
                        </strong>
                    </div>
                </article>

                <article className="tf-metric-card">
                    <div className="tf-metric-icon is-danger" aria-hidden="true">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                            <line x1="12" y1="9" x2="12" y2="13" />
                            <line x1="12" y1="17" x2="12.01" y2="17" />
                        </svg>
                    </div>
                    <div className="tf-metric-copy">
                        <span className="tf-metric-label">Suspicious Events</span>
                        <strong className="tf-metric-value">
                            {statsLoading && !stats ? "…" : stats?.suspicious_events ?? 0}
                        </strong>
                    </div>
                </article>

                <article className="tf-metric-card">
                    <div className="tf-metric-icon is-info" aria-hidden="true">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                        </svg>
                    </div>
                    <div className="tf-metric-copy">
                        <span className="tf-metric-label">Admin Actions</span>
                        <strong className="tf-metric-value">
                            {statsLoading && !stats ? "…" : stats?.admin_actions ?? 0}
                        </strong>
                    </div>
                </article>
            </section>

            {activeTab === "logs" ? (
                <>
                    {/* Filters */}
                    <section className="tf-surface-panel admin-filter-panel" aria-label="Filter security logs">
                        <div className="admin-sec-filter-grid">
                            <div className="admin-filter-field">
                                <label htmlFor="sec-search">Search Email or IP</label>
                                <input
                                    id="sec-search"
                                    type="search"
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    placeholder="user@example.com or 127.0.0.1"
                                />
                            </div>

                            <div className="admin-filter-field">
                                <label htmlFor="sec-event-filter">Event Filter</label>
                                <select
                                    id="sec-event-filter"
                                    value={filter}
                                    onChange={(e) => {
                                        setFilter(e.target.value);
                                        setPage(1);
                                    }}
                                >
                                    <option value="all">All Events</option>
                                    <option value="login_success">Successful Logins</option>
                                    <option value="login_failed">Failed Logins</option>
                                    <option value="suspicious">Suspicious Activity</option>
                                    <option value="admin_actions">Admin Actions</option>
                                </select>
                            </div>

                            <div className="admin-filter-field">
                                <label htmlFor="sec-severity">Severity</label>
                                <select
                                    id="sec-severity"
                                    value={severity}
                                    onChange={(e) => {
                                        setSeverity(e.target.value);
                                        setPage(1);
                                    }}
                                >
                                    <option value="all">All Severities</option>
                                    <option value="low">Low</option>
                                    <option value="medium">Medium</option>
                                    <option value="high">High</option>
                                </select>
                            </div>

                            <div className="admin-filter-field">
                                <label htmlFor="sec-date-from">From Date</label>
                                <input
                                    id="sec-date-from"
                                    type="date"
                                    value={dateFrom}
                                    max={dateTo || undefined}
                                    onChange={(e) => {
                                        setDateFrom(e.target.value);
                                        setPage(1);
                                    }}
                                />
                            </div>

                            <div className="admin-filter-field">
                                <label htmlFor="sec-date-to">To Date</label>
                                <input
                                    id="sec-date-to"
                                    type="date"
                                    value={dateTo}
                                    min={dateFrom || undefined}
                                    onChange={(e) => {
                                        setDateTo(e.target.value);
                                        setPage(1);
                                    }}
                                />
                            </div>
                        </div>

                        <div className="admin-sec-filter-bar-footer">
                            <span className="admin-muted-copy">
                                Security logs are immutable and read-only. Timestamps shown in Asia/Kolkata (IST).
                            </span>

                            <div className="admin-sec-filter-btns">
                                {hasActiveFilters && (
                                    <button
                                        type="button"
                                        className="admin-secondary-btn"
                                        onClick={handleResetFilters}
                                    >
                                        Clear Filters
                                    </button>
                                )}
                                <button
                                    type="button"
                                    className="admin-secondary-btn"
                                    onClick={() => {
                                        fetchStatistics();
                                        fetchLogs();
                                    }}
                                    disabled={loadingLogs}
                                >
                                    Refresh
                                </button>
                            </div>
                        </div>
                    </section>

                    {/* Event History Table */}
                    <section className="tf-surface-panel admin-table-panel" aria-label="Security event history">
                        {loadingLogs ? (
                            <div className="admin-empty-state">Loading security logs...</div>
                        ) : events.length === 0 ? (
                            <div className="admin-empty-state">
                                <h3>No matching security events found.</h3>
                                <p className="admin-muted-copy">
                                    {hasActiveFilters
                                        ? "Try adjusting or clearing your active search and filters."
                                        : "Security and access events will appear here as activity occurs."}
                                </p>
                            </div>
                        ) : (
                            <>
                                <div className="admin-table-scroll">
                                    <table className="admin-table">
                                        <thead>
                                            <tr>
                                                <th>Event</th>
                                                <th>User / Email</th>
                                                <th>Category</th>
                                                <th>IP Address</th>
                                                <th>Device / Browser</th>
                                                <th>Date &amp; Time</th>
                                                <th>Status / Severity</th>
                                                <th>Action</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {events.map((item) => (
                                                <tr
                                                    key={item.uid}
                                                    className={item.is_suspicious ? "is-suspicious-row" : ""}
                                                >
                                                    <td>
                                                        <div className="admin-sec-event-cell">
                                                            <strong>{item.event_label}</strong>
                                                            {item.is_suspicious && (
                                                                <span className="admin-sec-alert-tag">
                                                                    Suspicious Alert
                                                                </span>
                                                            )}
                                                        </div>
                                                    </td>
                                                    <td>
                                                        <div className="admin-sec-actor-cell">
                                                            {item.user_name && <strong>{item.user_name}</strong>}
                                                            <span className="admin-cell-muted">
                                                                {item.email || "—"}
                                                            </span>
                                                        </div>
                                                    </td>
                                                    <td>
                                                        <span className={`admin-sec-cat-badge cat-${item.category}`}>
                                                            {item.category_label}
                                                        </span>
                                                    </td>
                                                    <td className="admin-cell-muted">
                                                        <code>{item.ip_address}</code>
                                                    </td>
                                                    <td className="admin-cell-muted">
                                                        {item.device_info}
                                                    </td>
                                                    <td className="admin-cell-muted">
                                                        {formatIstDateTime(item.created_at)}
                                                    </td>
                                                    <td>
                                                        <div className="admin-sec-status-stack">
                                                            <span className={`admin-sec-sev-badge sev-${item.severity}`}>
                                                                {SEVERITY_LABELS[item.severity] || item.severity}
                                                            </span>
                                                            <span className="admin-sec-status-text">
                                                                {item.status}
                                                            </span>
                                                        </div>
                                                    </td>
                                                    <td>
                                                        <button
                                                            type="button"
                                                            className="admin-row-btn"
                                                            onClick={() => setSelectedEvent(item)}
                                                        >
                                                            Details
                                                        </button>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>

                                {meta.last_page > 1 && (
                                    <div className="admin-pagination">
                                        <button
                                            type="button"
                                            className="admin-secondary-btn"
                                            disabled={meta.current_page <= 1}
                                            onClick={() => setPage((p) => Math.max(1, p - 1))}
                                        >
                                            Previous
                                        </button>
                                        <span>
                                            Page {meta.current_page} of {meta.last_page} ({meta.total} events)
                                        </span>
                                        <button
                                            type="button"
                                            className="admin-secondary-btn"
                                            disabled={meta.current_page >= meta.last_page}
                                            onClick={() =>
                                                setPage((p) => Math.min(meta.last_page, p + 1))
                                            }
                                        >
                                            Next
                                        </button>
                                    </div>
                                )}
                            </>
                        )}
                    </section>
                </>
            ) : (
                /* Super Admin Only: Active Sessions Management */
                <section className="tf-surface-panel admin-table-panel" aria-label="Active sessions">
                    <div className="admin-sessions-head">
                        <div>
                            <h3>Active User Sessions</h3>
                            <p className="admin-muted-copy">
                                Super Admin only. Session tokens and raw cookies are never displayed. Revoking a session immediately terminates that user&apos;s server-side session.
                            </p>
                        </div>

                        <div className="admin-sessions-controls">
                            <input
                                type="search"
                                value={sessionSearch}
                                onChange={(e) => setSessionSearch(e.target.value)}
                                placeholder="Filter by user, email, or IP..."
                                aria-label="Filter active sessions"
                            />
                            <button
                                type="button"
                                className="admin-secondary-btn"
                                onClick={fetchSessions}
                                disabled={sessionsLoading}
                            >
                                Refresh
                            </button>
                        </div>
                    </div>

                    {!sessionsSupported ? (
                        <div className="admin-empty-state">
                            <h3>Session management unavailable</h3>
                            <p className="admin-muted-copy">{sessionsUnsupportedReason}</p>
                        </div>
                    ) : sessionsLoading ? (
                        <div className="admin-empty-state">Loading active database sessions...</div>
                    ) : sessions.length === 0 ? (
                        <div className="admin-empty-state">
                            <h3>No active authenticated sessions found.</h3>
                        </div>
                    ) : (
                        <div className="admin-table-scroll">
                            <table className="admin-table">
                                <thead>
                                    <tr>
                                        <th>User</th>
                                        <th>Role</th>
                                        <th>IP Address</th>
                                        <th>Device / Browser</th>
                                        <th>Session Created</th>
                                        <th>Last Activity</th>
                                        <th>Action</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {sessions.map((sess) => (
                                        <tr key={sess.public_id}>
                                            <td>
                                                <div className="admin-sec-actor-cell">
                                                    <strong>
                                                        {sess.user.name}{" "}
                                                        {sess.is_current && (
                                                            <span className="admin-current-session-badge">
                                                                Current Session
                                                            </span>
                                                        )}
                                                    </strong>
                                                    <span className="admin-cell-muted">
                                                        {sess.user.email}
                                                    </span>
                                                </div>
                                            </td>
                                            <td>
                                                <span className={`admin-user-role-badge role-${sess.user.role}`}>
                                                    {ROLE_LABELS[sess.user.role] || sess.user.role}
                                                </span>
                                            </td>
                                            <td className="admin-cell-muted">
                                                <code>{sess.ip_address}</code>
                                            </td>
                                            <td className="admin-cell-muted">{sess.device_info}</td>
                                            <td className="admin-cell-muted">
                                                {sess.created_at
                                                    ? formatIstDateTime(sess.created_at)
                                                    : "Pre-tracking session"}
                                            </td>
                                            <td className="admin-cell-muted">
                                                {formatIstDateTime(sess.last_activity_at)}
                                            </td>
                                            <td>
                                                {sess.is_current ? (
                                                    <span className="admin-cell-muted">Protected</span>
                                                ) : (
                                                    <button
                                                        type="button"
                                                        className="admin-remove-btn"
                                                        onClick={() => setSessionToRevoke(sess)}
                                                    >
                                                        Revoke Session
                                                    </button>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </section>
            )}

            {/* Event Details Modal */}
            {selectedEvent && (
                <div
                    className="admin-modal-backdrop"
                    onClick={() => setSelectedEvent(null)}
                >
                    <div
                        className="admin-modal"
                        role="dialog"
                        aria-modal="true"
                        aria-label="Security event details"
                        onClick={(event) => event.stopPropagation()}
                    >
                        <div className="admin-modal-header">
                            <div>
                                <p className="tf-eyebrow">{selectedEvent.category_label}</p>
                                <h3>{selectedEvent.event_label}</h3>
                            </div>
                            <button
                                type="button"
                                className="admin-modal-close"
                                onClick={() => setSelectedEvent(null)}
                                aria-label="Close"
                            >
                                ×
                            </button>
                        </div>

                        <div className="admin-modal-body">
                            <div className="admin-detail-meta-grid">
                                <div>
                                    <span>User / Actor</span>
                                    <strong>{selectedEvent.user_name || "—"}</strong>
                                </div>
                                <div>
                                    <span>Email</span>
                                    <strong>{selectedEvent.email || "—"}</strong>
                                </div>
                                <div>
                                    <span>IP Address</span>
                                    <strong>{selectedEvent.ip_address}</strong>
                                </div>
                                <div>
                                    <span>Device / Browser</span>
                                    <strong>{selectedEvent.device_info}</strong>
                                </div>
                                <div>
                                    <span>Status</span>
                                    <strong>{selectedEvent.status}</strong>
                                </div>
                                <div>
                                    <span>Severity</span>
                                    <strong>
                                        {SEVERITY_LABELS[selectedEvent.severity] ||
                                            selectedEvent.severity}
                                    </strong>
                                </div>
                                <div>
                                    <span>Timestamp (IST)</span>
                                    <strong>{formatIstDateTime(selectedEvent.created_at)}</strong>
                                </div>
                                <div>
                                    <span>Event Type</span>
                                    <strong>{selectedEvent.event_type}</strong>
                                </div>
                            </div>

                            {selectedEvent.user_agent && (
                                <div className="admin-detail-message-box">
                                    <span>User Agent</span>
                                    <p>{selectedEvent.user_agent}</p>
                                </div>
                            )}

                            {selectedEvent.metadata &&
                                Object.keys(selectedEvent.metadata).length > 0 && (
                                    <div className="admin-detail-message-box">
                                        <span>Safe Context Metadata</span>
                                        <dl className="admin-sec-meta-list">
                                            {Object.entries(selectedEvent.metadata).map(
                                                ([key, value]) => (
                                                    <div key={key} className="admin-sec-meta-row">
                                                        <dt>{key}</dt>
                                                        <dd>
                                                            {typeof value === "object"
                                                                ? JSON.stringify(value)
                                                                : String(value)}
                                                        </dd>
                                                    </div>
                                                )
                                            )}
                                        </dl>
                                    </div>
                                )}
                        </div>
                    </div>
                </div>
            )}

            {/* Revoke Session Modal */}
            {sessionToRevoke && (
                <div
                    className="admin-modal-backdrop"
                    onClick={() => !revokingSession && setSessionToRevoke(null)}
                >
                    <div
                        className="admin-modal"
                        role="dialog"
                        aria-modal="true"
                        aria-label="Revoke active session"
                        onClick={(event) => event.stopPropagation()}
                    >
                        <div className="admin-modal-header">
                            <div>
                                <p className="tf-eyebrow">SUPER ADMIN SESSION CONTROL</p>
                                <h3>Revoke Active Session</h3>
                            </div>
                            <button
                                type="button"
                                className="admin-modal-close"
                                onClick={() => !revokingSession && setSessionToRevoke(null)}
                                aria-label="Close"
                            >
                                ×
                            </button>
                        </div>

                        <div className="admin-modal-body">
                            <p className="admin-modal-copy">
                                Revoke the active session for{" "}
                                <strong>{sessionToRevoke.user.name}</strong> (
                                {sessionToRevoke.user.email}) from{" "}
                                <strong>{sessionToRevoke.ip_address}</strong> (
                                {sessionToRevoke.device_info})? They will be forced to log in again immediately.
                            </p>

                            <div className="admin-modal-actions">
                                <button
                                    type="button"
                                    className="admin-secondary-btn"
                                    onClick={() => setSessionToRevoke(null)}
                                    disabled={revokingSession}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    className="admin-remove-btn is-solid"
                                    onClick={handleConfirmRevokeSession}
                                    disabled={revokingSession}
                                >
                                    {revokingSession ? "Revoking..." : "Confirm Revoke Session"}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </main>
    );
}

export default AdminSecurityLogs;
