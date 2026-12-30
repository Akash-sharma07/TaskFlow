import { useCallback, useEffect, useState } from "react";
import api from "../lib/api";
import "../styles/admin-shared.css";
import "./AdminUserDetails.css";

const ROLE_LABELS = {
    user: "User",
    admin: "Admin",
    super_admin: "Super Admin",
};

const STATUS_LABELS = {
    active: "Active",
    suspended: "Suspended",
};

const AUDIT_LABELS = {
    user_suspended: "Account Suspended",
    user_restored: "Account Restored",
    admin_granted: "Admin Granted",
    admin_revoked: "Admin Revoked",
    user_permanently_deleted: "Account Permanently Deleted",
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

function formatDuration(totalSeconds) {
    const seconds = Math.max(0, Number(totalSeconds) || 0);
    if (seconds === 0) return "0m";
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    if (hours > 0) {
        return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
    }
    if (minutes > 0) return `${minutes}m`;
    return `${seconds}s`;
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

function AdminUserDetails({ userId, onNavigate }) {
    const [detail, setDetail] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    // Suspend Modal
    const [showSuspendModal, setShowSuspendModal] = useState(false);
    const [suspendReason, setSuspendReason] = useState("");
    const [suspending, setSuspending] = useState(false);
    const [modalError, setModalError] = useState("");

    // Restore Modal
    const [showRestoreModal, setShowRestoreModal] = useState(false);
    const [restoring, setRestoring] = useState(false);

    // Permanent Delete Modal (Super Admin only)
    const [showDeleteModal, setShowDeleteModal] = useState(false);
    const [confirmEmail, setConfirmEmail] = useState("");
    const [deleting, setDeleting] = useState(false);

    const fetchUserDetail = useCallback(async () => {
        setLoading(true);
        try {
            const response = await api.get(`/api/admin/users/${userId}`);
            setDetail(response.data);
            setError("");
        } catch (err) {
            setError(getApiError(err, "Unable to load user account details."));
        } finally {
            setLoading(false);
        }
    }, [userId]);

    useEffect(() => {
        fetchUserDetail();
    }, [fetchUserDetail]);

    useEffect(() => {
        if (!showSuspendModal && !showRestoreModal && !showDeleteModal) {
            return () => {};
        }
        const handleKeyDown = (event) => {
            if (event.key === "Escape") {
                if (!suspending) setShowSuspendModal(false);
                if (!restoring) setShowRestoreModal(false);
                if (!deleting) setShowDeleteModal(false);
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [showSuspendModal, showRestoreModal, showDeleteModal, suspending, restoring, deleting]);

    const handleSuspendSubmit = async (event) => {
        event.preventDefault();
        if (suspending) return;
        const trimmed = suspendReason.trim();
        if (trimmed.length < 5) {
            setModalError("Suspension reason must be at least 5 characters.");
            return;
        }

        setSuspending(true);
        setModalError("");
        setNotice("");

        try {
            const response = await api.post(`/api/admin/users/${userId}/suspend`, {
                reason: trimmed,
            });
            setShowSuspendModal(false);
            setSuspendReason("");
            setNotice(response.data?.message || "Account suspended.");
            await fetchUserDetail();
        } catch (err) {
            setModalError(getApiError(err, "Unable to suspend this account."));
        } finally {
            setSuspending(false);
        }
    };

    const handleRestoreConfirm = async () => {
        if (restoring) return;
        setRestoring(true);
        setModalError("");
        setNotice("");

        try {
            const response = await api.post(`/api/admin/users/${userId}/restore`);
            setShowRestoreModal(false);
            setNotice(response.data?.message || "Account restored.");
            await fetchUserDetail();
        } catch (err) {
            setModalError(getApiError(err, "Unable to restore this account."));
        } finally {
            setRestoring(false);
        }
    };

    const handlePermanentDeleteSubmit = async (event) => {
        event.preventDefault();
        if (deleting) return;

        setDeleting(true);
        setModalError("");

        try {
            const response = await api.delete(`/api/admin/users/${userId}`, {
                data: { confirm_email: confirmEmail.trim() },
            });
            try {
                window.sessionStorage.setItem(
                    "tf_admin_users_notice",
                    response.data?.message || "User account and all associated data permanently deleted."
                );
            } catch {
                // Ignore storage errors
            }
            onNavigate("/admin/users", true);
        } catch (err) {
            setModalError(getApiError(err, "Unable to permanently delete this account."));
        } finally {
            setDeleting(false);
        }
    };

    const targetUser = detail?.user;
    const summary = detail?.activity_summary;
    const permissions = detail?.permissions || {};
    const auditLogs = Array.isArray(detail?.audit_logs) ? detail.audit_logs : [];

    const emailMatchesConfirmation =
        Boolean(targetUser?.email) &&
        confirmEmail.trim().toLowerCase() === targetUser.email.toLowerCase();

    return (
        <main className="page-container admin-user-detail-page">
            <div className="admin-detail-topbar">
                <button
                    type="button"
                    className="admin-secondary-btn"
                    onClick={() => onNavigate("/admin/users")}
                >
                    ← Back to User Management
                </button>

                {targetUser && (
                    <button
                        type="button"
                        className="primary-button admin-timeline-link-btn"
                        onClick={() => onNavigate(`/admin/users/${targetUser.id}/activities`)}
                    >
                        View Activity Timeline
                    </button>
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

            {loading ? (
                <section className="tf-surface-panel admin-empty-state">
                    Loading user details...
                </section>
            ) : !targetUser && error ? (
                <section className="tf-surface-panel admin-empty-state">
                    <h3>Unable to load user details</h3>
                    <p className="admin-muted-copy">{error}</p>
                    <button
                        type="button"
                        className="admin-secondary-btn"
                        onClick={() => fetchUserDetail()}
                    >
                        Retry
                    </button>
                </section>
            ) : !targetUser ? (
                <section className="tf-surface-panel admin-empty-state">
                    <h3>User not found</h3>
                    <p className="admin-muted-copy">
                        This user account may have been deleted or does not exist.
                    </p>
                </section>
            ) : (
                <>
                    {/* User Identity Summary */}
                    <section className="tf-surface-panel admin-user-profile-card">
                        <div className="admin-user-profile-top">
                            <div className="admin-user-identity">
                                <div className="admin-user-avatar is-large" aria-hidden="true">
                                    {targetUser.profile_image_url ? (
                                        <img src={targetUser.profile_image_url} alt="" />
                                    ) : (
                                        <span>{getInitials(targetUser.name)}</span>
                                    )}
                                </div>
                                <div>
                                    <div className="admin-user-badges-row">
                                        <span className={`admin-user-role-badge role-${targetUser.role}`}>
                                            {ROLE_LABELS[targetUser.role] || targetUser.role}
                                        </span>
                                        <span className={`admin-account-status-badge status-${targetUser.status}`}>
                                            {STATUS_LABELS[targetUser.status] || targetUser.status}
                                        </span>
                                        {targetUser.is_protected && (
                                            <span className="admin-protected-inline">
                                                Protected Account
                                            </span>
                                        )}
                                    </div>
                                    <h2>{targetUser.name}</h2>
                                    <p className="admin-user-email">{targetUser.email}</p>
                                </div>
                            </div>
                        </div>

                        <div className="admin-user-meta-grid">
                            <div>
                                <span>Registered</span>
                                <strong>{formatDateTime(targetUser.created_at)}</strong>
                            </div>
                            <div>
                                <span>Role Assigned</span>
                                <strong>
                                    {targetUser.role === "user"
                                        ? "Standard Account"
                                        : formatDateTime(targetUser.role_assigned_at || targetUser.created_at)}
                                </strong>
                            </div>
                            <div>
                                <span>Last Restored</span>
                                <strong>{formatDateTime(targetUser.restored_at)}</strong>
                            </div>
                            <div>
                                <span>Logged Activity Events</span>
                                <strong>{summary?.total_logged_activities ?? 0}</strong>
                            </div>
                        </div>

                        {targetUser.status === "suspended" && (
                            <div className="admin-suspension-banner" role="status">
                                <div>
                                    <strong>Account Currently Suspended</strong>
                                    <p>
                                        Suspended on {formatDateTime(targetUser.suspended_at)}
                                        {targetUser.suspended_by
                                            ? ` by ${targetUser.suspended_by.name} (${targetUser.suspended_by.email})`
                                            : ""}
                                        .
                                    </p>
                                    {targetUser.suspension_reason && (
                                        <p className="admin-suspension-reason">
                                            Reason: {targetUser.suspension_reason}
                                        </p>
                                    )}
                                </div>
                            </div>
                        )}
                    </section>

                    {/* Aggregate Account Activity Summary */}
                    <section className="admin-detail-section">
                        <div className="admin-detail-section-header">
                            <div>
                                <h3>Account Activity Summary</h3>
                                <p className="admin-muted-copy">
                                    Aggregated productivity counts stored in TaskFlow (private task and file contents are excluded).
                                </p>
                            </div>
                        </div>

                        <div className="admin-summary-grid">
                            <article className="tf-metric-card">
                                <div className="tf-metric-copy">
                                    <span className="tf-metric-label">Total Tasks</span>
                                    <strong className="tf-metric-value">{summary?.total_tasks ?? 0}</strong>
                                </div>
                            </article>

                            <article className="tf-metric-card">
                                <div className="tf-metric-copy">
                                    <span className="tf-metric-label">Completed Tasks</span>
                                    <strong className="tf-metric-value">{summary?.completed_tasks ?? 0}</strong>
                                </div>
                            </article>

                            <article className="tf-metric-card">
                                <div className="tf-metric-copy">
                                    <span className="tf-metric-label">Pending Tasks</span>
                                    <strong className="tf-metric-value">{summary?.pending_tasks ?? 0}</strong>
                                </div>
                            </article>

                            <article className="tf-metric-card">
                                <div className="tf-metric-copy">
                                    <span className="tf-metric-label">Focus Sessions</span>
                                    <strong className="tf-metric-value">{summary?.total_focus_sessions ?? 0}</strong>
                                </div>
                            </article>

                            <article className="tf-metric-card">
                                <div className="tf-metric-copy">
                                    <span className="tf-metric-label">Total Focused Time</span>
                                    <strong className="tf-metric-value">
                                        {formatDuration(summary?.total_focused_seconds)}
                                    </strong>
                                </div>
                            </article>

                            <article className="tf-metric-card">
                                <div className="tf-metric-copy">
                                    <span className="tf-metric-label">Recurring Schedules</span>
                                    <strong className="tf-metric-value">{summary?.total_recurring_tasks ?? 0}</strong>
                                </div>
                            </article>

                            <article className="tf-metric-card">
                                <div className="tf-metric-copy">
                                    <span className="tf-metric-label">Contact Submissions</span>
                                    <strong className="tf-metric-value">{summary?.total_contact_submissions ?? 0}</strong>
                                </div>
                            </article>

                            <article className="tf-metric-card">
                                <div className="tf-metric-copy">
                                    <span className="tf-metric-label">Tasks in Trash</span>
                                    <strong className="tf-metric-value">{summary?.trashed_tasks ?? 0}</strong>
                                </div>
                            </article>
                        </div>
                    </section>

                    {/* Account Access & Safety Controls */}
                    <section className="tf-surface-panel admin-controls-panel" aria-label="Account controls">
                        <div className="admin-controls-header">
                            <div>
                                <h3>Account Controls</h3>
                                <p className="admin-muted-copy">
                                    Suspend access without erasing data, restore suspended accounts, or (Super Admin only) permanently delete an account.
                                </p>
                            </div>
                        </div>

                        {targetUser.is_protected ? (
                            <p className="admin-protected-note">
                                The Super Admin account is permanently protected. Suspension and deletion actions are blocked at the application and database layers.
                            </p>
                        ) : !permissions.can_suspend && !permissions.can_restore && !permissions.can_delete ? (
                            <p className="admin-protected-note">
                                You do not have permission to suspend or delete this account.
                            </p>
                        ) : (
                            <div className="admin-controls-actions">
                                {permissions.can_suspend && (
                                    <button
                                        type="button"
                                        className="admin-warn-btn"
                                        onClick={() => {
                                            setSuspendReason("");
                                            setModalError("");
                                            setShowSuspendModal(true);
                                        }}
                                    >
                                        Suspend Account
                                    </button>
                                )}

                                {permissions.can_restore && (
                                    <button
                                        type="button"
                                        className="admin-restore-btn"
                                        onClick={() => {
                                            setModalError("");
                                            setShowRestoreModal(true);
                                        }}
                                    >
                                        Restore Account
                                    </button>
                                )}

                                {permissions.can_delete && (
                                    <button
                                        type="button"
                                        className="admin-remove-btn is-solid"
                                        onClick={() => {
                                            setConfirmEmail("");
                                            setModalError("");
                                            setShowDeleteModal(true);
                                        }}
                                    >
                                        Permanently Delete User
                                    </button>
                                )}
                            </div>
                        )}
                    </section>

                    {/* Moderation Audit Logs for this user */}
                    {auditLogs.length > 0 && (
                        <section className="tf-surface-panel admin-audit-panel" aria-label="Account moderation history">
                            <div className="admin-list-header">
                                <div>
                                    <h3>Moderation &amp; Role Audit Trail</h3>
                                    <p>Recent administrative actions recorded for this account.</p>
                                </div>
                            </div>

                            <ul className="admin-audit-list">
                                {auditLogs.map((log) => (
                                    <li key={log.id} className="admin-audit-item">
                                        <span className="admin-audit-badge">
                                            {AUDIT_LABELS[log.action] || log.action}
                                        </span>
                                        <span className="admin-audit-copy">
                                            by <strong>{log.actor?.name || "System"}</strong>
                                            {log.metadata?.reason ? ` — Reason: ${log.metadata.reason}` : ""}
                                        </span>
                                        <span className="admin-audit-date">
                                            {formatDateTime(log.created_at)}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                </>
            )}

            {/* Suspend Account Modal */}
            {showSuspendModal && targetUser && (
                <div
                    className="admin-modal-backdrop"
                    onClick={() => !suspending && setShowSuspendModal(false)}
                >
                    <div
                        className="admin-modal"
                        role="dialog"
                        aria-modal="true"
                        aria-label="Suspend user account"
                        onClick={(event) => event.stopPropagation()}
                    >
                        <div className="admin-modal-header">
                            <div>
                                <p className="tf-eyebrow">ACCOUNT ACCESS</p>
                                <h3>Suspend Account</h3>
                            </div>
                            <button
                                type="button"
                                className="admin-modal-close"
                                onClick={() => !suspending && setShowSuspendModal(false)}
                                aria-label="Close"
                            >
                                ×
                            </button>
                        </div>

                        <form className="admin-modal-body" onSubmit={handleSuspendSubmit}>
                            <p className="admin-modal-copy">
                                Suspending <strong>{targetUser.name}</strong> ({targetUser.email}) immediately terminates active sessions and blocks login. Their existing tasks and files remain preserved for restoration.
                            </p>

                            {modalError && (
                                <div className="notification error-message" role="alert">
                                    {modalError}
                                </div>
                            )}

                            <div className="admin-filter-field">
                                <label htmlFor="suspend-reason-input">
                                    Suspension Reason (Required)
                                </label>
                                <textarea
                                    id="suspend-reason-input"
                                    rows={3}
                                    value={suspendReason}
                                    onChange={(e) => setSuspendReason(e.target.value)}
                                    placeholder="Explain why this account is being suspended (min. 5 characters)..."
                                    required
                                    maxLength={500}
                                />
                            </div>

                            <div className="admin-modal-actions">
                                <button
                                    type="button"
                                    className="admin-secondary-btn"
                                    onClick={() => setShowSuspendModal(false)}
                                    disabled={suspending}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="admin-warn-btn is-solid"
                                    disabled={suspending || suspendReason.trim().length < 5}
                                >
                                    {suspending ? "Suspending..." : "Confirm Suspension"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Restore Account Confirmation Modal */}
            {showRestoreModal && targetUser && (
                <div
                    className="admin-modal-backdrop"
                    onClick={() => !restoring && setShowRestoreModal(false)}
                >
                    <div
                        className="admin-modal"
                        role="dialog"
                        aria-modal="true"
                        aria-label="Restore user account"
                        onClick={(event) => event.stopPropagation()}
                    >
                        <div className="admin-modal-header">
                            <div>
                                <p className="tf-eyebrow">ACCOUNT ACCESS</p>
                                <h3>Restore Account</h3>
                            </div>
                            <button
                                type="button"
                                className="admin-modal-close"
                                onClick={() => !restoring && setShowRestoreModal(false)}
                                aria-label="Close"
                            >
                                ×
                            </button>
                        </div>

                        <div className="admin-modal-body">
                            <p className="admin-modal-copy">
                                Restore access for <strong>{targetUser.name}</strong> ({targetUser.email})? They will be able to log in and use TaskFlow immediately.
                            </p>

                            {modalError && (
                                <div className="notification error-message" role="alert">
                                    {modalError}
                                </div>
                            )}

                            <div className="admin-modal-actions">
                                <button
                                    type="button"
                                    className="admin-secondary-btn"
                                    onClick={() => setShowRestoreModal(false)}
                                    disabled={restoring}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    className="admin-restore-btn is-solid"
                                    onClick={handleRestoreConfirm}
                                    disabled={restoring}
                                >
                                    {restoring ? "Restoring..." : "Confirm Restore"}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Permanent Delete Confirmation Modal (Super Admin Only) */}
            {showDeleteModal && targetUser && (
                <div
                    className="admin-modal-backdrop"
                    onClick={() => !deleting && setShowDeleteModal(false)}
                >
                    <div
                        className="admin-modal"
                        role="dialog"
                        aria-modal="true"
                        aria-label="Permanently delete user"
                        onClick={(event) => event.stopPropagation()}
                    >
                        <div className="admin-modal-header">
                            <div>
                                <p className="tf-eyebrow">SUPER ADMIN DANGER ZONE</p>
                                <h3>Permanently Delete User</h3>
                            </div>
                            <button
                                type="button"
                                className="admin-modal-close"
                                onClick={() => !deleting && setShowDeleteModal(false)}
                                aria-label="Close"
                            >
                                ×
                            </button>
                        </div>

                        <form className="admin-modal-body" onSubmit={handlePermanentDeleteSubmit}>
                            <div className="admin-danger-warning" role="alert">
                                <strong>This action cannot be undone.</strong>
                                <p>
                                    Deleting <strong>{targetUser.name}</strong> permanently erases their account, tasks, subtasks, recurring schedules, uploaded attachments, focus history, notifications, feedback messages, and active sessions.
                                </p>
                            </div>

                            {modalError && (
                                <div className="notification error-message" role="alert">
                                    {modalError}
                                </div>
                            )}

                            <div className="admin-filter-field">
                                <label htmlFor="delete-confirm-email">
                                    Type <strong>{targetUser.email}</strong> to confirm permanent deletion:
                                </label>
                                <input
                                    id="delete-confirm-email"
                                    type="email"
                                    value={confirmEmail}
                                    onChange={(e) => setConfirmEmail(e.target.value)}
                                    placeholder={targetUser.email}
                                    autoComplete="off"
                                    required
                                />
                            </div>

                            <div className="admin-modal-actions">
                                <button
                                    type="button"
                                    className="admin-secondary-btn"
                                    onClick={() => setShowDeleteModal(false)}
                                    disabled={deleting}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="admin-remove-btn is-solid"
                                    disabled={deleting || !emailMatchesConfirmation}
                                >
                                    {deleting ? "Deleting Permanently..." : "Delete Account Permanently"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </main>
    );
}

export default AdminUserDetails;
