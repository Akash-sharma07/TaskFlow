import TodoCard from "../components/TodoCard";
import TaskForm from "../components/TaskForm";
import { useTodos } from "../context/TodosContext";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
function AllTasks({
    todos,
    filteredTodos,
    loading,
    today,
    search,
    setSearch,
    activeFilter,
    setActiveFilter,
    priorityFilter,
    setPriorityFilter,
    categoryFilter,
    setCategoryFilter,
    activeFilterCount,
    pendingCount,
    completedCount,
    overdueCount,
    taskNumbers,
    notificationPermission,
    handleEnableNotifications,
    handleToggleComplete,
    handleEdit,
    handleDelete,
    navigateTo,
    updatingId,
    deletingId,
    error,
    notice,
    setError,
    setNotice,
    formatDueDate,
    formatReminderTime,
    formatCategory,
    getSubtaskProgress,
    isTodoOverdue,
    isTodoDueToday,
    isTodoUpcoming,
    TODO_CATEGORIES,
    sortBy,
    setSortBy,
    bulkCompleteTodos,
    bulkDeleteTodos,
    onStartFocus,
    onOpenAttachments,
    taskFormProps,
}) {
    const { bulkLoading } = useTodos();
    const sortedTodos = [...filteredTodos].sort((a, b) => {
        switch (sortBy) {
            case "dueDate":
                if (!a.due_date) return 1;
                if (!b.due_date) return -1;
                return new Date(a.due_date) - new Date(b.due_date);

            case "priority": {
                const priorityOrder = {
                    high: 3,
                    medium: 2,
                    low: 1,
                };

                return (
                    (priorityOrder[b.priority] || 0) -
                    (priorityOrder[a.priority] || 0)
                );
            }

            case "updated":
                return (
                    new Date(b.updated_at || 0) -
                    new Date(a.updated_at || 0)
                );

            case "newest":
            default:
                return (
                    new Date(b.created_at || 0) -
                    new Date(a.created_at || 0)
                );
        }
    });

    const [selectedIds, setSelectedIds] = useState([]);
    const [editingTaskSnapshot, setEditingTaskSnapshot] = useState(null);

    const activeEditingTask = useMemo(() => {
        if (!editingTaskSnapshot) return null;
        return todos.some((item) => item.id === editingTaskSnapshot.id)
            ? editingTaskSnapshot
            : null;
    }, [editingTaskSnapshot, todos]);

    const hasUnsavedEditChanges = useMemo(() => {
        if (!activeEditingTask || !taskFormProps) return false;

        const origTitle = activeEditingTask.title || "";
        const origDescription = activeEditingTask.description || "";
        const origPriority = activeEditingTask.priority || "medium";
        const origCategory = activeEditingTask.category || "";
        const origDueDate = activeEditingTask.due_date || "";
        const origReminder = String(
            activeEditingTask.reminder_time || "09:00"
        ).slice(0, 5);
        const origEstimated =
            activeEditingTask.estimated_minutes !== null &&
            activeEditingTask.estimated_minutes !== undefined
                ? String(activeEditingTask.estimated_minutes)
                : "";

        return (
            (taskFormProps.title ?? "") !== origTitle ||
            (taskFormProps.description ?? "") !== origDescription ||
            (taskFormProps.priority ?? "medium") !== origPriority ||
            (taskFormProps.category ?? "") !== origCategory ||
            (taskFormProps.dueDate ?? "") !== origDueDate ||
            (taskFormProps.reminderTime ?? "09:00") !== origReminder ||
            String(taskFormProps.estimatedMinutes ?? "") !== origEstimated ||
            (taskFormProps.pendingFiles?.length || 0) > 0
        );
    }, [activeEditingTask, taskFormProps]);

    const handleOpenEditModal = (task) => {
        handleEdit(task, { scrollToTop: false });
        setEditingTaskSnapshot(task);
    };

    const handleCloseEditModal = useCallback(
        (force = false) => {
            if (!activeEditingTask) {
                setEditingTaskSnapshot(null);
                return;
            }
            if (!force && taskFormProps?.saving) return;

            if (
                !force &&
                hasUnsavedEditChanges &&
                !taskFormProps?.retryTodoId
            ) {
                const discard = window.confirm(
                    "You have unsaved changes. Discard them and close the edit form?"
                );
                if (!discard) return;
            }

            taskFormProps?.handleCancel?.();
            setError("");
            setEditingTaskSnapshot(null);
        },
        [
            activeEditingTask,
            hasUnsavedEditChanges,
            setError,
            taskFormProps,
        ]
    );

    const handleEditModalSubmit = async (event) => {
        if (!taskFormProps?.handleSubmit) return;
        const success = await taskFormProps.handleSubmit(event);
        if (success) {
            setEditingTaskSnapshot(null);
        }
    };

    const handleEditModalRetryAttachments = async () => {
        if (!taskFormProps?.onRetryUpload) return false;
        const success = await taskFormProps.onRetryUpload();
        if (success) {
            setEditingTaskSnapshot(null);
        }
        return success;
    };

    // Close modal with Escape when editing in-page
    useEffect(() => {
        if (!activeEditingTask) return () => {};
        const handleKeyDown = (event) => {
            if (event.key === "Escape") {
                handleCloseEditModal();
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [activeEditingTask, handleCloseEditModal]);

    // Clear shared form state if user navigates away while AllTasks edit modal is open
    const editingOpenRef = useRef(false);
    const cancelFormRef = useRef(null);
    useEffect(() => {
        editingOpenRef.current = Boolean(activeEditingTask);
        cancelFormRef.current = taskFormProps?.handleCancel;
    }, [activeEditingTask, taskFormProps?.handleCancel]);

    useEffect(() => {
        return () => {
            if (editingOpenRef.current) {
                cancelFormRef.current?.();
            }
        };
    }, []);

    const handleSelectTask = (id) => {
    setSelectedIds((previous) =>
        previous.includes(id)
            ? previous.filter((item) => item !== id)
            : [...previous, id]
    );
};

const handleSelectAll = () => {
    const visibleIds = sortedTodos.map((todo) => todo.id);

    const allSelected = visibleIds.every((id) =>
        selectedIds.includes(id)
    );

    setSelectedIds((previous) =>
        allSelected
            ? previous.filter((id) => !visibleIds.includes(id))
            : [...new Set([...previous, ...visibleIds])]
    );
};

const handleBulkComplete = async () => {
    if (bulkLoading || selectedIds.length === 0) return;

    const success = await bulkCompleteTodos(selectedIds);

    if (success) {
        setSelectedIds([]);
    }
};

const handleBulkDelete = async () => {
    if (bulkLoading || selectedIds.length === 0) return;

    const confirmed = window.confirm(
        `Are you sure you want to delete ${selectedIds.length} selected tasks?`
    );

    if (!confirmed) return;

    const success = await bulkDeleteTodos(selectedIds);

    if (success) {
        setSelectedIds([]);
    }
};

    return (
        <main className="page-container">

            <section className="hero-section">
                <div>
                    <p className="eyebrow">YOUR WORKSPACE</p>
                    <h1>All <span>Tasks</span></h1>
                    <p className="hero-description">
                        View, organize and manage all your tasks in one place.
                    </p>
                </div>

                <button
                    className="dashboard-button"
                    onClick={() => navigateTo("/", true)}
                >
                    Back to Dashboard
                </button>
            </section>

            {/* Notifications */}
            {error && (
                <div className="notification error-message" role="alert">
                    {error}
                    <button type="button" onClick={() => setError("")}>
                        ×
                    </button>
                </div>
            )}

            {notice && (
                <div className="notification success-message">
                    {notice}
                    <button type="button" onClick={() => setNotice("")}>
                        ×
                    </button>
                </div>
            )}

            <section className="panel tasks-panel">

                <div className="tasks-heading">
                    <div>
                        <p className="eyebrow">TASK MANAGEMENT</p>
                        <h2>My Tasks</h2>
                    </div>

                    <span className="task-total">
                        {filteredTodos.length} shown / {todos.length} total
                    </span>
                </div>

                {/* Notification settings */}
                <div className="reminder-controls">
                    {notificationPermission === "granted" ? (
                        <span className="reminder-enabled">
                            Deadline reminders enabled · selected times
                        </span>
                    ) : notificationPermission === "denied" ? (
                        <span className="reminder-unavailable">
                            Notifications are blocked in browser settings.
                        </span>
                    ) : notificationPermission === "unsupported" ? (
                        <span className="reminder-unavailable">
                            Browser notifications are not supported.
                        </span>
                    ) : (
                        <button
                            type="button"
                            className="notification-permission-button"
                            onClick={handleEnableNotifications}
                        >
                            Enable deadline reminders
                        </button>
                    )}
                </div>

                {/* Search */}
                <div className="search-box">
                    <span>⌕</span>
                    <input
                        type="search"
                        placeholder="Search your tasks..."
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        aria-label="Search tasks"
                    />
                </div>

                {/* Filters */}
                <div className="filter-toolbar">
                    <details className="filter-dropdown">
                        <summary className="filter-dropdown-trigger">
                            <span>Filters</span>

                            <span className="filter-dropdown-meta">
                                {activeFilterCount > 0
                                    ? `${activeFilterCount} active`
                                    : "All tasks"}
                            </span>

                            <span
                                className="filter-dropdown-chevron"
                                aria-hidden="true"
                            >
                                ▾
                            </span>
                        </summary>

                        <div className="filter-dropdown-panel">

                            <div className="filter-dropdown-group">
                                <label htmlFor="task-status-filter">
                                    Status
                                </label>

                                <select
                                    id="task-status-filter"
                                    value={activeFilter}
                                    onChange={(event) =>
                                        setActiveFilter(event.target.value)
                                    }
                                >
                                    <option value="all">
                                        All statuses ({todos.length})
                                    </option>
                                    <option value="pending">
                                        Pending ({pendingCount})
                                    </option>
                                    <option value="overdue">
                                        Overdue ({overdueCount})
                                    </option>
                                    <option value="completed">
                                        Completed ({completedCount})
                                    </option>
                                </select>
                            </div>

                            <div className="filter-dropdown-group">
                                <label htmlFor="task-priority-filter">
                                    Priority
                                </label>

                                <select
                                    id="task-priority-filter"
                                    value={priorityFilter}
                                    onChange={(event) =>
                                        setPriorityFilter(event.target.value)
                                    }
                                >
                                    <option value="all">All priorities</option>
                                    <option value="high">High</option>
                                    <option value="medium">Medium</option>
                                    <option value="low">Low</option>
                                </select>
                            </div>

                            <div className="filter-dropdown-group">
                                <label htmlFor="task-category-filter">
                                    Category
                                </label>

                                <select
                                    id="task-category-filter"
                                    value={categoryFilter}
                                    onChange={(event) =>
                                        setCategoryFilter(event.target.value)
                                    }
                                >
                                    <option value="all">All categories</option>
                                    <option value="uncategorized">
                                        No category
                                    </option>

                                    {TODO_CATEGORIES.map((item) => (
                                        <option
                                            key={item.value}
                                            value={item.value}
                                        >
                                            {item.label}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="filter-dropdown-footer">
                                <span>
                                    {activeFilterCount === 0
                                        ? "No filters applied"
                                        : `${activeFilterCount} filters applied`}
                                </span>

                                <button
                                    type="button"
                                    className="filter-clear-button"
                                    onClick={() => {
                                        setActiveFilter("all");
                                        setPriorityFilter("all");
                                        setCategoryFilter("all");
                                    }}
                                >
                                    Clear all
                                </button>
                            </div>
                        </div>
                    </details>
                    
                    <div className="bulk-actions-toolbar">
                        <button
                            type="button"
                            className="select-all-button"
                            onClick={handleSelectAll}
                            disabled={sortedTodos.length === 0}
                        >
                            {sortedTodos.length > 0 &&
                            sortedTodos.every((todo) => selectedIds.includes(todo.id))
                                ? "Deselect All"
                                : "Select All"}
                        </button>

                        <span className="selected-count">
                            {selectedIds.length} selected
                        </span>

                        <button
                            type="button"
                            className="action-button complete-button"
                            onClick={handleBulkComplete}
                            disabled={bulkLoading || selectedIds.length === 0}
                        >
                            {bulkLoading ? "Working..." : "Complete"}
                        </button>

                        <button
                            type="button"
                            className="action-button delete-button"
                            onClick={handleBulkDelete}
                            disabled={bulkLoading || selectedIds.length === 0}
                        >
                            {bulkLoading ? "Working..." : "Delete"}
                        </button>
                    </div>

                    <div className="sort-control">
                        <label htmlFor="task-sort">Sort by:</label>

                        <select
                            id="task-sort"
                            value={sortBy}
                            onChange={(event) => setSortBy(event.target.value)}
                        >
                            <option value="newest">Newest first</option>
                            <option value="updated">Recently updated</option>
                            <option value="dueDate">Due date (earliest)</option>
                            <option value="priority">Priority (high to low)</option>
                        </select>
                    </div>
                </div>

                                
                {/* Task list */}
                {loading ? (
                    <div className="empty-state">
                        <div className="loader"></div>
                        <p>Loading your tasks...</p>
                    </div>
                ) : filteredTodos.length === 0 ? (
                    <div className="empty-state">
                        <div className="empty-icon">✓</div>

                        <h3>
                            {search
                                ? "No matching tasks"
                                : activeFilter === "overdue"
                                    ? "No overdue tasks"
                                    : activeFilter !== "all" ||
                                    priorityFilter !== "all" ||
                                    categoryFilter !== "all"
                                        ? "No tasks match these filters"
                                        : todos.length === 0
                                            ? "Your task list is empty"
                                            : "Nothing here yet"}
                        </h3>

                        <p>
                            {search
                                ? "Try another search term."
                                : "Try changing your filters or add a new task from the Dashboard."}
                        </p>

                        <button
                            type="button"
                            className="primary-button"
                            onClick={() => navigateTo("/", true)}
                        >
                            Go to Dashboard
                        </button>
                    </div>
                ) : (
                    <div className="todo-list">
                        {sortedTodos.map((todo) => (
                            <TodoCard
                                key={todo.id}
                                todo={todo}
                                selectable={true}
                                selected={selectedIds.includes(todo.id)}
                                onSelect={handleSelectTask}
                                today={today}
                                taskNumber={taskNumbers.get(todo.id)}
                                updatingId={updatingId}
                                deletingId={deletingId}
                                onViewDetails={(task) =>
                                    navigateTo(`/tasks/${task.id}`)
                                }
                                onToggleComplete={handleToggleComplete}
                                onEdit={handleOpenEditModal}
                                onDelete={handleDelete}
                                formatDueDate={formatDueDate}
                                formatReminderTime={formatReminderTime}
                                formatCategory={formatCategory}
                                getSubtaskProgress={getSubtaskProgress}
                                isTodoOverdue={isTodoOverdue}
                                isTodoDueToday={isTodoDueToday}
                                isTodoUpcoming={isTodoUpcoming}
                                onStartFocus={onStartFocus}
                                onOpenAttachments={onOpenAttachments}
                            />
                        ))}
                    </div>
                )}

            </section>

            {/* In-page Edit Task Modal */}
            {activeEditingTask && taskFormProps && (
                <div
                    className="task-edit-modal-backdrop"
                    onClick={() => handleCloseEditModal()}
                >
                    <div
                        className="task-edit-modal"
                        role="dialog"
                        aria-modal="true"
                        aria-label={`Edit task ${activeEditingTask.title}`}
                        onClick={(event) => event.stopPropagation()}
                    >
                        <button
                            type="button"
                            className="task-edit-modal-close"
                            aria-label="Close edit task modal"
                            disabled={taskFormProps.saving}
                            onClick={() => handleCloseEditModal()}
                        >
                            ×
                        </button>

                        <div className="task-edit-modal-context">
                            Editing: <strong>{activeEditingTask.title}</strong>
                        </div>

                        {error && (
                            <div
                                className="notification error-message task-edit-modal-error"
                                role="alert"
                            >
                                {error}
                                <button
                                    type="button"
                                    onClick={() => setError("")}
                                >
                                    ×
                                </button>
                            </div>
                        )}

                        <TaskForm
                            {...taskFormProps}
                            today={today}
                            notificationPermission={notificationPermission}
                            formatReminderTime={formatReminderTime}
                            formatDueDate={formatDueDate}
                            TODO_CATEGORIES={TODO_CATEGORIES}
                            handleSubmit={handleEditModalSubmit}
                            onRetryUpload={handleEditModalRetryAttachments}
                            handleCancel={() => handleCloseEditModal()}
                        />
                    </div>
                </div>
            )}
        </main>
    );
}

export default AllTasks;
