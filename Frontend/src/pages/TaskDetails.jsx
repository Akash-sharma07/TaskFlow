import { useEffect, useMemo, useRef, useState } from "react";
import api from "../lib/api";
import {
    formatDurationFromMinutes,
    formatDurationFromSeconds,
} from "../utils/formatDuration";
import TaskAttachments from "../components/TaskAttachments";
import "./TaskDetails.css";

function getErrorMessage(error, fallback) {
    const validationErrors = error.response?.data?.errors;
    const firstError = validationErrors
        ? Object.values(validationErrors).flat()[0]
        : null;

    return firstError || error.response?.data?.message || error.message || fallback;
}

function formatDate(dateString) {
    if (!dateString) return "No due date";

    const [year, month, day] = dateString.slice(0, 10).split("-").map(Number);
    const date = new Date(year, month - 1, day);

    return new Intl.DateTimeFormat(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
    }).format(date);
}

function TaskDetails({
    todo,
    onBack,
    backLabel = "Back to Dashboard",
    onStartFocus,
    onAttachmentsChanged,
}) {
    const [subtasks, setSubtasks] = useState([]);
    const [newTitle, setNewTitle] = useState("");
    const [editingId, setEditingId] = useState(null);
    const [editingTitle, setEditingTitle] = useState("");
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [updatingId, setUpdatingId] = useState(null);
    const [deletingId, setDeletingId] = useState(null);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const inFlightAddRef = useRef(false);
    const inFlightUpdateRef = useRef(new Set());
    const inFlightDeleteRef = useRef(new Set());

    useEffect(() => {
        let isActive = true;

        async function fetchSubtasks() {
            setLoading(true);
            setError("");

            try {
                const response = await api.get(`/api/todos/${todo.id}/subtasks`);
                if (isActive) {
                    setSubtasks(Array.isArray(response.data) ? response.data : []);
                }
            } catch (err) {
                if (isActive) {
                    setError(getErrorMessage(err, "Unable to load subtasks."));
                }
            } finally {
                if (isActive) setLoading(false);
            }
        }

        fetchSubtasks();

        return () => {
            isActive = false;
        };
    }, [todo.id]);

    const completedCount = useMemo(
        () => subtasks.filter((subtask) => subtask.is_completed).length,
        [subtasks]
    );

    const progress = subtasks.length
        ? Math.round((completedCount / subtasks.length) * 100)
        : 0;

    const handleAddSubtask = async (event) => {
        event.preventDefault();
        if (inFlightAddRef.current) return;
        const trimmedTitle = newTitle.trim();
        if (!trimmedTitle) return;

        inFlightAddRef.current = true;
        setSaving(true);
        setError("");
        setNotice("");

        try {
            const nextSortOrder = subtasks.length
                ? Math.max(...subtasks.map((item) => Number(item.sort_order) || 0)) + 1
                : 0;

            const response = await api.post(`/api/todos/${todo.id}/subtasks`, {
                title: trimmedTitle,
                sort_order: nextSortOrder,
            });

            setSubtasks((previous) => [...previous, response.data.subtask]);
            setNewTitle("");
            setNotice("Subtask added successfully.");
        } catch (err) {
            setError(getErrorMessage(err, "Unable to add subtask."));
        } finally {
            inFlightAddRef.current = false;
            setSaving(false);
        }
    };

    const handleToggleSubtask = async (subtask) => {
        if (inFlightUpdateRef.current.has(subtask.id)) return;
        inFlightUpdateRef.current.add(subtask.id);
        setUpdatingId(subtask.id);
        setError("");
        setNotice("");

        try {
            const response = await api.put(
                `/api/todos/${todo.id}/subtasks/${subtask.id}`,
                { is_completed: !subtask.is_completed }
            );

            setSubtasks((previous) => previous.map((item) =>
                item.id === subtask.id ? response.data.subtask : item
            ));
        } catch (err) {
            setError(getErrorMessage(err, "Unable to update subtask."));
        } finally {
            inFlightUpdateRef.current.delete(subtask.id);
            setUpdatingId((prev) => (prev === subtask.id ? null : prev));
        }
    };

    const startEditing = (subtask) => {
        setEditingId(subtask.id);
        setEditingTitle(subtask.title);
        setError("");
        setNotice("");
    };

    const handleSaveEdit = async (event, subtask) => {
        event.preventDefault();
        if (inFlightUpdateRef.current.has(subtask.id)) return;
        const trimmedTitle = editingTitle.trim();
        if (!trimmedTitle) {
            setError("Subtask title cannot be empty.");
            return;
        }

        inFlightUpdateRef.current.add(subtask.id);
        setUpdatingId(subtask.id);
        setError("");
        setNotice("");

        try {
            const response = await api.put(
                `/api/todos/${todo.id}/subtasks/${subtask.id}`,
                { title: trimmedTitle }
            );

            setSubtasks((previous) => previous.map((item) =>
                item.id === subtask.id ? response.data.subtask : item
            ));
            setEditingId(null);
            setEditingTitle("");
            setNotice("Subtask updated successfully.");
        } catch (err) {
            setError(getErrorMessage(err, "Unable to update subtask."));
        } finally {
            inFlightUpdateRef.current.delete(subtask.id);
            setUpdatingId((prev) => (prev === subtask.id ? null : prev));
        }
    };

    const handleDeleteSubtask = async (subtask) => {
        if (inFlightDeleteRef.current.has(subtask.id)) return;
        const confirmed = window.confirm(
            `Delete the subtask "${subtask.title}"?`
        );
        if (!confirmed) return;

        inFlightDeleteRef.current.add(subtask.id);
        setDeletingId(subtask.id);
        setError("");
        setNotice("");

        try {
            await api.delete(`/api/todos/${todo.id}/subtasks/${subtask.id}`);
            setSubtasks((previous) => previous.filter((item) => item.id !== subtask.id));
            if (editingId === subtask.id) {
                setEditingId(null);
                setEditingTitle("");
            }
            setNotice("Subtask deleted successfully.");
        } catch (err) {
            setError(getErrorMessage(err, "Unable to delete subtask."));
        } finally {
            inFlightDeleteRef.current.delete(subtask.id);
            setDeletingId((prev) => (prev === subtask.id ? null : prev));
        }
    };

    return (
        <main className="task-details-page">
            <div className="task-details-container">
                <button type="button" className="task-details-back" onClick={onBack}>
                    <span aria-hidden="true">←</span> {backLabel}
                </button>

                <section className="task-details-card">
                    <div className="task-details-heading">
                        <div>
                            <p className="task-details-eyebrow">TASK DETAILS</p>
                            <h1>{todo.title}</h1>
                            <p className="task-details-description">
                                {todo.description || "No description added."}
                            </p>
                        </div>
                        <span className={`task-details-status ${todo.is_completed ? "is-completed" : "is-pending"}`}>
                            {todo.is_completed ? "Completed" : "Pending"}
                        </span>
                    </div>

                    <div className="task-details-meta">
                        <span>Priority: <strong>{(todo.priority || "medium").toUpperCase()}</strong></span>
                        {todo.category && <span>Category: <strong>{todo.category}</strong></span>}
                        <span>Due: <strong>{formatDate(todo.due_date)}</strong></span>
                        {todo.recurring_task_id && (
                            <span className="recurring-badge">↻ Recurring</span>
                        )}
                    </div>

                    {(() => {
                        const focusedSeconds = Number(todo.focused_seconds) || 0;
                        const estimatedMinutes =
                            todo.estimated_minutes !== null && todo.estimated_minutes !== undefined
                                ? Number(todo.estimated_minutes)
                                : null;
                        const estimatedSeconds =
                            estimatedMinutes !== null ? estimatedMinutes * 60 : null;
                        const diffSeconds =
                            estimatedSeconds !== null ? estimatedSeconds - focusedSeconds : null;

                        return (
                            <div className="task-time-tracking">
                                <div className="task-time-tracking-header">
                                    <div>
                                        <p className="task-details-eyebrow">TIME TRACKING</p>
                                        <h3>Focus Time Summary</h3>
                                    </div>
                                    {!todo.is_completed && onStartFocus && (
                                        <button
                                            type="button"
                                            className="task-focus-start-btn"
                                            onClick={() => onStartFocus(todo)}
                                        >
                                            Start Focus on Task
                                        </button>
                                    )}
                                </div>

                                <div className="task-time-stats-row">
                                    <div className="task-time-stat">
                                        <span>Estimated</span>
                                        <strong>
                                            {estimatedMinutes !== null
                                                ? formatDurationFromMinutes(estimatedMinutes)
                                                : "Not set"}
                                        </strong>
                                    </div>
                                    <div className="task-time-stat">
                                        <span>Focused</span>
                                        <strong>{formatDurationFromSeconds(focusedSeconds)}</strong>
                                    </div>
                                    <div className="task-time-stat">
                                        <span>
                                            {diffSeconds !== null && diffSeconds < 0
                                                ? "Over Estimate"
                                                : "Remaining"}
                                        </span>
                                        <strong>
                                            {diffSeconds === null
                                                ? "—"
                                                : diffSeconds >= 0
                                                ? formatDurationFromSeconds(diffSeconds)
                                                : `+${formatDurationFromSeconds(Math.abs(diffSeconds))}`}
                                        </strong>
                                    </div>
                                </div>
                            </div>
                        );
                    })()}

                    <div className="subtasks-section">
                        <div className="subtasks-heading">
                            <div>
                                <p className="task-details-eyebrow">BREAK IT DOWN</p>
                                <h2>Subtasks</h2>
                            </div>
                            <span className="subtasks-count">
                                {completedCount}/{subtasks.length} completed
                            </span>
                        </div>

                        <div className="subtasks-progress-track" aria-label={`${progress}% of subtasks completed`}>
                            <div className="subtasks-progress-fill" style={{ width: `${progress}%` }} />
                        </div>
                        <p className="subtasks-progress-label">{progress}% complete</p>

                        {error && <div className="task-details-alert task-details-error" role="alert">{error}</div>}
                        {notice && <div className="task-details-alert task-details-success" role="status">{notice}</div>}

                        <form className="subtask-add-form" onSubmit={handleAddSubtask}>
                            <input
                                type="text"
                                value={newTitle}
                                onChange={(event) => setNewTitle(event.target.value)}
                                placeholder="Add a subtask..."
                                maxLength={255}
                                aria-label="New subtask title"
                                required
                            />
                            <button type="submit" disabled={saving || !newTitle.trim()}>
                                {saving ? "Adding..." : "+ Add Subtask"}
                            </button>
                        </form>

                        {loading ? (
                            <div className="subtasks-empty-state">Loading subtasks...</div>
                        ) : subtasks.length === 0 ? (
                            <div className="subtasks-empty-state">
                                <h3>No subtasks yet</h3>
                                <p>Break this task into smaller steps to track your progress.</p>
                            </div>
                        ) : (
                            <ul className="subtask-list">
                                {subtasks.map((subtask) => (
                                    <li className={`subtask-item ${subtask.is_completed ? "subtask-is-completed" : ""}`} key={subtask.id}>
                                        {editingId === subtask.id ? (
                                            <form className="subtask-edit-form" onSubmit={(event) => handleSaveEdit(event, subtask)}>
                                                <input
                                                    type="text"
                                                    value={editingTitle}
                                                    onChange={(event) => setEditingTitle(event.target.value)}
                                                    maxLength={255}
                                                    autoFocus
                                                    aria-label="Edit subtask title"
                                                />
                                                <button type="submit" disabled={updatingId === subtask.id}>Save</button>
                                                <button type="button" className="subtask-secondary-button" onClick={() => setEditingId(null)}>Cancel</button>
                                            </form>
                                        ) : (
                                            <>
                                                <label className="subtask-checkbox-label">
                                                    <input
                                                        type="checkbox"
                                                        checked={Boolean(subtask.is_completed)}
                                                        onChange={() => handleToggleSubtask(subtask)}
                                                        disabled={updatingId === subtask.id}
                                                    />
                                                    <span>{subtask.title}</span>
                                                </label>
                                                <div className="subtask-actions">
                                                    <button type="button" onClick={() => startEditing(subtask)} disabled={updatingId === subtask.id || deletingId === subtask.id}>Edit</button>
                                                    <button type="button" className="subtask-delete-button" onClick={() => handleDeleteSubtask(subtask)} disabled={deletingId === subtask.id || updatingId === subtask.id}>
                                                        {deletingId === subtask.id ? "Deleting..." : "Delete"}
                                                    </button>
                                                </div>
                                            </>
                                        )}
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>

                    <TaskAttachments
                        todoId={todo.id}
                        mode="persisted"
                        onAttachmentsChanged={onAttachmentsChanged}
                    />
                </section>
            </div>
        </main>
    );
}

export default TaskDetails;
