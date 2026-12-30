import { useCallback, useEffect, useState } from "react";
import api from "../lib/api";
import "../styles/admin-shared.css";
import "./AdminManagement.css";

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

function getApiError(error, fallback) {
    const errs = error.response?.data?.errors;
    if (errs) {
        const first = Object.values(errs).flat()[0];
        if (first) return first;
    }
    return error.response?.data?.message || error.message || fallback;
}

function AdminManagement() {
    const [superAdmin, setSuperAdmin] = useState(null);
    const [superAdminMissing, setSuperAdminMissing] = useState(false);
    const [admins, setAdmins] = useState([]);
    const [auditLogs, setAuditLogs] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    // Add Admin Modal state
    const [showAddModal, setShowAddModal] = useState(false);
    const [userSearch, setUserSearch] = useState("");
    const [eligibleUsers, setEligibleUsers] = useState([]);
    const [searchingUsers, setSearchingUsers] = useState(false);
    const [selectedCandidate, setSelectedCandidate] = useState(null);
    const [promoting, setPromoting] = useState(false);
    const [modalError, setModalError] = useState("");

    // Remove Admin Confirmation Modal state
    const [adminToRemove, setAdminToRemove] = useState(null);
    const [removing, setRemoving] = useState(false);

    const fetchAdministrators = useCallback(async () => {
        setLoading(true);
        try {
            const response = await api.get("/api/admin/administrators");
            setSuperAdmin(response.data?.super_admin || null);
            setSuperAdminMissing(Boolean(response.data?.super_admin_missing));
            setAdmins(Array.isArray(response.data?.admins) ? response.data.admins : []);
            setAuditLogs(
                Array.isArray(response.data?.audit_logs) ? response.data.audit_logs : []
            );
            setError("");
        } catch (err) {
            setError(getApiError(err, "Unable to load administrator records."));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchAdministrators();
    }, [fetchAdministrators]);

    const fetchEligibleUsers = useCallback(async (queryText) => {
        setSearchingUsers(true);
        setModalError("");
        try {
            const response = await api.get("/api/admin/administrators/eligible-users", {
                params: queryText.trim() ? { search: queryText.trim() } : {},
            });
            setEligibleUsers(
                Array.isArray(response.data?.users) ? response.data.users : []
            );
        } catch (err) {
            setModalError(getApiError(err, "Unable to search registered users."));
        } finally {
            setSearchingUsers(false);
        }
    }, []);

    useEffect(() => {
        if (!showAddModal) return () => {};
        const timer = window.setTimeout(() => {
            fetchEligibleUsers(userSearch);
        }, 200);
        return () => window.clearTimeout(timer);
    }, [showAddModal, userSearch, fetchEligibleUsers]);

    useEffect(() => {
        if (!showAddModal && !adminToRemove) return () => {};
        const handleKeyDown = (event) => {
            if (event.key === "Escape") {
                if (!promoting) setShowAddModal(false);
                if (!removing) setAdminToRemove(null);
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [showAddModal, adminToRemove, promoting, removing]);

    const openAddModal = () => {
        setUserSearch("");
        setSelectedCandidate(null);
        setModalError("");
        setShowAddModal(true);
    };

    const handleConfirmPromote = async () => {
        if (!selectedCandidate || promoting) return;
        setPromoting(true);
        setModalError("");
        setNotice("");

        try {
            const response = await api.post("/api/admin/administrators", {
                user_id: selectedCandidate.id,
            });
            setShowAddModal(false);
            setSelectedCandidate(null);
            setNotice(response.data?.message || "Admin access granted.");
            await fetchAdministrators();
        } catch (err) {
            setModalError(getApiError(err, "Unable to assign Admin access."));
        } finally {
            setPromoting(false);
        }
    };

    const handleConfirmRemove = async () => {
        if (!adminToRemove || removing) return;
        setRemoving(true);
        setError("");
        setNotice("");

        try {
            const response = await api.delete(
                `/api/admin/administrators/${adminToRemove.id}`
            );
            setAdminToRemove(null);
            setNotice(
                response.data?.message ||
                    "Admin privileges removed. Account remains active as a normal user."
            );
            await fetchAdministrators();
        } catch (err) {
            setError(getApiError(err, "Unable to revoke Admin privileges."));
            setAdminToRemove(null);
        } finally {
            setRemoving(false);
        }
    };

    return (
        <main className="page-container admin-mgmt-page">
            <div className="admin-header-row">
                <div>
                    <p className="tf-eyebrow">SUPER ADMIN ONLY</p>
                    <h2>Admin Management</h2>
                    <p className="admin-subtitle">
                        Promote registered users to Admin or revoke Admin privileges without deleting their TaskFlow data.
                    </p>
                </div>

                <button
                    type="button"
                    className="primary-button admin-add-btn"
                    onClick={openAddModal}
                >
                    + Add Admin
                </button>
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

            {superAdminMissing && (
                <div className="notification error-message" role="alert">
                    Warning: No Super Admin row was found in PostgreSQL. Provision or restore the permanent Super Admin account via Artisan before assigning roles.
                </div>
            )}

            {/* Super Admin (Protected) Section */}
            <section className="tf-surface-panel admin-super-card" aria-label="Super Admin account">
                <div className="admin-section-top">
                    <div>
                        <p className="tf-eyebrow">PERMANENT OWNER</p>
                        <h3>Super Admin</h3>
                    </div>
                    <span className="admin-protected-badge">Protected</span>
                </div>

                {loading && !superAdmin ? (
                    <p className="admin-muted-copy">Loading Super Admin details...</p>
                ) : superAdmin ? (
                    <div className="admin-super-grid">
                        <div>
                            <span>Name</span>
                            <strong>{superAdmin.name}</strong>
                        </div>
                        <div>
                            <span>Account Email</span>
                            <strong>{superAdmin.email}</strong>
                        </div>
                        <div>
                            <span>Assigned Role</span>
                            <strong>Super Admin</strong>
                        </div>
                        <div>
                            <span>Account Created</span>
                            <strong>{formatDate(superAdmin.created_at)}</strong>
                        </div>
                        <div>
                            <span>Role Assigned</span>
                            <strong>
                                {formatDate(superAdmin.role_assigned_at || superAdmin.created_at)}
                            </strong>
                        </div>
                    </div>
                ) : (
                    <p className="admin-muted-copy">No Super Admin record available.</p>
                )}
            </section>

            {/* Regular Admins Table */}
            <section className="tf-surface-panel admin-table-panel" aria-label="Regular administrators">
                <div className="admin-list-header">
                    <div>
                        <h3>Admins ({admins.length})</h3>
                        <p>
                            Regular administrators can access Feedback Inbox, but cannot view or edit Admin Management.
                        </p>
                    </div>
                </div>

                {loading ? (
                    <div className="admin-empty-state">Loading administrators...</div>
                ) : admins.length === 0 ? (
                    <div className="admin-empty-state">
                        <h3>No additional Admins assigned yet.</h3>
                        <p className="admin-muted-copy">
                            Click &ldquo;+ Add Admin&rdquo; to promote an existing TaskFlow user.
                        </p>
                    </div>
                ) : (
                    <div className="admin-table-scroll">
                        <table className="admin-table">
                            <thead>
                                <tr>
                                    <th>Administrator</th>
                                    <th>Account Email</th>
                                    <th>Role</th>
                                    <th>Account Created</th>
                                    <th>Role Assigned</th>
                                    <th>Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                {admins.map((admin) => (
                                    <tr key={admin.id}>
                                        <td>
                                            <strong>{admin.name}</strong>
                                        </td>
                                        <td className="admin-cell-muted">{admin.email}</td>
                                        <td>
                                            <span className="admin-role-badge">Admin</span>
                                        </td>
                                        <td className="admin-cell-muted">
                                            {formatDate(admin.created_at)}
                                        </td>
                                        <td className="admin-cell-muted">
                                            {formatDate(admin.role_assigned_at)}
                                        </td>
                                        <td>
                                            <button
                                                type="button"
                                                className="admin-remove-btn"
                                                onClick={() => setAdminToRemove(admin)}
                                            >
                                                Remove Admin
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>

            {/* Administrator Audit Trail */}
            {auditLogs.length > 0 && (
                <section className="tf-surface-panel admin-audit-panel" aria-label="Administrator audit history">
                    <div className="admin-list-header">
                        <div>
                            <h3>Administrator Audit History</h3>
                            <p>Traceable record of granted and revoked Admin privileges.</p>
                        </div>
                    </div>

                    <ul className="admin-audit-list">
                        {auditLogs.map((log) => (
                            <li key={log.id} className="admin-audit-item">
                                <span
                                    className={`admin-audit-action ${
                                        log.action === "admin_granted"
                                            ? "is-granted"
                                            : "is-revoked"
                                    }`}
                                >
                                    {log.action === "admin_granted"
                                        ? "Admin Granted"
                                        : "Admin Revoked"}
                                </span>
                                <span className="admin-audit-copy">
                                    <strong>
                                        {log.target?.name || log.metadata?.target_name || "User"}
                                    </strong>{" "}
                                    ({log.target?.email || log.metadata?.target_email || "—"})
                                    {" · "}by {log.actor?.name || "Super Admin"}
                                </span>
                                <span className="admin-audit-date">
                                    {formatDate(log.created_at)}
                                </span>
                            </li>
                        ))}
                    </ul>
                </section>
            )}

            {/* Add Admin Modal */}
            {showAddModal && (
                <div
                    className="admin-modal-backdrop"
                    onClick={() => !promoting && setShowAddModal(false)}
                >
                    <div
                        className="admin-modal"
                        role="dialog"
                        aria-modal="true"
                        aria-label="Add Administrator"
                        onClick={(event) => event.stopPropagation()}
                    >
                        <div className="admin-modal-header">
                            <div>
                                <p className="tf-eyebrow">PROMOTE REGISTERED USER</p>
                                <h3>Add Admin</h3>
                            </div>
                            <button
                                type="button"
                                className="admin-modal-close"
                                aria-label="Close Add Admin modal"
                                disabled={promoting}
                                onClick={() => setShowAddModal(false)}
                            >
                                ×
                            </button>
                        </div>

                        <div className="admin-modal-body">
                            {modalError && (
                                <div className="notification error-message" role="alert">
                                    {modalError}
                                </div>
                            )}

                            <div className="admin-search-box">
                                <label htmlFor="eligible-user-search">
                                    Search existing normal TaskFlow users
                                </label>
                                <input
                                    id="eligible-user-search"
                                    type="search"
                                    placeholder="Type name or email..."
                                    value={userSearch}
                                    onChange={(e) => {
                                        setUserSearch(e.target.value);
                                        setSelectedCandidate(null);
                                    }}
                                />
                            </div>

                            {searchingUsers ? (
                                <p className="admin-muted-copy">Searching users...</p>
                            ) : eligibleUsers.length === 0 ? (
                                <p className="admin-muted-copy">
                                    No eligible normal users found matching your search.
                                </p>
                            ) : (
                                <ul className="admin-candidate-list">
                                    {eligibleUsers.map((candidate) => {
                                        const isSelected =
                                            selectedCandidate?.id === candidate.id;
                                        return (
                                            <li key={candidate.id}>
                                                <button
                                                    type="button"
                                                    className={`admin-candidate-row ${
                                                        isSelected ? "is-selected" : ""
                                                    }`}
                                                    onClick={() => setSelectedCandidate(candidate)}
                                                >
                                                    <div>
                                                        <strong>{candidate.name}</strong>
                                                        <span>{candidate.email}</span>
                                                    </div>
                                                    <small>
                                                        Joined {formatDate(candidate.created_at)}
                                                    </small>
                                                </button>
                                            </li>
                                        );
                                    })}
                                </ul>
                            )}

                            {selectedCandidate && (
                                <div className="admin-confirm-review">
                                    <p className="tf-eyebrow">REVIEW &amp; CONFIRM</p>
                                    <p>
                                        Grant <strong>Admin</strong> access to{" "}
                                        <strong>{selectedCandidate.name}</strong> (
                                        {selectedCandidate.email})? They will gain access to the Feedback Inbox, without Admin Management permissions.
                                    </p>
                                    <div className="admin-confirm-actions">
                                        <button
                                            type="button"
                                            className="primary-button"
                                            disabled={promoting}
                                            onClick={handleConfirmPromote}
                                        >
                                            {promoting ? "Granting..." : "Confirm Grant Admin Access"}
                                        </button>
                                        <button
                                            type="button"
                                            className="admin-secondary-btn"
                                            disabled={promoting}
                                            onClick={() => setSelectedCandidate(null)}
                                        >
                                            Clear Selection
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Remove Admin Confirmation Modal */}
            {adminToRemove && (
                <div
                    className="admin-modal-backdrop"
                    onClick={() => !removing && setAdminToRemove(null)}
                >
                    <div
                        className="admin-modal admin-confirm-modal"
                        role="dialog"
                        aria-modal="true"
                        aria-label={`Remove Admin access for ${adminToRemove.name}`}
                        onClick={(event) => event.stopPropagation()}
                    >
                        <div className="admin-modal-header">
                            <div>
                                <p className="tf-eyebrow">REVOKE PRIVILEGES</p>
                                <h3>Remove Admin Access</h3>
                            </div>
                            <button
                                type="button"
                                className="admin-modal-close"
                                aria-label="Close Remove Admin modal"
                                disabled={removing}
                                onClick={() => setAdminToRemove(null)}
                            >
                                ×
                            </button>
                        </div>

                        <div className="admin-modal-body">
                            <p className="admin-confirm-copy">
                                Remove Admin privileges from{" "}
                                <strong>{adminToRemove.name}</strong> ({adminToRemove.email})?
                            </p>
                            <p className="admin-muted-copy">
                                This account will return to a regular TaskFlow user account. All of their tasks, attachments, focus history, contact messages, and profile data will remain intact.
                            </p>

                            <div className="admin-confirm-actions">
                                <button
                                    type="button"
                                    className="admin-remove-btn is-solid"
                                    disabled={removing}
                                    onClick={handleConfirmRemove}
                                >
                                    {removing ? "Removing..." : "Confirm Remove Admin"}
                                </button>
                                <button
                                    type="button"
                                    className="admin-secondary-btn"
                                    disabled={removing}
                                    onClick={() => setAdminToRemove(null)}
                                >
                                    Cancel
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </main>
    );
}

export default AdminManagement;
