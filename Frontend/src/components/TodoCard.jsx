import {
    formatDurationFromMinutes,
    formatDurationFromSeconds,
} from "../utils/formatDuration";
import TaskCardActions from "./TaskCardActions";

function TodoCard({
    todo,
    today,
    taskNumber,
    updatingId,
    deletingId,
    onViewDetails,
    onToggleComplete,
    onEdit,
    onDelete,
    formatDueDate,
    formatReminderTime,
    formatCategory,
    getSubtaskProgress,
    isTodoOverdue,
    isTodoDueToday,
    isTodoUpcoming,
    selectable = false,
    selected = false,
    onSelect,
    onStartFocus,
    onOpenAttachments,
}) {
    const progress = getSubtaskProgress(todo);

    const cardClass = todo.is_completed
        ? "todo-card completed-card"
        : isTodoOverdue(todo, today)
            ? "todo-card overdue-card"
            : isTodoDueToday(todo, today)
                ? "todo-card due-today-card"
                : isTodoUpcoming(todo, today)
                    ? "todo-card upcoming-card"
                    : !todo.due_date
                        ? "todo-card no-due-date"
                        : "todo-card";

    const statusClass = todo.is_completed
        ? "status-badge completed-badge"
        : isTodoOverdue(todo, today)
            ? "status-badge overdue-badge"
            : isTodoDueToday(todo, today)
                ? "status-badge due-today-badge"
                : isTodoUpcoming(todo, today)
                    ? "status-badge upcoming-badge"
                    : "status-badge pending-badge";

    const statusText = todo.is_completed
        ? "✓ Completed"
        : isTodoOverdue(todo, today)
            ? "! Overdue"
            : isTodoDueToday(todo, today)
                ? "! Due Today"
                : isTodoUpcoming(todo, today)
                    ? "Upcoming"
                    : "◷ Pending";

    return (
        <article className={cardClass}>
            <div className="todo-card-content">

                <div className="todo-title-row">
                    {selectable && (
                        <input
                            type="checkbox"
                            className="todo-select-checkbox"
                            checked={selected}
                            onChange={() => onSelect(todo.id)}
                            aria-label={`Select ${todo.title}`}
                        />
                    )}

                    <h3>{todo.title}</h3>

                    <span className={statusClass}>
                        {statusText}
                    </span>

                    <span
                        className={`priority-badge priority-${todo.priority || "medium"}`}
                    >
                        {(todo.priority || "medium").toUpperCase()}
                    </span>

                    {todo.category && (
                        <span
                            className={`todo-category-badge category-${todo.category}`}
                        >
                            {formatCategory(todo.category)}
                        </span>
                    )}

                    {todo.recurring_task_id && (
                        <span className="recurring-badge">
                            ↻ Recurring
                        </span>
                    )}
                </div>

                <p className="todo-description">
                    {todo.description || "No description added."}
                </p>

                {todo.due_date && (
                    <>
                        <p className={
                            isTodoOverdue(todo, today)
                                ? "todo-due-date overdue-due-date"
                                : isTodoDueToday(todo, today)
                                    ? "todo-due-date due-today-due-date"
                                    : isTodoUpcoming(todo, today)
                                        ? "todo-due-date upcoming-due-date"
                                        : "todo-due-date"
                        }>
                            <strong>
                                {isTodoOverdue(todo, today)
                                    ? "Overdue since:"
                                    : isTodoDueToday(todo, today)
                                        ? "Due today:"
                                        : "Due:"}
                            </strong>{" "}
                            {formatDueDate(todo.due_date)}
                        </p>

                        <p className="todo-reminder-time">
                            <strong>Reminder:</strong>{" "}
                            {formatReminderTime(
                                todo.reminder_time || "09:00"
                            )}
                        </p>
                    </>
                )}

                <span className="todo-id">
                    Task #{taskNumber}
                </span>

                {(todo.estimated_minutes || Number(todo.focused_seconds) > 0) && (
                    <span className="todo-id">
                        Focus: {formatDurationFromSeconds(Number(todo.focused_seconds) || 0)}
                        {todo.estimated_minutes
                            ? ` / ${formatDurationFromMinutes(todo.estimated_minutes)}`
                            : ""}
                    </span>
                )}

                {Number(todo.subtasks_count) > 0 && (
                    <div className="todo-subtask-progress">

                        <div className="todo-subtask-progress-header">
                            <span>
                                {Number(todo.completed_subtasks_count) || 0}/
                                {Number(todo.subtasks_count) || 0}
                                {" "}subtasks completed
                            </span>

                            <strong>{progress}%</strong>
                        </div>

                        <div
                            className="todo-subtask-progress-track"
                            role="progressbar"
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={progress}
                        >
                            <div
                                className="todo-subtask-progress-fill"
                                style={{ width: `${progress}%` }}
                            />
                        </div>
                    </div>
                )}
            </div>

            <div className="todo-actions">

                {!todo.is_completed && onStartFocus && (
                    <button
                        type="button"
                        className="action-button"
                        onClick={() => onStartFocus(todo)}
                    >
                        Focus
                    </button>
                )}

                <button
                    type="button"
                    className="action-button complete-button"
                    onClick={() => onToggleComplete(todo)}
                    disabled={updatingId === todo.id}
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
                    onViewDetails={onViewDetails}
                    onEdit={onEdit}
                    onDelete={onDelete}
                    onOpenAttachments={onOpenAttachments}
                />

            </div>
        </article>
    );
}

export default TodoCard;
