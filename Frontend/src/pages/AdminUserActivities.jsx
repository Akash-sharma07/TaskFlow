import { useCallback, useEffect, useState } from "react";
import api from "../lib/api";
import "../styles/admin-shared.css";
import "./AdminUserActivities.css";

function formatDateTime(iso) {
    if (!iso) return "—";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
    }).format(date);
}

function getApiError(error, fallback) {
    const errs = error.response?.data?.errors;
    if (errs) {
        const first = Object.values(errs).flat()[0];
        if (first) return first;
    }
    return error.response?.data?.message || error.message || fallback;
}

function renderCategoryIcon(category) {
    if (category === "focus") {
        return (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="9" />
                <polyline points="12 7 12 12 15 14" />
            </svg>
        );
    }
    if (category === "visits") {
        return (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                <polyline points="10 17 15 12 10 7" />
                <line x1="15" y1="12" x2="3" y2="12" />
            </svg>
        );
    }
    return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="9 11 12 14 22 4" />
            <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
        </svg>
    );
}

function AdminUserActivities({ userId, onNavigate }) {
    const [targetUser, setTargetUser] = useState(null);
    const [activities, setActivities] = useState([]);
    const [meta, setMeta] = useState({
        current_page: 1,
        last_page: 1,
        per_page: 20,
        total: 0,
    });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const [category, setCategory] = useState("all");
    const [dateFrom, setDateFrom] = useState("");
    const [dateTo, setDateTo] = useState("");
    const [page, setPage] = useState(1);

    const fetchActivities = useCallback(async () => {
        setLoading(true);
        try {
            const params = {
                per_page: 20,
                page,
                category,
            };
            if (dateFrom) params.date_from = dateFrom;
            if (dateTo) params.date_to = dateTo;

            const response = await api.get(`/api/admin/users/${userId}/activities`, {
                params,
            });
            setTargetUser(response.data?.user || null);
            setActivities(Array.isArray(response.data?.data) ? response.data.data : []);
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
            setError(getApiError(err, "Unable to load user activity timeline."));
        } finally {
            setLoading(false);
        }
    }, [category, dateFrom, dateTo, page, userId]);

    useEffect(() => {
        fetchActivities();
    }, [fetchActivities]);

    const handleResetFilters = () => {
        setCategory("all");
        setDateFrom("");
        setDateTo("");
        setPage(1);
    };

    const hasFilters = category !== "all" || Boolean(dateFrom) || Boolean(dateTo);

    return (
        <main className="page-container admin-user-activities-page">
            <div className="admin-detail-topbar">
                <button
                    type="button"
                    className="admin-secondary-btn"
                    onClick={() => onNavigate(`/admin/users/${userId}`)}
                >
                    ← Back to User Details
                </button>
                <button
                    type="button"
                    className="admin-secondary-btn"
                    onClick={() => onNavigate("/admin/users")}
                >
                    User Directory
                </button>
            </div>

            <div className="admin-header-row">
                <div>
                    <p className="tf-eyebrow">ACTIVITY MONITORING</p>
                    <h2>
                        {targetUser ? `${targetUser.name} — Activity Timeline` : "User Activity Timeline"}
                    </h2>
                    <p className="admin-subtitle">
                        {targetUser
                            ? `${targetUser.email} · Showing recorded TaskFlow activity logs (newest first).`
                            : "Chronological record of actual user activity events."}
                    </p>
                </div>
            </div>

            {error && (
                <div className="notification error-message" role="alert">
                    {error}
                    <button type="button" onClick={() => setError("")}>
                        ×
                    </button>
                </div>
            )}

            {/* Activity Filters */}
            <section className="tf-surface-panel admin-filter-panel" aria-label="Filter activities">
                <div className="admin-activities-filter-grid">
                    <div className="admin-filter-field">
                        <label htmlFor="activity-category-filter">Activity Category</label>
                        <select
                            id="activity-category-filter"
                            value={category}
                            onChange={(e) => {
                                setCategory(e.target.value);
                                setPage(1);
                            }}
                        >
                            <option value="all">All Categories</option>
                            <option value="tasks">Tasks</option>
                            <option value="focus">Focus Sessions</option>
                            <option value="visits">App Visits</option>
                        </select>
                    </div>

                    <div className="admin-filter-field">
                        <label htmlFor="activity-date-from">From Date</label>
                        <input
                            id="activity-date-from"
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
                        <label htmlFor="activity-date-to">To Date</label>
                        <input
                            id="activity-date-to"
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

                {hasFilters && (
                    <div className="admin-filter-actions">
                        <button
                            type="button"
                            className="admin-secondary-btn"
                            onClick={handleResetFilters}
                        >
                            Clear Filters
                        </button>
                    </div>
                )}
            </section>

            {/* Activity Timeline */}
            <section className="tf-surface-panel admin-timeline-panel" aria-label="Activity events">
                {loading ? (
                    <div className="admin-empty-state">Loading user activities...</div>
                ) : activities.length === 0 ? (
                    <div className="admin-empty-state">
                        <h3>No activity events found.</h3>
                        <p className="admin-muted-copy">
                            {hasFilters
                                ? "Try widening the selected category or date range."
                                : "This user does not have any recorded activity events yet."}
                        </p>
                    </div>
                ) : (
                    <>
                        <ul className="admin-timeline-list">
                            {activities.map((entry) => (
                                <li key={entry.id} className="admin-timeline-item">
                                    <div
                                        className={`admin-timeline-icon cat-${entry.category}`}
                                        aria-hidden="true"
                                    >
                                        {renderCategoryIcon(entry.category)}
                                    </div>

                                    <div className="admin-timeline-body">
                                        <div className="admin-timeline-top">
                                            <strong>{entry.label}</strong>
                                            <span className={`admin-timeline-cat cat-${entry.category}`}>
                                                {entry.category_label}
                                            </span>
                                        </div>
                                        <p>{entry.description}</p>
                                    </div>

                                    <div className="admin-timeline-time">
                                        {formatDateTime(entry.created_at)}
                                    </div>
                                </li>
                            ))}
                        </ul>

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
        </main>
    );
}

export default AdminUserActivities;
