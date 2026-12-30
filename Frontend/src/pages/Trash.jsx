import { useCallback, useEffect, useState } from "react";
import api from "../lib/api";
import { useTodos } from "../context/TodosContext";
import "./Trash.css";

function getErrorMessage(error, fallback) {
    const validationErrors = error.response?.data?.errors;
    if (validationErrors) {
        const firstError = Object.values(validationErrors).flat()[0];
        if (firstError) return firstError;
    }
    return error.response?.data?.message || error.message || fallback;
}

function formatDeletedAt(isoString) {
    if (!isoString) return "Unknown";
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return "Unknown";
    return new Intl.DateTimeFormat(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    }).format(date);
}

function Trash({
    TODO_CATEGORIES,
    formatDueDate,
    formatCategory,
}) {
    const {
        trashCount,
        setTrashCount,
        prependRestoredTodo,
        refreshTodos,
    } = useTodos();

    const [items, setItems] = useState([]);
    const [meta, setMeta] = useState({
        current_page: 1,
        last_page: 1,
        per_page: 20,
        total: 0,
    });

    const [search, setSearch] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [categoryFilter, setCategoryFilter] = useState("all");
    const [sortBy, setSortBy] = useState("deleted_desc");
    const [page, setPage] = useState(1);

    const [selectedIds, setSelectedIds] = useState([]);
    const [loading, setLoading] = useState(true);
    const [actingId, setActingId] = useState(null);
    const [bulkBusy, setBulkBusy] = useState(false);
    const [emptying, setEmptying] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    useEffect(() => {
        const timer = window.setTimeout(() => {
            setDebouncedSearch(search.trim());
        }, 220);
        return () => window.clearTimeout(timer);
    }, [search]);

    const fetchTrash = useCallback(async () => {
        setLoading(true);
        try {
            const response = await api.get("/api/trash", {
                params: {
                    search: debouncedSearch || undefined,
                    category: categoryFilter,
                    sort: sortBy,
                    page,
                    per_page: 20,
                },
            });

            const data = response.data;
            setItems(Array.isArray(data.data) ? data.data : []);
            setMeta(
                data.meta || {
                    current_page: 1,
                    last_page: 1,
                    per_page: 20,
                    total: 0,
                }
            );
            if (data.trash_count !== undefined) {
                setTrashCount(Number(data.trash_count) || 0);
            }
            setError("");
        } catch (err) {
            setError(getErrorMessage(err, "Unable to load Trash."));
        } finally {
            setLoading(false);
        }
    }, [categoryFilter, debouncedSearch, page, setTrashCount, sortBy]);

    useEffect(() => {
        fetchTrash();
    }, [fetchTrash]);

    // Prune selections no longer on current page after reloads
    const visibleIds = items.map((item) => item.id);
    const activeSelectedIds = selectedIds.filter((id) => visibleIds.includes(id));
    const allVisibleSelected =
        visibleIds.length > 0 &&
        visibleIds.every((id) => activeSelectedIds.includes(id));

    const toggleSelect = (id) => {
        setSelectedIds((prev) =>
            prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
        );
    };

    const toggleSelectAll = () => {
        if (allVisibleSelected) {
            setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
        } else {
            setSelectedIds((prev) => [...new Set([...prev, ...visibleIds])]);
        }
    };

    const handleRestore = async (todo) => {
        if (actingId || bulkBusy || emptying) return;

        setActingId(todo.id);
        setError("");
        setNotice("");

        try {
            const response = await api.post(`/api/trash/${todo.id}/restore`);
            const data = response.data;

            if (data.todo) {
                prependRestoredTodo(data.todo);
            }
            await refreshTodos();

            if (data.trash_count !== undefined) {
                setTrashCount(Number(data.trash_count) || 0);
            }
            setSelectedIds((prev) => prev.filter((id) => id !== todo.id));
            setNotice(data.message || "Task restored successfully.");

            if (items.length === 1 && page > 1) {
                setPage((prev) => prev - 1);
            } else {
                await fetchTrash();
            }
        } catch (err) {
            setError(getErrorMessage(err, "Unable to restore task."));
        } finally {
            setActingId(null);
        }
    };

    const handleForceDelete = async (todo) => {
        if (actingId || bulkBusy || emptying) return;

        const confirmed = window.confirm(
            "Are you sure you want to permanently delete this task? This action cannot be undone."
        );
        if (!confirmed) return;

        setActingId(todo.id);
        setError("");
        setNotice("");

        try {
            const response = await api.delete(`/api/trash/${todo.id}`);
            const data = response.data;

            if (data.trash_count !== undefined) {
                setTrashCount(Number(data.trash_count) || 0);
            }
            setSelectedIds((prev) => prev.filter((id) => id !== todo.id));
            setNotice(data.message || "Task permanently deleted.");

            if (items.length === 1 && page > 1) {
                setPage((prev) => prev - 1);
            } else {
                await fetchTrash();
            }
        } catch (err) {
            setError(getErrorMessage(err, "Unable to permanently delete task."));
        } finally {
            setActingId(null);
        }
    };

    const handleBulkRestore = async () => {
        if (activeSelectedIds.length === 0 || bulkBusy || actingId || emptying) return;

        setBulkBusy(true);
        setError("");
        setNotice("");

        try {
            const response = await api.post("/api/trash/bulk-restore", {
                ids: activeSelectedIds,
            });
            const data = response.data;

            if (data.trash_count !== undefined) {
                setTrashCount(Number(data.trash_count) || 0);
            }
            await refreshTodos();
            setSelectedIds([]);
            setNotice(data.message || "Selected tasks restored.");

            if (activeSelectedIds.length >= items.length && page > 1) {
                setPage((prev) => prev - 1);
            } else {
                await fetchTrash();
            }
        } catch (err) {
            setError(getErrorMessage(err, "Unable to restore selected tasks."));
            await fetchTrash();
        } finally {
            setBulkBusy(false);
        }
    };

    const handleBulkForceDelete = async () => {
        if (activeSelectedIds.length === 0 || bulkBusy || actingId || emptying) return;

        const confirmed = window.confirm(
            `Are you sure you want to permanently delete ${activeSelectedIds.length} selected task(s)? This action cannot be undone.`
        );
        if (!confirmed) return;

        setBulkBusy(true);
        setError("");
        setNotice("");

        try {
            const response = await api.post("/api/trash/bulk-force-delete", {
                ids: activeSelectedIds,
            });
            const data = response.data;

            if (data.trash_count !== undefined) {
                setTrashCount(Number(data.trash_count) || 0);
            }
            setSelectedIds([]);
            setNotice(data.message || "Selected tasks permanently deleted.");

            if (activeSelectedIds.length >= items.length && page > 1) {
                setPage((prev) => prev - 1);
            } else {
                await fetchTrash();
            }
        } catch (err) {
            setError(getErrorMessage(err, "Unable to permanently delete selected tasks."));
            await fetchTrash();
        } finally {
            setBulkBusy(false);
        }
    };

    const handleEmptyTrash = async () => {
        if (trashCount === 0 || emptying || bulkBusy || actingId) return;

        const confirmed = window.confirm(
            `Empty Trash? All ${trashCount} task(s) currently in Trash (along with their subtasks) will be permanently deleted and cannot be recovered.`
        );
        if (!confirmed) return;

        setEmptying(true);
        setError("");
        setNotice("");

        try {
            const response = await api.delete("/api/trash/empty");
            const data = response.data;

            setTrashCount(0);
            setSelectedIds([]);
            setItems([]);
            setMeta({ current_page: 1, last_page: 1, per_page: 20, total: 0 });
            setPage(1);
            setNotice(data.message || "Trash emptied.");
        } catch (err) {
            setError(getErrorMessage(err, "Unable to empty Trash."));
            await fetchTrash();
        } finally {
            setEmptying(false);
        }
    };

    const hasFilters = Boolean(search.trim() || categoryFilter !== "all");
    const isTrulyEmpty = !loading && trashCount === 0 && !hasFilters;

    return (
        <main className="page-container trash-page">
            <div className="trash-header-row">
                <div>
                    <h2>Trash</h2>
                    <p className="trash-header-subtitle">
                        Recover accidentally deleted tasks or delete them permanently. Items in Trash are removed automatically after 30 days.
                    </p>
                </div>

                <div className="trash-header-actions">
                    <span className="trash-count-pill">
                        {trashCount} {trashCount === 1 ? "item" : "items"} in Trash
                    </span>

                    {trashCount > 0 && (
                        <button
                            type="button"
                            className="trash-danger-btn"
                            disabled={emptying || bulkBusy || Boolean(actingId)}
                            onClick={handleEmptyTrash}
                        >
                            {emptying ? "Emptying..." : "Empty Trash"}
                        </button>
                    )}
                </div>
            </div>

            {error && (
                <div className="notification error-message" role="alert">
                    {error}
                    <button type="button" onClick={() => setError("")} aria-label="Dismiss error">
                        ×
                    </button>
                </div>
            )}

            {notice && (
                <div className="notification success-message" role="status">
                    {notice}
                    <button type="button" onClick={() => setNotice("")} aria-label="Dismiss notice">
                        ×
                    </button>
                </div>
            )}

            {isTrulyEmpty ? (
                <section className="tf-surface-panel trash-empty-panel">
                    <h3>Your Trash is empty.</h3>
                    <p>
                        Deleted tasks will appear here for 30 days so you can restore them anytime.
                    </p>
                </section>
            ) : (
                <section className="tf-surface-panel trash-panel">
                    {/* Search, Filter & Sort Controls */}
                    <div className="trash-toolbar">
                        <input
                            type="search"
                            className="trash-search-input"
                            placeholder="Search deleted tasks by title..."
                            aria-label="Search deleted tasks"
                            value={search}
                            onChange={(e) => {
                                setSearch(e.target.value);
                                setPage(1);
                            }}
                        />

                        <select
                            className="trash-select"
                            aria-label="Filter deleted tasks by category"
                            value={categoryFilter}
                            onChange={(e) => {
                                setCategoryFilter(e.target.value);
                                setPage(1);
                            }}
                        >
                            <option value="all">All Categories</option>
                            <option value="none">No Category</option>
                            {TODO_CATEGORIES.map((item) => (
                                <option key={item.value} value={item.value}>
                                    {item.label}
                                </option>
                            ))}
                        </select>

                        <select
                            className="trash-select"
                            aria-label="Sort deleted tasks"
                            value={sortBy}
                            onChange={(e) => {
                                setSortBy(e.target.value);
                                setPage(1);
                            }}
                        >
                            <option value="deleted_desc">Newest Deleted</option>
                            <option value="deleted_asc">Oldest Deleted</option>
                        </select>
                    </div>

                    {/* Bulk Selection Toolbar */}
                    {items.length > 0 && (
                        <div className="trash-bulk-bar">
                            <div className="trash-bulk-left">
                                <label className="trash-select-all-label">
                                    <input
                                        type="checkbox"
                                        checked={allVisibleSelected}
                                        onChange={toggleSelectAll}
                                    />
                                    <span>Select All ({items.length})</span>
                                </label>

                                {activeSelectedIds.length > 0 && (
                                    <span className="trash-selected-count">
                                        {activeSelectedIds.length} selected
                                    </span>
                                )}
                            </div>

                            <div className="trash-bulk-actions">
                                <button
                                    type="button"
                                    className="primary-button"
                                    disabled={
                                        activeSelectedIds.length === 0 ||
                                        bulkBusy ||
                                        emptying ||
                                        Boolean(actingId)
                                    }
                                    onClick={handleBulkRestore}
                                >
                                    {bulkBusy ? "Working..." : "Restore Selected"}
                                </button>

                                <button
                                    type="button"
                                    className="trash-danger-btn"
                                    disabled={
                                        activeSelectedIds.length === 0 ||
                                        bulkBusy ||
                                        emptying ||
                                        Boolean(actingId)
                                    }
                                    onClick={handleBulkForceDelete}
                                >
                                    Delete Permanently
                                </button>

                                {activeSelectedIds.length > 0 && (
                                    <button
                                        type="button"
                                        className="cancel-button"
                                        disabled={bulkBusy}
                                        onClick={() => setSelectedIds([])}
                                    >
                                        Clear Selection
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    {/* List / Loading / Filtered Empty States */}
                    {loading && items.length === 0 ? (
                        <p className="empty-state">Loading trashed tasks...</p>
                    ) : items.length === 0 ? (
                        <div className="trash-empty-panel">
                            <h3>No matching tasks in Trash</h3>
                            <p>Try adjusting your search query or category filter.</p>
                            {hasFilters && (
                                <button
                                    type="button"
                                    className="cancel-button"
                                    onClick={() => {
                                        setSearch("");
                                        setCategoryFilter("all");
                                        setPage(1);
                                    }}
                                >
                                    Clear Filters
                                </button>
                            )}
                        </div>
                    ) : (
                        <div className="trash-list">
                            {items.map((todo) => {
                                const isSelected = activeSelectedIds.includes(todo.id);
                                const isBusy = actingId === todo.id;
                                const priority = todo.priority || "medium";
                                const subtasksCount = Number(todo.subtasks_count) || 0;

                                return (
                                    <article
                                        key={todo.id}
                                        className={`trash-item-card ${
                                            isSelected ? "is-selected" : ""
                                        }`}
                                    >
                                        <div className="trash-item-left">
                                            <input
                                                type="checkbox"
                                                className="trash-item-checkbox"
                                                checked={isSelected}
                                                onChange={() => toggleSelect(todo.id)}
                                                aria-label={`Select trashed task ${todo.title}`}
                                            />

                                            <div className="trash-item-body">
                                                <div className="trash-item-title-row">
                                                    <h3 className="trash-item-title">
                                                        {todo.title}
                                                    </h3>
                                                </div>

                                                {todo.description && (
                                                    <p className="trash-item-desc">
                                                        {todo.description}
                                                    </p>
                                                )}

                                                <div className="trash-badges-row">
                                                    <span className={`trash-badge priority-${priority}`}>
                                                        {priority.toUpperCase()} Priority
                                                    </span>

                                                    <span className="trash-badge">
                                                        {todo.category
                                                            ? formatCategory(todo.category)
                                                            : "No Category"}
                                                    </span>

                                                    <span
                                                        className={`trash-badge ${
                                                            todo.is_completed
                                                                ? "status-completed"
                                                                : "status-pending"
                                                        }`}
                                                    >
                                                        {todo.is_completed ? "Completed" : "Pending"}
                                                    </span>

                                                    {todo.recurring_task_id && (
                                                        <span className="trash-badge">
                                                            ↻ Recurring Occurrence
                                                        </span>
                                                    )}

                                                    <span className="trash-badge is-retention">
                                                        {todo.days_until_purge > 0
                                                            ? `${todo.days_until_purge} day${
                                                                  todo.days_until_purge === 1
                                                                      ? ""
                                                                      : "s"
                                                              } left`
                                                            : "Eligible for auto-purge"}
                                                    </span>
                                                </div>

                                                <div className="trash-meta-row">
                                                    <span>
                                                        Deleted: <strong>{formatDeletedAt(todo.deleted_at)}</strong>
                                                    </span>
                                                    <span>
                                                        Due Date:{" "}
                                                        <strong>
                                                            {todo.due_date
                                                                ? formatDueDate(todo.due_date)
                                                                : "No due date"}
                                                        </strong>
                                                    </span>
                                                </div>

                                                {subtasksCount > 0 && (
                                                    <div className="trash-subtasks-preview">
                                                        <strong>
                                                            {Number(todo.completed_subtasks_count) || 0}/{subtasksCount} subtasks
                                                        </strong>{" "}
                                                        preserved and will restore with this task.
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        <div className="trash-item-actions">
                                            <button
                                                type="button"
                                                className="primary-button"
                                                disabled={isBusy || bulkBusy || emptying}
                                                onClick={() => handleRestore(todo)}
                                            >
                                                {isBusy ? "Restoring..." : "Restore"}
                                            </button>

                                            <button
                                                type="button"
                                                className="trash-danger-btn"
                                                disabled={isBusy || bulkBusy || emptying}
                                                onClick={() => handleForceDelete(todo)}
                                            >
                                                Delete Permanently
                                            </button>
                                        </div>
                                    </article>
                                );
                            })}
                        </div>
                    )}

                    {/* Pagination */}
                    {meta.last_page > 1 && (
                        <div className="trash-pagination">
                            <span>
                                Page {meta.current_page} of {meta.last_page} ({meta.total} total)
                            </span>
                            <div className="trash-pagination-buttons">
                                <button
                                    type="button"
                                    className="cancel-button"
                                    disabled={meta.current_page <= 1 || loading}
                                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                                >
                                    Previous
                                </button>
                                <button
                                    type="button"
                                    className="cancel-button"
                                    disabled={meta.current_page >= meta.last_page || loading}
                                    onClick={() =>
                                        setPage((p) => Math.min(meta.last_page, p + 1))
                                    }
                                >
                                    Next
                                </button>
                            </div>
                        </div>
                    )}
                </section>
            )}
        </main>
    );
}

export default Trash;
