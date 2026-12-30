import { useCallback, useEffect, useState } from "react";
import api from "../lib/api";
import "../styles/admin-shared.css";
import "./AdminFeedback.css";

const CATEGORY_LABELS = {
    general: "General Inquiry",
    feedback: "Feedback",
    bug: "Bug Report",
    feature: "Feature Request",
};

const STATUS_LABELS = {
    new: "New",
    in_progress: "In Progress",
    resolved: "Resolved",
};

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

function AdminFeedback({
    initialSubmissionId = null,
    onInitialSubmissionHandled = null,
}) {
    const [stats, setStats] = useState(null);
    const [submissions, setSubmissions] = useState([]);
    const [meta, setMeta] = useState({
        current_page: 1,
        last_page: 1,
        per_page: 20,
        total: 0,
    });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    // Filters
    const [search, setSearch] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [category, setCategory] = useState("all");
    const [status, setStatus] = useState("all");
    const [dateFrom, setDateFrom] = useState("");
    const [dateTo, setDateTo] = useState("");
    const [page, setPage] = useState(1);

    useEffect(() => {
        const timer = window.setTimeout(() => {
            setDebouncedSearch(search.trim());
            setPage(1);
        }, 220);
        return () => window.clearTimeout(timer);
    }, [search]);

    // Detail modal state
    const [selectedSubmission, setSelectedSubmission] = useState(null);
    const [detailLoading, setDetailLoading] = useState(false);
    const [updatingStatus, setUpdatingStatus] = useState(false);
    const [noteText, setNoteText] = useState("");
    const [savingNote, setSavingNote] = useState(false);
    const [detailError, setDetailError] = useState("");

    const fetchStatistics = useCallback(async () => {
        try {
            const response = await api.get("/api/admin/feedback/statistics");
            setStats({
                total: Number(response.data?.total) || 0,
                new: Number(response.data?.new) || 0,
                in_progress: Number(response.data?.in_progress) || 0,
                resolved: Number(response.data?.resolved) || 0,
            });
        } catch {
            // Handled by main error / role guard if unauthorized
        }
    }, []);

    const fetchFeedbackList = useCallback(async () => {
        setLoading(true);
        try {
            const params = {
                per_page: 20,
                page,
                category,
                status,
            };
            if (debouncedSearch) params.search = debouncedSearch;
            if (dateFrom) params.date_from = dateFrom;
            if (dateTo) params.date_to = dateTo;

            const response = await api.get("/api/admin/feedback", { params });
            setSubmissions(Array.isArray(response.data?.data) ? response.data.data : []);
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
            setError(getApiError(err, "Unable to load feedback submissions."));
        } finally {
            setLoading(false);
        }
    }, [category, dateFrom, dateTo, debouncedSearch, page, status]);

    useEffect(() => {
        fetchStatistics();
    }, [fetchStatistics]);

    useEffect(() => {
        fetchFeedbackList();
    }, [fetchFeedbackList]);

    useEffect(() => {
        if (!selectedSubmission) return () => {};
        const handleKeyDown = (event) => {
            if (event.key === "Escape" && !updatingStatus && !savingNote) {
                setSelectedSubmission(null);
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [savingNote, selectedSubmission, updatingStatus]);

    const openDetails = useCallback(async (item) => {
        setSelectedSubmission(item);
        setDetailLoading(true);
        setDetailError("");
        setNoteText("");
        try {
            const response = await api.get(`/api/admin/feedback/${item.id}`);
            if (response.data?.submission) {
                setSelectedSubmission(response.data.submission);
            }
        } catch (err) {
            setDetailError(getApiError(err, "Unable to load full submission details."));
        } finally {
            setDetailLoading(false);
        }
    }, []);

    useEffect(() => {
        if (!initialSubmissionId) return;
        openDetails({ id: initialSubmissionId, subject: "Loading feedback..." });
        onInitialSubmissionHandled?.();
    }, [initialSubmissionId, onInitialSubmissionHandled, openDetails]);

    const handleStatusUpdate = async (nextStatus) => {
        if (!selectedSubmission || updatingStatus || selectedSubmission.status === nextStatus) {
            return;
        }
        setUpdatingStatus(true);
        setDetailError("");
        setNotice("");

        try {
            const response = await api.patch(
                `/api/admin/feedback/${selectedSubmission.id}/status`,
                { status: nextStatus }
            );
            const updated = response.data?.submission;
            if (updated) {
                setSelectedSubmission(updated);
                setSubmissions((prev) =>
                    prev.map((row) =>
                        row.id === updated.id ? { ...row, status: updated.status } : row
                    )
                );
            }
            setNotice(`Submission marked as ${STATUS_LABELS[nextStatus] || nextStatus}.`);
            await fetchStatistics();
        } catch (err) {
            setDetailError(getApiError(err, "Unable to update feedback status."));
        } finally {
            setUpdatingStatus(false);
        }
    };

    const handleAddNote = async (event) => {
        event.preventDefault();
        if (!selectedSubmission || savingNote) return;
        const trimmed = noteText.trim();
        if (trimmed.length < 2) {
            setDetailError("Private note must be at least 2 characters.");
            return;
        }

        setSavingNote(true);
        setDetailError("");

        try {
            const response = await api.post(
                `/api/admin/feedback/${selectedSubmission.id}/notes`,
                { note: trimmed }
            );
            const createdNote = response.data?.note;
            if (createdNote) {
                setSelectedSubmission((prev) => ({
                    ...prev,
                    notes: [createdNote, ...(prev?.notes || [])],
                }));
                setSubmissions((prev) =>
                    prev.map((row) =>
                        row.id === selectedSubmission.id
                            ? { ...row, notes_count: (Number(row.notes_count) || 0) + 1 }
                            : row
                    )
                );
            }
            setNoteText("");
        } catch (err) {
            setDetailError(getApiError(err, "Unable to save private admin note."));
        } finally {
            setSavingNote(false);
        }
    };

    const handleResetFilters = () => {
        setSearch("");
        setCategory("all");
        setStatus("all");
        setDateFrom("");
        setDateTo("");
        setPage(1);
    };

    const hasFilters =
        Boolean(search.trim()) ||
        category !== "all" ||
        status !== "all" ||
        Boolean(dateFrom) ||
        Boolean(dateTo);

    return (
        <main className="page-container admin-page">
            <div className="admin-header-row">
                <div>
                    <p className="tf-eyebrow">ADMINISTRATION</p>
                    <h2>Feedback Inbox</h2>
                    <p className="admin-subtitle">
                        Review Contact &amp; Feedback submissions, update resolution statuses, and track internal notes.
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
            {notice && (
                <div className="notification success-message" role="status">
                    {notice}
                    <button type="button" onClick={() => setNotice("")}>
                        ×
                    </button>
                </div>
            )}

            {/* Statistics Cards */}
            <section className="admin-stats-grid" aria-label="Feedback statistics">
                <div className="tf-metric-card">
                    <div className="tf-metric-top">
                        <span className="tf-metric-label">Total Submissions</span>
                        <span className="tf-metric-icon" aria-hidden="true">▤</span>
                    </div>
                    <strong className="tf-metric-value">{stats ? stats.total : "—"}</strong>
                    <span className="tf-metric-caption">All stored records</span>
                </div>

                <div className="tf-metric-card">
                    <div className="tf-metric-top">
                        <span className="tf-metric-label">New</span>
                        <span className="tf-metric-icon is-warning" aria-hidden="true">•</span>
                    </div>
                    <strong className="tf-metric-value">{stats ? stats.new : "—"}</strong>
                    <span className="tf-metric-caption">Awaiting review</span>
                </div>

                <div className="tf-metric-card">
                    <div className="tf-metric-top">
                        <span className="tf-metric-label">In Progress</span>
                        <span className="tf-metric-icon is-info" aria-hidden="true">↻</span>
                    </div>
                    <strong className="tf-metric-value">{stats ? stats.in_progress : "—"}</strong>
                    <span className="tf-metric-caption">Under investigation</span>
                </div>

                <div className="tf-metric-card">
                    <div className="tf-metric-top">
                        <span className="tf-metric-label">Resolved</span>
                        <span className="tf-metric-icon is-success" aria-hidden="true">✓</span>
                    </div>
                    <strong className="tf-metric-value">{stats ? stats.resolved : "—"}</strong>
                    <span className="tf-metric-caption">Completed &amp; closed</span>
                </div>
            </section>

            {/* Search & Filters */}
            <section className="tf-surface-panel admin-filter-panel" aria-label="Feedback filters">
                <div className="admin-filter-grid">
                    <div className="admin-filter-field admin-filter-search">
                        <label htmlFor="admin-fb-search">Search</label>
                        <input
                            id="admin-fb-search"
                            type="search"
                            placeholder="Subject, message, submitter name or email..."
                            value={search}
                            onChange={(e) => {
                                setSearch(e.target.value);
                                setPage(1);
                            }}
                        />
                    </div>

                    <div className="admin-filter-field">
                        <label htmlFor="admin-fb-category">Category</label>
                        <select
                            id="admin-fb-category"
                            value={category}
                            onChange={(e) => {
                                setCategory(e.target.value);
                                setPage(1);
                            }}
                        >
                            <option value="all">All Categories</option>
                            <option value="general">General Inquiry</option>
                            <option value="feedback">Feedback</option>
                            <option value="bug">Bug Report</option>
                            <option value="feature">Feature Request</option>
                        </select>
                    </div>

                    <div className="admin-filter-field">
                        <label htmlFor="admin-fb-status">Status</label>
                        <select
                            id="admin-fb-status"
                            value={status}
                            onChange={(e) => {
                                setStatus(e.target.value);
                                setPage(1);
                            }}
                        >
                            <option value="all">All Statuses</option>
                            <option value="new">New</option>
                            <option value="in_progress">In Progress</option>
                            <option value="resolved">Resolved</option>
                        </select>
                    </div>

                    <div className="admin-filter-field">
                        <label htmlFor="admin-fb-from">From Date</label>
                        <input
                            id="admin-fb-from"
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
                        <label htmlFor="admin-fb-to">To Date</label>
                        <input
                            id="admin-fb-to"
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
                            Reset Filters
                        </button>
                    </div>
                )}
            </section>

            {/* Feedback Table */}
            <section className="tf-surface-panel admin-table-panel">
                {loading ? (
                    <div className="admin-empty-state">Loading feedback submissions...</div>
                ) : submissions.length === 0 ? (
                    <div className="admin-empty-state">
                        <h3>
                            {hasFilters
                                ? "No submissions match your current filters."
                                : "No feedback submissions yet."}
                        </h3>
                    </div>
                ) : (
                    <div className="admin-table-scroll">
                        <table className="admin-table">
                            <thead>
                                <tr>
                                    <th>Subject</th>
                                    <th>Category</th>
                                    <th>Submitted By</th>
                                    <th>Account Email</th>
                                    <th>Submitted Date</th>
                                    <th>Status</th>
                                    <th>Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                {submissions.map((item) => (
                                    <tr key={item.id}>
                                        <td className="admin-cell-subject">
                                            <strong title={item.subject}>{item.subject}</strong>
                                            {Number(item.notes_count) > 0 && (
                                                <span className="admin-notes-chip">
                                                    {item.notes_count}{" "}
                                                    {Number(item.notes_count) === 1 ? "note" : "notes"}
                                                </span>
                                            )}
                                        </td>
                                        <td>
                                            <span className={`admin-cat-badge cat-${item.category}`}>
                                                {CATEGORY_LABELS[item.category] || item.category}
                                            </span>
                                        </td>
                                        <td>{item.user?.name || "Unknown User"}</td>
                                        <td className="admin-cell-muted">
                                            {item.user?.email || "—"}
                                        </td>
                                        <td className="admin-cell-muted">
                                            {formatDateTime(item.created_at)}
                                        </td>
                                        <td>
                                            <span className={`admin-status-badge status-${item.status}`}>
                                                {STATUS_LABELS[item.status] || item.status}
                                            </span>
                                        </td>
                                        <td>
                                            <button
                                                type="button"
                                                className="admin-row-btn"
                                                onClick={() => openDetails(item)}
                                            >
                                                View Details
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                {meta.last_page > 1 && (
                    <nav className="admin-pagination" aria-label="Feedback inbox pagination">
                        <button
                            type="button"
                            className="admin-secondary-btn"
                            disabled={loading || meta.current_page <= 1}
                            onClick={() => setPage((p) => Math.max(1, p - 1))}
                        >
                            Previous
                        </button>
                        <span>
                            Page {meta.current_page} of {meta.last_page} ({meta.total} total)
                        </span>
                        <button
                            type="button"
                            className="admin-secondary-btn"
                            disabled={loading || meta.current_page >= meta.last_page}
                            onClick={() => setPage((p) => Math.min(meta.last_page, p + 1))}
                        >
                            Next
                        </button>
                    </nav>
                )}
            </section>

            {/* Submission Details & Private Notes Modal */}
            {selectedSubmission && (
                <div
                    className="admin-modal-backdrop"
                    onClick={() => {
                        if (!updatingStatus && !savingNote) {
                            setSelectedSubmission(null);
                        }
                    }}
                >
                    <div
                        className="admin-modal admin-feedback-modal"
                        role="dialog"
                        aria-modal="true"
                        aria-label={`Submission ${selectedSubmission.subject}`}
                        onClick={(event) => event.stopPropagation()}
                    >
                        <div className="admin-modal-header">
                            <div>
                                <p className="tf-eyebrow">SUBMISSION #{selectedSubmission.id}</p>
                                <h3>{selectedSubmission.subject}</h3>
                            </div>
                            <button
                                type="button"
                                className="admin-modal-close"
                                aria-label="Close submission details"
                                disabled={updatingStatus || savingNote}
                                onClick={() => setSelectedSubmission(null)}
                            >
                                ×
                            </button>
                        </div>

                        <div className="admin-modal-body">
                            {detailError && (
                                <div className="notification error-message" role="alert">
                                    {detailError}
                                </div>
                            )}

                            <div className="admin-detail-meta-grid">
                                <div>
                                    <span>Submitted By</span>
                                    <strong>{selectedSubmission.user?.name || "Unknown User"}</strong>
                                </div>
                                <div>
                                    <span>Account Email</span>
                                    <strong>{selectedSubmission.user?.email || "—"}</strong>
                                </div>
                                <div>
                                    <span>Category</span>
                                    <strong>
                                        {CATEGORY_LABELS[selectedSubmission.category] ||
                                            selectedSubmission.category}
                                    </strong>
                                </div>
                                <div>
                                    <span>Submitted At</span>
                                    <strong>{formatDateTime(selectedSubmission.created_at)}</strong>
                                </div>
                            </div>

                            <div className="admin-detail-message-box">
                                <span>Message</span>
                                <p>{selectedSubmission.message}</p>
                            </div>

                            <div className="admin-status-control-row">
                                <label htmlFor="admin-detail-status">Status:</label>
                                <select
                                    id="admin-detail-status"
                                    value={selectedSubmission.status || "new"}
                                    disabled={updatingStatus || detailLoading}
                                    onChange={(e) => handleStatusUpdate(e.target.value)}
                                >
                                    <option value="new">New</option>
                                    <option value="in_progress">In Progress</option>
                                    <option value="resolved">Resolved</option>
                                </select>
                            </div>

                            <div className="admin-notes-section">
                                <h4>Private Admin Notes</h4>
                                <p className="admin-notes-hint">
                                    Visible only to TaskFlow administrators. Normal users cannot view these notes.
                                </p>

                                <form className="admin-note-form" onSubmit={handleAddNote}>
                                    <textarea
                                        rows={3}
                                        maxLength={2000}
                                        placeholder="Add an internal note..."
                                        value={noteText}
                                        disabled={savingNote}
                                        onChange={(e) => setNoteText(e.target.value)}
                                    />
                                    <button
                                        type="submit"
                                        className="primary-button admin-note-submit"
                                        disabled={savingNote || noteText.trim().length < 2}
                                    >
                                        {savingNote ? "Saving Note..." : "Add Private Note"}
                                    </button>
                                </form>

                                {detailLoading ? (
                                    <p className="admin-notes-empty">Loading notes...</p>
                                ) : !selectedSubmission.notes?.length ? (
                                    <p className="admin-notes-empty">No private notes yet.</p>
                                ) : (
                                    <ul className="admin-notes-list">
                                        {selectedSubmission.notes.map((noteItem) => (
                                            <li key={noteItem.id} className="admin-note-item">
                                                <div className="admin-note-meta">
                                                    <strong>
                                                        {noteItem.admin_user?.name || "Admin"}
                                                    </strong>
                                                    <span>
                                                        {formatDateTime(noteItem.created_at)}
                                                    </span>
                                                </div>
                                                <p>{noteItem.note}</p>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </main>
    );
}

export default AdminFeedback;
