import { useCallback, useEffect, useState } from "react";
import api from "../lib/api";
import "../styles/admin-shared.css";
import "./AdminUsers.css";

const ROLE_LABELS = {
    user: "User",
    admin: "Admin",
    super_admin: "Super Admin",
};

const STATUS_LABELS = {
    active: "Active",
    suspended: "Suspended",
};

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

function AdminUsers({ onNavigate }) {
    const [stats, setStats] = useState(null);
    const [users, setUsers] = useState([]);
    const [meta, setMeta] = useState({
        current_page: 1,
        last_page: 1,
        per_page: 20,
        total: 0,
    });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState(() => {
        try {
            const flash = window.sessionStorage.getItem("tf_admin_users_notice");
            if (flash) {
                window.sessionStorage.removeItem("tf_admin_users_notice");
                return flash;
            }
        } catch {
            // Ignore storage errors
        }
        return "";
    });

    const [search, setSearch] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [roleFilter, setRoleFilter] = useState("all");
    const [statusFilter, setStatusFilter] = useState("all");
    const [page, setPage] = useState(1);

    useEffect(() => {
        const timer = window.setTimeout(() => {
            setDebouncedSearch(search.trim());
            setPage(1);
        }, 220);
        return () => window.clearTimeout(timer);
    }, [search]);

    const fetchStatistics = useCallback(async () => {
        try {
            const response = await api.get("/api/admin/users/statistics");
            setStats({
                total: Number(response.data?.total) || 0,
                active: Number(response.data?.active) || 0,
                suspended: Number(response.data?.suspended) || 0,
                admins: Number(response.data?.admins) || 0,
            });
        } catch {
            // Role / error state handled cleanly by main directory fetch
        }
    }, []);

    const fetchUsers = useCallback(async () => {
        setLoading(true);
        try {
            const params = {
                per_page: 20,
                page,
                role: roleFilter,
                status: statusFilter,
            };
            if (debouncedSearch) {
                params.search = debouncedSearch;
            }

            const response = await api.get("/api/admin/users", { params });
            setUsers(Array.isArray(response.data?.data) ? response.data.data : []);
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
            setError(getApiError(err, "Unable to load registered users."));
        } finally {
            setLoading(false);
        }
    }, [debouncedSearch, page, roleFilter, statusFilter]);

    useEffect(() => {
        fetchStatistics();
    }, [fetchStatistics]);

    useEffect(() => {
        fetchUsers();
    }, [fetchUsers]);

    const handleResetFilters = () => {
        setSearch("");
        setDebouncedSearch("");
        setRoleFilter("all");
        setStatusFilter("all");
        setPage(1);
    };

    const hasActiveFilters =
        Boolean(search.trim()) || roleFilter !== "all" || statusFilter !== "all";

    return (
        <main className="page-container admin-users-page">
            <div className="admin-header-row">
                <div>
                    <p className="tf-eyebrow">ADMINISTRATION</p>
                    <h2>User Management</h2>
                    <p className="admin-subtitle">
                        View registered TaskFlow accounts, inspect user activity summaries, and manage account access.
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

            {/* User Statistics */}
            <section className="admin-stats-grid" aria-label="Registered user statistics">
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
                        <strong className="tf-metric-value">{stats ? stats.total : "—"}</strong>
                    </div>
                </article>

                <article className="tf-metric-card">
                    <div className="tf-metric-icon is-success" aria-hidden="true">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                            <circle cx="9" cy="7" r="4" />
                            <polyline points="16 11 18 13 22 9" />
                        </svg>
                    </div>
                    <div className="tf-metric-copy">
                        <span className="tf-metric-label">Active Users</span>
                        <strong className="tf-metric-value">{stats ? stats.active : "—"}</strong>
                    </div>
                </article>

                <article className="tf-metric-card">
                    <div className="tf-metric-icon is-warning" aria-hidden="true">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <circle cx="12" cy="12" r="10" />
                            <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
                        </svg>
                    </div>
                    <div className="tf-metric-copy">
                        <span className="tf-metric-label">Suspended Users</span>
                        <strong className="tf-metric-value">{stats ? stats.suspended : "—"}</strong>
                    </div>
                </article>

                <article className="tf-metric-card">
                    <div className="tf-metric-icon is-info" aria-hidden="true">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                        </svg>
                    </div>
                    <div className="tf-metric-copy">
                        <span className="tf-metric-label">Administrators</span>
                        <strong className="tf-metric-value">{stats ? stats.admins : "—"}</strong>
                    </div>
                </article>
            </section>

            {/* Filters */}
            <section className="tf-surface-panel admin-filter-panel" aria-label="Filter users">
                <div className="admin-users-filter-grid">
                    <div className="admin-filter-field">
                        <label htmlFor="admin-users-search">Search Users</label>
                        <input
                            id="admin-users-search"
                            type="search"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search by name or email..."
                        />
                    </div>

                    <div className="admin-filter-field">
                        <label htmlFor="admin-users-role">Role</label>
                        <select
                            id="admin-users-role"
                            value={roleFilter}
                            onChange={(e) => {
                                setRoleFilter(e.target.value);
                                setPage(1);
                            }}
                        >
                            <option value="all">All Roles</option>
                            <option value="user">User</option>
                            <option value="admin">Admin</option>
                            <option value="super_admin">Super Admin</option>
                        </select>
                    </div>

                    <div className="admin-filter-field">
                        <label htmlFor="admin-users-status">Account Status</label>
                        <select
                            id="admin-users-status"
                            value={statusFilter}
                            onChange={(e) => {
                                setStatusFilter(e.target.value);
                                setPage(1);
                            }}
                        >
                            <option value="all">All</option>
                            <option value="active">Active</option>
                            <option value="suspended">Suspended</option>
                        </select>
                    </div>
                </div>

                {hasActiveFilters && (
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

            {/* Registered Users Directory */}
            <section className="tf-surface-panel admin-table-panel" aria-label="Registered users directory">
                {loading ? (
                    <div className="admin-empty-state">Loading registered users...</div>
                ) : users.length === 0 ? (
                    <div className="admin-empty-state">
                        <h3>No matching users found.</h3>
                        <p className="admin-muted-copy">
                            {hasActiveFilters
                                ? "Try clearing or adjusting your search and filter criteria."
                                : "No user accounts are registered yet."}
                        </p>
                    </div>
                ) : (
                    <>
                        <div className="admin-table-scroll">
                            <table className="admin-table">
                                <thead>
                                    <tr>
                                        <th>User</th>
                                        <th>Email</th>
                                        <th>Role</th>
                                        <th>Account Status</th>
                                        <th>Registered</th>
                                        <th>Action</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {users.map((entry) => (
                                        <tr key={entry.id}>
                                            <td>
                                                <div className="admin-user-cell">
                                                    <div className="admin-user-avatar" aria-hidden="true">
                                                        {entry.profile_image_url ? (
                                                            <img src={entry.profile_image_url} alt="" />
                                                        ) : (
                                                            <span>{getInitials(entry.name)}</span>
                                                        )}
                                                    </div>
                                                    <div className="admin-user-cell-copy">
                                                        <strong>{entry.name}</strong>
                                                        {entry.is_protected && (
                                                            <span className="admin-protected-inline">
                                                                Protected
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="admin-cell-muted">{entry.email}</td>
                                            <td>
                                                <span
                                                    className={`admin-user-role-badge role-${entry.role}`}
                                                >
                                                    {ROLE_LABELS[entry.role] || entry.role}
                                                </span>
                                            </td>
                                            <td>
                                                <span
                                                    className={`admin-account-status-badge status-${entry.status}`}
                                                >
                                                    {STATUS_LABELS[entry.status] || entry.status}
                                                </span>
                                            </td>
                                            <td className="admin-cell-muted">
                                                {formatDate(entry.created_at)}
                                            </td>
                                            <td>
                                                <button
                                                    type="button"
                                                    className="admin-row-btn"
                                                    onClick={() =>
                                                        onNavigate(`/admin/users/${entry.id}`)
                                                    }
                                                >
                                                    View Details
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
                                    Page {meta.current_page} of {meta.last_page} ({meta.total} users)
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

export default AdminUsers;
