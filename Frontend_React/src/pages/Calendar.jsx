import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import api from "../lib/api";
import TaskForm from "../components/TaskForm";
import TaskCardActions from "../components/TaskCardActions";
import {
    WEEKDAY_LABELS,
    addDaysToKey,
    addMonthsToYearMonth,
    formatMonthYearHeading,
    formatProjectionScheduleSummary,
    formatSelectedDateHeading,
    formatWeekRangeHeading,
    getMonthGridDays,
    getWeekGridDays,
    parseLocalDate,
} from "../utils/calendarDate";
import "./Calendar.css";

const MAX_MONTH_CELL_ITEMS = 3;

function getErrorMessage(error, fallback) {
    const validationErrors = error.response?.data?.errors;

    if (validationErrors) {
        const firstError = Object.values(validationErrors).flat()[0];
        if (firstError) return firstError;
    }

    return error.response?.data?.message || error.message || fallback;
}

function getTodoStatus(todo, today) {
    if (todo.is_completed) return "completed";
    if (todo.due_date && todo.due_date < today) return "overdue";
    return "pending";
}

function matchesTaskFilters(todo, today, statusFilter, priorityFilter) {
    const status = getTodoStatus(todo, today);
    const todoPriority = todo.priority || "medium";

    if (priorityFilter !== "all" && todoPriority !== priorityFilter) {
        return false;
    }

    switch (statusFilter) {
        case "pending":
            return !todo.is_completed;
        case "completed":
            return Boolean(todo.is_completed);
        case "overdue":
            return status === "overdue";
        case "recurring":
            return Boolean(todo.recurring_task_id);
        case "all":
        default:
            return true;
    }
}

function matchesProjectionFilters(projection, statusFilter, priorityFilter) {
    const priority = projection.priority || "medium";

    if (priorityFilter !== "all" && priority !== priorityFilter) {
        return false;
    }

    return (
        statusFilter === "all" ||
        statusFilter === "pending" ||
        statusFilter === "recurring"
    );
}

export default function Calendar({
    todos,
    loading,
    today,
    updatingId,
    deletingId,
    handleToggleComplete,
    handleEdit,
    handleDelete,
    onOpenAttachments,
    navigateTo,
    formatDueDate,
    formatReminderTime,
    formatCategory,
    TODO_CATEGORIES,
    notificationPermission,
    error,
    notice,
    setError,
    setNotice,
    taskFormProps,
    prepareCreateForDate,
}) {
    const [viewMode, setViewMode] = useState("month");
    const [currentYear, setCurrentYear] = useState(() =>
        (parseLocalDate(today) || new Date()).getFullYear()
    );
    const [currentMonthIndex, setCurrentMonthIndex] = useState(() =>
        (parseLocalDate(today) || new Date()).getMonth()
    );
    const [selectedDate, setSelectedDate] = useState(today);
    const [statusFilter, setStatusFilter] = useState("all");
    const [priorityFilter, setPriorityFilter] = useState("all");

    const [projections, setProjections] = useState([]);
    const [projectionsLoading, setProjectionsLoading] = useState(false);
    const [projectionError, setProjectionError] = useState("");
    const [cacheVersion, setCacheVersion] = useState(0);
    const projectionCacheRef = useRef(new Map());

    const [showCreateModal, setShowCreateModal] = useState(false);
    const [overflowModalDate, setOverflowModalDate] = useState(null);
    const [highlightedProjectionKey, setHighlightedProjectionKey] =
        useState(null);

    const visibleDays = useMemo(() => {
        if (viewMode === "week") {
            return getWeekGridDays(
                selectedDate,
                currentYear,
                currentMonthIndex
            );
        }
        return getMonthGridDays(currentYear, currentMonthIndex);
    }, [viewMode, selectedDate, currentYear, currentMonthIndex]);

    const rangeStart = visibleDays[0]?.dateKey || today;
    const rangeEnd = visibleDays[visibleDays.length - 1]?.dateKey || today;
    const rangeKey = `${rangeStart}:${rangeEnd}`;

    useEffect(() => {
        let isActive = true;

        async function loadProjections() {
            const cached = projectionCacheRef.current.get(rangeKey);
            if (cached) {
                setProjections(cached);
                setProjectionError("");
                setProjectionsLoading(false);
                return;
            }

            setProjectionsLoading(true);
            setProjectionError("");

            try {
                const response = await api.get(
                    "/api/recurring-tasks/projections",
                    {
                        params: {
                            start: rangeStart,
                            end: rangeEnd,
                        },
                    }
                );

                if (isActive) {
                    const list = Array.isArray(response.data?.projections)
                        ? response.data.projections
                        : [];
                    projectionCacheRef.current.set(rangeKey, list);
                    setProjections(list);
                }
            } catch (err) {
                if (isActive) {
                    setProjectionError(
                        getErrorMessage(
                            err,
                            "Unable to load projected recurring occurrences."
                        )
                    );
                }
            } finally {
                if (isActive) {
                    setProjectionsLoading(false);
                }
            }
        }

        loadProjections();

        return () => {
            isActive = false;
        };
    }, [rangeKey, rangeStart, rangeEnd, cacheVersion]);

    // Close open modals with Escape
    const closeCreateModal = useCallback(() => {
        taskFormProps?.handleCancel?.();
        setShowCreateModal(false);
    }, [taskFormProps]);

    useEffect(() => {
        if (!showCreateModal && !overflowModalDate) return;

        const handleKeyDown = (event) => {
            if (event.key === "Escape") {
                closeCreateModal();
                setOverflowModalDate(null);
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [showCreateModal, overflowModalDate, closeCreateModal]);

    // Track already-generated recurring todo occurrences to prevent duplicates
    const actualRecurringKeys = useMemo(() => {
        const keys = new Set();
        todos.forEach((todo) => {
            if (todo.recurring_task_id) {
                const occDate = todo.occurrence_date || todo.due_date;
                if (occDate) {
                    keys.add(`${todo.recurring_task_id}:${occDate}`);
                }
            }
        });
        return keys;
    }, [todos]);

    // Group filtered actual todos and projected occurrences by YYYY-MM-DD
    const itemsByDate = useMemo(() => {
        const map = new Map();

        const pushItem = (dateKey, item) => {
            if (!dateKey) return;
            const list = map.get(dateKey);
            if (list) {
                list.push(item);
            } else {
                map.set(dateKey, [item]);
            }
        };

        todos.forEach((todo) => {
            if (!todo.due_date) return;
            if (
                !matchesTaskFilters(todo, today, statusFilter, priorityFilter)
            ) {
                return;
            }

            pushItem(todo.due_date, {
                kind: "todo",
                key: `todo-${todo.id}`,
                status: getTodoStatus(todo, today),
                priority: todo.priority || "medium",
                title: todo.title,
                todo,
            });
        });

        projections.forEach((projection) => {
            const occDate = projection.occurrence_date;
            if (!occDate) return;
            if (
                actualRecurringKeys.has(
                    `${projection.recurring_task_id}:${occDate}`
                )
            ) {
                return;
            }
            if (
                !matchesProjectionFilters(
                    projection,
                    statusFilter,
                    priorityFilter
                )
            ) {
                return;
            }

            pushItem(occDate, {
                kind: "projected",
                key: `proj-${projection.recurring_task_id}-${occDate}`,
                status: "projected",
                priority: projection.priority || "medium",
                title: projection.title,
                projection,
            });
        });

        return map;
    }, [
        todos,
        projections,
        actualRecurringKeys,
        today,
        statusFilter,
        priorityFilter,
    ]);

    const selectedDateItems = useMemo(
        () => itemsByDate.get(selectedDate) || [],
        [itemsByDate, selectedDate]
    );

    const selectedDateTodos = useMemo(
        () => selectedDateItems.filter((item) => item.kind === "todo"),
        [selectedDateItems]
    );

    const selectedDateProjections = useMemo(
        () => selectedDateItems.filter((item) => item.kind === "projected"),
        [selectedDateItems]
    );

    const overflowItems = useMemo(() => {
        if (!overflowModalDate) return [];
        return itemsByDate.get(overflowModalDate) || [];
    }, [itemsByDate, overflowModalDate]);

    const periodHeading = useMemo(() => {
        if (viewMode === "week") {
            return formatWeekRangeHeading(visibleDays);
        }
        return formatMonthYearHeading(currentYear, currentMonthIndex);
    }, [viewMode, visibleDays, currentYear, currentMonthIndex]);

    const handlePrev = () => {
        setHighlightedProjectionKey(null);
        if (viewMode === "week") {
            const nextKey = addDaysToKey(selectedDate, -7);
            const parsed = parseLocalDate(nextKey);
            setSelectedDate(nextKey);
            if (parsed) {
                setCurrentYear(parsed.getFullYear());
                setCurrentMonthIndex(parsed.getMonth());
            }
            return;
        }

        const nextMonth = addMonthsToYearMonth(
            currentYear,
            currentMonthIndex,
            -1
        );
        setCurrentYear(nextMonth.year);
        setCurrentMonthIndex(nextMonth.monthIndex);
    };

    const handleNext = () => {
        setHighlightedProjectionKey(null);
        if (viewMode === "week") {
            const nextKey = addDaysToKey(selectedDate, 7);
            const parsed = parseLocalDate(nextKey);
            setSelectedDate(nextKey);
            if (parsed) {
                setCurrentYear(parsed.getFullYear());
                setCurrentMonthIndex(parsed.getMonth());
            }
            return;
        }

        const nextMonth = addMonthsToYearMonth(
            currentYear,
            currentMonthIndex,
            1
        );
        setCurrentYear(nextMonth.year);
        setCurrentMonthIndex(nextMonth.monthIndex);
    };

    const handleToday = () => {
        setHighlightedProjectionKey(null);
        const parsedToday = parseLocalDate(today) || new Date();
        setCurrentYear(parsedToday.getFullYear());
        setCurrentMonthIndex(parsedToday.getMonth());
        setSelectedDate(today);
    };

    const handleSelectDate = (dateKey) => {
        setSelectedDate(dateKey);
        setHighlightedProjectionKey(null);
        const parsed = parseLocalDate(dateKey);
        if (parsed && viewMode === "month") {
            if (
                parsed.getFullYear() !== currentYear ||
                parsed.getMonth() !== currentMonthIndex
            ) {
                setCurrentYear(parsed.getFullYear());
                setCurrentMonthIndex(parsed.getMonth());
            }
        }
    };

    const handleOpenQuickCreate = (targetDate = selectedDate) => {
        setSelectedDate(targetDate);
        setOverflowModalDate(null);
        prepareCreateForDate(targetDate);
        setShowCreateModal(true);
    };

    const handleModalTaskSubmit = async (event) => {
        const wasRecurring = taskFormProps.isRecurring;
        const success = await taskFormProps.handleSubmit(event);
        if (success) {
            setShowCreateModal(false);
            if (wasRecurring) {
                projectionCacheRef.current.clear();
                setCacheVersion((version) => version + 1);
            }
        }
    };

    const handleCalendarItemClick = (event, item, dateKey) => {
        event.stopPropagation();
        if (item.kind === "todo") {
            navigateTo(`/tasks/${item.todo.id}`);
            return;
        }
        setSelectedDate(dateKey);
        setOverflowModalDate(null);
        setHighlightedProjectionKey(item.key);
    };

    return (
        <main className="page-container">
            <section className="hero-section">
                <div>
                    <p className="eyebrow">SCHEDULE OVERVIEW</p>
                    <h1>
                        Task <span>Calendar</span>
                    </h1>
                    <p className="hero-description">
                        Visualize tasks by due date, plan your week or month,
                        and preview upcoming recurring occurrences.
                    </p>
                </div>

                <div className="calendar-hero-actions">
                    <button
                        type="button"
                        className="calendar-secondary-button"
                        onClick={() => navigateTo("/recurring-tasks")}
                    >
                        ↻ Manage Recurring
                    </button>
                    <button
                        type="button"
                        className="dashboard-button"
                        onClick={() => navigateTo("/", true)}
                    >
                        Back to Dashboard
                    </button>
                </div>
            </section>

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

            {projectionError && (
                <div className="notification error-message" role="alert">
                    {projectionError}
                    <button
                        type="button"
                        onClick={() => setProjectionError("")}
                    >
                        ×
                    </button>
                </div>
            )}

            {/* Calendar Navigation & Filters */}
            <section className="panel calendar-toolbar-panel">
                <div className="calendar-toolbar">
                    <div className="calendar-nav-group">
                        <button
                            type="button"
                            className="calendar-nav-btn"
                            onClick={handlePrev}
                            aria-label={
                                viewMode === "week"
                                    ? "Previous week"
                                    : "Previous month"
                            }
                        >
                            ‹ Prev
                        </button>
                        <button
                            type="button"
                            className="calendar-nav-btn calendar-today-btn"
                            onClick={handleToday}
                        >
                            Today
                        </button>
                        <button
                            type="button"
                            className="calendar-nav-btn"
                            onClick={handleNext}
                            aria-label={
                                viewMode === "week"
                                    ? "Next week"
                                    : "Next month"
                            }
                        >
                            Next ›
                        </button>

                        <h2 className="calendar-period-heading">
                            {periodHeading}
                        </h2>
                    </div>

                    <div className="calendar-controls-group">
                        <div
                            className="calendar-view-toggle"
                            role="group"
                            aria-label="Calendar view mode"
                        >
                            <button
                                type="button"
                                className={`calendar-view-btn ${
                                    viewMode === "month" ? "active" : ""
                                }`}
                                onClick={() => setViewMode("month")}
                            >
                                Month
                            </button>
                            <button
                                type="button"
                                className={`calendar-view-btn ${
                                    viewMode === "week" ? "active" : ""
                                }`}
                                onClick={() => setViewMode("week")}
                            >
                                Week
                            </button>
                        </div>

                        <select
                            className="calendar-filter-select"
                            value={statusFilter}
                            onChange={(event) =>
                                setStatusFilter(event.target.value)
                            }
                            aria-label="Filter tasks by status"
                        >
                            <option value="all">All Tasks</option>
                            <option value="pending">Pending Tasks</option>
                            <option value="completed">Completed Tasks</option>
                            <option value="overdue">Overdue Tasks</option>
                            <option value="recurring">Recurring Tasks</option>
                        </select>

                        <select
                            className="calendar-filter-select"
                            value={priorityFilter}
                            onChange={(event) =>
                                setPriorityFilter(event.target.value)
                            }
                            aria-label="Filter tasks by priority"
                        >
                            <option value="all">All Priorities</option>
                            <option value="high">High Priority</option>
                            <option value="medium">Medium Priority</option>
                            <option value="low">Low Priority</option>
                        </select>
                    </div>
                </div>

                <div className="calendar-legend">
                    <span className="calendar-legend-item">
                        <span className="calendar-legend-swatch swatch-pending" />
                        Pending
                    </span>
                    <span className="calendar-legend-item">
                        <span className="calendar-legend-swatch swatch-completed" />
                        Completed
                    </span>
                    <span className="calendar-legend-item">
                        <span className="calendar-legend-swatch swatch-overdue" />
                        Overdue
                    </span>
                    <span className="calendar-legend-item">
                        <span className="calendar-legend-swatch swatch-projected" />
                        Projected Recurring
                    </span>
                    {projectionsLoading && (
                        <span className="calendar-legend-item">
                            Updating schedule projections...
                        </span>
                    )}
                </div>
            </section>

            {/* Main Calendar Grid + Selected Date Details */}
            <section className="calendar-layout">
                <div className="panel calendar-grid-panel">
                    {loading ? (
                        <div className="empty-state">
                            <div className="loader"></div>
                            <p>Loading your calendar...</p>
                        </div>
                    ) : (
                        <>
                            <div className="calendar-weekdays-row">
                                {WEEKDAY_LABELS.map((dayName) => (
                                    <div
                                        key={dayName}
                                        className="calendar-weekday-header"
                                    >
                                        {dayName}
                                    </div>
                                ))}
                            </div>

                            <div className="calendar-cells-grid">
                                {visibleDays.map((day) => {
                                    const dayItems =
                                        itemsByDate.get(day.dateKey) || [];
                                    const isToday = day.dateKey === today;
                                    const isSelected =
                                        day.dateKey === selectedDate;
                                    const visibleItems =
                                        viewMode === "week"
                                            ? dayItems
                                            : dayItems.slice(
                                                  0,
                                                  MAX_MONTH_CELL_ITEMS
                                              );
                                    const remainingCount =
                                        dayItems.length - visibleItems.length;

                                    return (
                                        <div
                                            key={day.dateKey}
                                            role="button"
                                            tabIndex={0}
                                            className={`calendar-day-cell ${
                                                viewMode === "week"
                                                    ? "is-week-cell"
                                                    : ""
                                            } ${
                                                !day.isCurrentMonth
                                                    ? "is-outside-month"
                                                    : ""
                                            } ${isToday ? "is-today" : ""} ${
                                                isSelected ? "is-selected" : ""
                                            }`}
                                            aria-label={`${formatSelectedDateHeading(
                                                day.dateKey
                                            )}, ${dayItems.length} ${
                                                dayItems.length === 1
                                                    ? "item"
                                                    : "items"
                                            }`}
                                            aria-pressed={isSelected}
                                            onClick={() =>
                                                handleSelectDate(day.dateKey)
                                            }
                                            onKeyDown={(event) => {
                                                if (
                                                    event.key === "Enter" ||
                                                    event.key === " "
                                                ) {
                                                    event.preventDefault();
                                                    handleSelectDate(
                                                        day.dateKey
                                                    );
                                                }
                                            }}
                                        >
                                            <div className="calendar-day-header">
                                                <span className="calendar-day-number">
                                                    {day.dayNumber}
                                                </span>
                                                {dayItems.length > 0 && (
                                                    <span className="calendar-day-count">
                                                        {dayItems.length}
                                                    </span>
                                                )}
                                            </div>

                                            <div className="calendar-day-items">
                                                {visibleItems.map((item) => (
                                                    <button
                                                        key={item.key}
                                                        type="button"
                                                        className={`calendar-task-chip status-${item.status}`}
                                                        title={
                                                            item.kind ===
                                                            "projected"
                                                                ? `${item.title} (Projected recurring occurrence)`
                                                                : item.title
                                                        }
                                                        onClick={(event) =>
                                                            handleCalendarItemClick(
                                                                event,
                                                                item,
                                                                day.dateKey
                                                            )
                                                        }
                                                    >
                                                        <span
                                                            className={`calendar-priority-dot priority-${item.priority}`}
                                                        />
                                                        {(item.kind ===
                                                            "projected" ||
                                                            item.todo
                                                                ?.recurring_task_id) && (
                                                            <span className="calendar-chip-icon">
                                                                ↻
                                                            </span>
                                                        )}
                                                        {item.status ===
                                                            "completed" && (
                                                            <span className="calendar-chip-icon">
                                                                ✓
                                                            </span>
                                                        )}
                                                        <span className="calendar-task-chip-title">
                                                            {item.title}
                                                        </span>
                                                    </button>
                                                ))}

                                                {remainingCount > 0 && (
                                                    <button
                                                        type="button"
                                                        className="calendar-more-btn"
                                                        onClick={(event) => {
                                                            event.stopPropagation();
                                                            setSelectedDate(
                                                                day.dateKey
                                                            );
                                                            setOverflowModalDate(
                                                                day.dateKey
                                                            );
                                                        }}
                                                    >
                                                        +{remainingCount} more
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </>
                    )}
                </div>

                {/* Selected Date Details Panel */}
                <aside className="panel calendar-details-panel">
                    <div className="calendar-details-header">
                        <div>
                            <p className="eyebrow">
                                {selectedDate === today
                                    ? "TODAY'S SCHEDULE"
                                    : "SELECTED DATE"}
                            </p>
                            <h2>{formatSelectedDateHeading(selectedDate)}</h2>
                        </div>

                        <button
                            type="button"
                            className="calendar-add-task-btn"
                            onClick={() => handleOpenQuickCreate(selectedDate)}
                        >
                            + Add Task
                        </button>
                    </div>

                    {selectedDateItems.length === 0 ? (
                        <div className="empty-state">
                            <div className="empty-icon">📅</div>
                            <h3>No tasks scheduled</h3>
                            <p>
                                Nothing matches your filters on{" "}
                                {formatDueDate(selectedDate)}.
                            </p>
                            <button
                                type="button"
                                className="primary-button"
                                onClick={() =>
                                    handleOpenQuickCreate(selectedDate)
                                }
                            >
                                + Add Task for {formatDueDate(selectedDate)}
                            </button>
                        </div>
                    ) : (
                        <>
                            {selectedDateTodos.length > 0 && (
                                <div className="calendar-details-section">
                                    <h3 className="calendar-details-section-title">
                                        Tasks ({selectedDateTodos.length})
                                    </h3>
                                    <div className="calendar-detail-list">
                                        {selectedDateTodos.map(({ todo, status }) => (
                                            <article
                                                key={todo.id}
                                                className={`calendar-detail-card is-clickable ${
                                                    todo.is_completed
                                                        ? "is-completed"
                                                        : ""
                                                }`}
                                                onClick={() =>
                                                    navigateTo(
                                                        `/tasks/${todo.id}`
                                                    )
                                                }
                                            >
                                                <div className="calendar-detail-top">
                                                    <h3>{todo.title}</h3>
                                                    <span
                                                        className={`status-badge ${
                                                            status ===
                                                            "completed"
                                                                ? "completed-badge"
                                                                : status ===
                                                                    "overdue"
                                                                  ? "overdue-badge"
                                                                  : "pending-badge"
                                                        }`}
                                                    >
                                                        {status === "completed"
                                                            ? "✓ Completed"
                                                            : status ===
                                                                "overdue"
                                                              ? "! Overdue"
                                                              : "◷ Pending"}
                                                    </span>
                                                    <span
                                                        className={`priority-badge priority-${
                                                            todo.priority ||
                                                            "medium"
                                                        }`}
                                                    >
                                                        {(
                                                            todo.priority ||
                                                            "medium"
                                                        ).toUpperCase()}
                                                    </span>
                                                    {todo.category && (
                                                        <span
                                                            className={`todo-category-badge category-${todo.category}`}
                                                        >
                                                            {formatCategory(
                                                                todo.category
                                                            )}
                                                        </span>
                                                    )}
                                                    {todo.recurring_task_id && (
                                                        <span className="recurring-badge">
                                                            ↻ Recurring
                                                        </span>
                                                    )}
                                                </div>

                                                {todo.description && (
                                                    <p className="calendar-detail-desc">
                                                        {todo.description}
                                                    </p>
                                                )}

                                                <div className="calendar-detail-meta">
                                                    <span>
                                                        <strong>Due:</strong>{" "}
                                                        {formatDueDate(
                                                            todo.due_date
                                                        )}
                                                    </span>
                                                    {todo.reminder_time && (
                                                        <span>
                                                            <strong>
                                                                Reminder:
                                                            </strong>{" "}
                                                            {formatReminderTime(
                                                                todo.reminder_time
                                                            )}
                                                        </span>
                                                    )}
                                                </div>

                                                <div
                                                    className="calendar-detail-actions"
                                                    onClick={(event) =>
                                                        event.stopPropagation()
                                                    }
                                                >
                                                    <button
                                                        type="button"
                                                        className="action-button complete-button"
                                                        disabled={
                                                            updatingId ===
                                                            todo.id
                                                        }
                                                        onClick={() =>
                                                            handleToggleComplete(
                                                                todo
                                                            )
                                                        }
                                                    >
                                                        {updatingId === todo.id
                                                            ? "Updating..."
                                                            : todo.is_completed
                                                              ? "Reopen"
                                                              : "Complete"}
                                                    </button>
                                                    <TaskCardActions
                                                        todo={todo}
                                                        deletingId={deletingId}
                                                        onViewDetails={(task) =>
                                                            navigateTo(
                                                                `/tasks/${task.id}`
                                                            )
                                                        }
                                                        onEdit={(task) => {
                                                            handleEdit?.(task);
                                                            navigateTo("/", true);
                                                        }}
                                                        onDelete={handleDelete}
                                                        onOpenAttachments={
                                                            onOpenAttachments
                                                        }
                                                    />
                                                </div>
                                            </article>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {selectedDateProjections.length > 0 && (
                                <div className="calendar-details-section">
                                    <h3 className="calendar-details-section-title">
                                        Scheduled Recurring Occurrences (
                                        {selectedDateProjections.length})
                                    </h3>
                                    <div className="calendar-detail-list">
                                        {selectedDateProjections.map(
                                            ({ key, projection }) => (
                                                <article
                                                    key={key}
                                                    className={`calendar-detail-card is-projected-card ${
                                                        highlightedProjectionKey ===
                                                        key
                                                            ? "is-highlighted-projection"
                                                            : ""
                                                    }`}
                                                >
                                                    <div className="calendar-detail-top">
                                                        <h3>
                                                            {projection.title}
                                                        </h3>
                                                        <span className="calendar-projected-badge">
                                                            ↻ Scheduled
                                                            Occurrence
                                                        </span>
                                                        <span
                                                            className={`priority-badge priority-${
                                                                projection.priority ||
                                                                "medium"
                                                            }`}
                                                        >
                                                            {(
                                                                projection.priority ||
                                                                "medium"
                                                            ).toUpperCase()}
                                                        </span>
                                                        {projection.category && (
                                                            <span
                                                                className={`todo-category-badge category-${projection.category}`}
                                                            >
                                                                {formatCategory(
                                                                    projection.category
                                                                )}
                                                            </span>
                                                        )}
                                                    </div>

                                                    {projection.description && (
                                                        <p className="calendar-detail-desc">
                                                            {
                                                                projection.description
                                                            }
                                                        </p>
                                                    )}

                                                    <div className="calendar-detail-meta">
                                                        <span>
                                                            <strong>
                                                                Schedule:
                                                            </strong>{" "}
                                                            {formatProjectionScheduleSummary(
                                                                projection
                                                            )}
                                                        </span>
                                                        <span>
                                                            <strong>
                                                                Date:
                                                            </strong>{" "}
                                                            {formatDueDate(
                                                                projection.occurrence_date
                                                            )}
                                                        </span>
                                                        {projection.reminder_time && (
                                                            <span>
                                                                <strong>
                                                                    Reminder:
                                                                </strong>{" "}
                                                                {formatReminderTime(
                                                                    projection.reminder_time
                                                                )}
                                                            </span>
                                                        )}
                                                    </div>

                                                    <p className="calendar-projected-note">
                                                        Upcoming scheduled
                                                        occurrence — not yet
                                                        created as a Todo. It
                                                        will be generated
                                                        automatically on its
                                                        scheduled date.
                                                    </p>

                                                    <div className="calendar-detail-actions">
                                                        <button
                                                            type="button"
                                                            className="action-button edit-button"
                                                            onClick={() =>
                                                                navigateTo(
                                                                    "/recurring-tasks"
                                                                )
                                                            }
                                                        >
                                                            Manage Recurring
                                                            Schedules
                                                        </button>
                                                    </div>
                                                </article>
                                            )
                                        )}
                                    </div>
                                </div>
                            )}
                        </>
                    )}
                </aside>
            </section>

            {/* +N More Day Overflow Modal */}
            {overflowModalDate && (
                <div
                    className="calendar-modal-backdrop"
                    onClick={() => setOverflowModalDate(null)}
                >
                    <div
                        className="calendar-modal"
                        role="dialog"
                        aria-modal="true"
                        aria-label={`All tasks for ${formatSelectedDateHeading(
                            overflowModalDate
                        )}`}
                        onClick={(event) => event.stopPropagation()}
                    >
                        <div className="calendar-modal-header">
                            <div>
                                <p className="eyebrow">ALL SCHEDULED ITEMS</p>
                                <h2>
                                    {formatSelectedDateHeading(
                                        overflowModalDate
                                    )}
                                </h2>
                            </div>
                            <button
                                type="button"
                                className="calendar-modal-close"
                                aria-label="Close"
                                onClick={() => setOverflowModalDate(null)}
                            >
                                ×
                            </button>
                        </div>

                        <div className="calendar-modal-body">
                            <div className="calendar-detail-list">
                                {overflowItems.map((item) =>
                                    item.kind === "todo" ? (
                                        <article
                                            key={item.key}
                                            className={`calendar-detail-card is-clickable ${
                                                item.todo.is_completed
                                                    ? "is-completed"
                                                    : ""
                                            }`}
                                            onClick={() => {
                                                setOverflowModalDate(null);
                                                navigateTo(
                                                    `/tasks/${item.todo.id}`
                                                );
                                            }}
                                        >
                                            <div className="calendar-detail-top">
                                                <h3>{item.todo.title}</h3>
                                                <span
                                                    className={`status-badge ${
                                                        item.status ===
                                                        "completed"
                                                            ? "completed-badge"
                                                            : item.status ===
                                                                "overdue"
                                                              ? "overdue-badge"
                                                              : "pending-badge"
                                                    }`}
                                                >
                                                    {item.status === "completed"
                                                        ? "✓ Completed"
                                                        : item.status ===
                                                            "overdue"
                                                          ? "! Overdue"
                                                          : "◷ Pending"}
                                                </span>
                                                <span
                                                    className={`priority-badge priority-${item.priority}`}
                                                >
                                                    {item.priority.toUpperCase()}
                                                </span>
                                                {item.todo.recurring_task_id && (
                                                    <span className="recurring-badge">
                                                        ↻ Recurring
                                                    </span>
                                                )}
                                            </div>
                                            {item.todo.description && (
                                                <p className="calendar-detail-desc">
                                                    {item.todo.description}
                                                </p>
                                            )}
                                            <div
                                                className="calendar-detail-actions"
                                                onClick={(event) =>
                                                    event.stopPropagation()
                                                }
                                            >
                                                <TaskCardActions
                                                    todo={item.todo}
                                                    deletingId={deletingId}
                                                    onViewDetails={(task) => {
                                                        setOverflowModalDate(null);
                                                        navigateTo(
                                                            `/tasks/${task.id}`
                                                        );
                                                    }}
                                                    onEdit={(task) => {
                                                        setOverflowModalDate(null);
                                                        handleEdit?.(task);
                                                        navigateTo("/", true);
                                                    }}
                                                    onDelete={(id) => {
                                                        setOverflowModalDate(null);
                                                        handleDelete?.(id);
                                                    }}
                                                    onOpenAttachments={(task) => {
                                                        setOverflowModalDate(null);
                                                        onOpenAttachments?.(task);
                                                    }}
                                                />
                                            </div>
                                        </article>
                                    ) : (
                                        <article
                                            key={item.key}
                                            className="calendar-detail-card is-projected-card is-clickable"
                                            onClick={() => {
                                                setOverflowModalDate(null);
                                                setHighlightedProjectionKey(
                                                    item.key
                                                );
                                            }}
                                        >
                                            <div className="calendar-detail-top">
                                                <h3>
                                                    {item.projection.title}
                                                </h3>
                                                <span className="calendar-projected-badge">
                                                    ↻ Scheduled Occurrence
                                                </span>
                                                <span
                                                    className={`priority-badge priority-${item.priority}`}
                                                >
                                                    {item.priority.toUpperCase()}
                                                </span>
                                            </div>
                                            <p className="calendar-detail-desc">
                                                {formatProjectionScheduleSummary(
                                                    item.projection
                                                )}
                                            </p>
                                        </article>
                                    )
                                )}
                            </div>

                            <div className="calendar-detail-actions">
                                <button
                                    type="button"
                                    className="primary-button"
                                    onClick={() =>
                                        handleOpenQuickCreate(overflowModalDate)
                                    }
                                >
                                    + Add Task for{" "}
                                    {formatDueDate(overflowModalDate)}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Quick Task Creation Modal reusing TaskForm */}
            {showCreateModal && (
                <div
                    className="calendar-modal-backdrop"
                    onClick={closeCreateModal}
                >
                    <div
                        className="calendar-modal"
                        role="dialog"
                        aria-modal="true"
                        aria-label={`Add task for ${formatDueDate(
                            selectedDate
                        )}`}
                        onClick={(event) => event.stopPropagation()}
                    >
                        <button
                            type="button"
                            className="calendar-modal-close calendar-modal-close-floating"
                            aria-label="Close task form"
                            onClick={closeCreateModal}
                        >
                            ×
                        </button>

                        <TaskForm
                            {...taskFormProps}
                            today={today}
                            notificationPermission={notificationPermission}
                            formatReminderTime={formatReminderTime}
                            formatDueDate={formatDueDate}
                            TODO_CATEGORIES={TODO_CATEGORIES}
                            handleSubmit={handleModalTaskSubmit}
                            handleCancel={closeCreateModal}
                        />
                    </div>
                </div>
            )}
        </main>
    );
}

