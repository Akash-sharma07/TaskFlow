
import TaskAttachments from "./TaskAttachments";
import { useTodos } from "../context/TodosContext";

const EMBEDDED_WEEKDAYS = [
    { value: 1, short: "Mon" },
    { value: 2, short: "Tue" },
    { value: 3, short: "Wed" },
    { value: 4, short: "Thu" },
    { value: 5, short: "Fri" },
    { value: 6, short: "Sat" },
    { value: 0, short: "Sun" },
];

function TaskForm({
    editingId,
    title,
    setTitle,
    description,
    setDescription,
    priority,
    setPriority,
    category,
    setCategory,
    dueDate,
    setDueDate,
    reminderTime,
    setReminderTime,
    estimatedMinutes = "",
    setEstimatedMinutes,
    today,
    notificationPermission,
    formatReminderTime,
    formatDueDate,
    TODO_CATEGORIES,
    handleSubmit,
    handleCancel,
    saving,
    isRecurring = false,
    setIsRecurring,
    frequency = "weekly",
    setFrequency,
    repeatInterval = 1,
    setRepeatInterval,
    daysOfWeek = [],
    setDaysOfWeek,
    startDate = "",
    setStartDate,
    endDate = "",
    setEndDate,
    pendingFiles = [],
    pendingAttachmentError = "",
    uploadingAttachments = false,
    retryTodoId = null,
    retryError = "",
    onAddPendingFiles,
    onRemovePendingFile,
    onRetryUpload,
}) {
    const { refreshTodos } = useTodos();
    const toggleWeekday = (dayValue) => {
        if (!setDaysOfWeek) return;
        setDaysOfWeek((previous) =>
            previous.includes(dayValue)
                ? previous.filter((item) => item !== dayValue)
                : [...previous, dayValue]
        );
    };

    const showRecurringControls = editingId === null && isRecurring;

    return (
        <aside className="panel form-panel">

            <div className="panel-heading">
                <div>
                    <p className="eyebrow">
                        {editingId !== null
                            ? "MAKE CHANGES"
                            : "QUICK ENTRY"}
                    </p>

                    <h2>
                        {editingId !== null
                            ? "Edit Task"
                            : "Add New Task"}
                    </h2>
                </div>

                <div className="form-icon">
                    {editingId !== null ? "✎" : "+"}
                </div>
            </div>

            <form onSubmit={handleSubmit} className="todo-form">

                <label htmlFor="todo-title">
                    Task Title
                </label>

                <input
                    id="todo-title"
                    type="text"
                    placeholder="What needs to be done?"
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    required
                    maxLength={255}
                />

                <label htmlFor="todo-description">
                    Description
                </label>

                <textarea
                    id="todo-description"
                    placeholder="Add some details about your task..."
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    rows={4}
                />

                <label htmlFor="todo-priority">
                    Task Priority
                </label>

                <select
                    id="todo-priority"
                    value={priority}
                    onChange={(event) => setPriority(event.target.value)}
                >
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                </select>

                <label htmlFor="todo-category">
                    Category (Optional)
                </label>

                <select
                    id="todo-category"
                    value={category}
                    onChange={(event) => setCategory(event.target.value)}
                >
                    <option value="">No Category</option>

                    {TODO_CATEGORIES.map((item) => (
                        <option key={item.value} value={item.value}>
                            {item.label}
                        </option>
                    ))}
                </select>

                {editingId === null && setIsRecurring && (
                    <div className="recurring-toggle-box">
                        <label className="recurring-toggle-label">
                            <input
                                type="checkbox"
                                checked={isRecurring}
                                onChange={(event) => {
                                    const checked = event.target.checked;
                                    setIsRecurring(checked);
                                    if (checked) {
                                        if (setStartDate && !startDate) {
                                            setStartDate(dueDate || today);
                                        }
                                    } else if (!reminderTime) {
                                        setReminderTime("09:00");
                                    }
                                }}
                            />
                            <span>Make this a recurring schedule</span>
                        </label>
                    </div>
                )}

                {showRecurringControls ? (
                    <div className="recurring-embedded-fields">
                        <div className="recurring-inline-row">
                            <div className="recurring-inline-field">
                                <label htmlFor="todo-repeat-frequency">
                                    Repeat
                                </label>
                                <select
                                    id="todo-repeat-frequency"
                                    value={frequency}
                                    onChange={(event) =>
                                        setFrequency(event.target.value)
                                    }
                                >
                                    <option value="daily">Daily</option>
                                    <option value="weekly">Weekly</option>
                                    <option value="monthly">Monthly</option>
                                </select>
                            </div>

                            <div className="recurring-inline-field">
                                <label htmlFor="todo-repeat-interval">
                                    Interval
                                </label>
                                <input
                                    id="todo-repeat-interval"
                                    type="number"
                                    min={1}
                                    max={365}
                                    value={repeatInterval}
                                    onChange={(event) =>
                                        setRepeatInterval(event.target.value)
                                    }
                                    required
                                />
                            </div>
                        </div>

                        {frequency === "weekly" && (
                            <>
                                <label>Weekdays</label>
                                <div
                                    className="recurring-weekdays-grid"
                                    role="group"
                                    aria-label="Select weekdays"
                                >
                                    {EMBEDDED_WEEKDAYS.map((day) => {
                                        const active = daysOfWeek.includes(
                                            day.value
                                        );
                                        return (
                                            <button
                                                key={day.value}
                                                type="button"
                                                className={`recurring-weekday-button ${
                                                    active ? "active" : ""
                                                }`}
                                                aria-pressed={active}
                                                onClick={() =>
                                                    toggleWeekday(day.value)
                                                }
                                            >
                                                {day.short}
                                            </button>
                                        );
                                    })}
                                </div>
                            </>
                        )}

                        <div className="recurring-inline-row">
                            <div className="recurring-inline-field">
                                <label htmlFor="todo-recurring-start">
                                    Start Date
                                </label>
                                <input
                                    id="todo-recurring-start"
                                    type="date"
                                    value={startDate}
                                    onChange={(event) =>
                                        setStartDate(event.target.value)
                                    }
                                    required
                                />
                            </div>

                            <div className="recurring-inline-field">
                                <label htmlFor="todo-recurring-end">
                                    End Date (Optional)
                                </label>
                                <input
                                    id="todo-recurring-end"
                                    type="date"
                                    value={endDate}
                                    min={startDate || undefined}
                                    onChange={(event) =>
                                        setEndDate(event.target.value)
                                    }
                                />
                            </div>
                        </div>

                        <label htmlFor="todo-recurring-reminder">
                            Reminder Time (Optional)
                        </label>
                        <div className="recurring-reminder-row">
                            <input
                                id="todo-recurring-reminder"
                                type="time"
                                value={reminderTime}
                                onChange={(event) =>
                                    setReminderTime(event.target.value)
                                }
                            />
                            {reminderTime && (
                                <button
                                    type="button"
                                    className="recurring-clear-time"
                                    onClick={() => setReminderTime("")}
                                >
                                    Clear
                                </button>
                            )}
                        </div>
                    </div>
                ) : (
                    <>
                        <label htmlFor="todo-due-date">
                            Due Date (Optional)
                        </label>

                        <input
                            id="todo-due-date"
                            type="date"
                            value={dueDate}
                            onChange={(event) => setDueDate(event.target.value)}
                        />

                        {setEstimatedMinutes && (
                            <>
                                <label htmlFor="todo-estimated-minutes">
                                    Estimated Duration (Minutes, Optional)
                                </label>
                                <input
                                    id="todo-estimated-minutes"
                                    type="number"
                                    min={1}
                                    max={1440}
                                    placeholder="e.g. 45"
                                    value={estimatedMinutes}
                                    onChange={(event) =>
                                        setEstimatedMinutes(event.target.value)
                                    }
                                />
                            </>
                        )}

                        {dueDate && (
                            <>
                                <label htmlFor="todo-reminder-time">
                                    Reminder Time
                                </label>

                                <input
                                    id="todo-reminder-time"
                                    type="time"
                                    value={reminderTime}
                                    onChange={(event) =>
                                        setReminderTime(
                                            event.target.value || "09:00"
                                        )
                                    }
                                />

                                <p className="reminder-time-help">
                                    You'll receive a browser notification at this time
                                    on the due date while TaskFlow is open.
                                </p>
                            </>
                        )}

                        {dueDate && (
                            <p
                                className={`due-date-feedback ${
                                    dueDate === today
                                        ? "due-date-feedback-today"
                                        : dueDate < today
                                            ? "due-date-feedback-past"
                                            : "due-date-feedback-upcoming"
                                }`}
                                role="status"
                            >
                                {dueDate === today
                                    ? notificationPermission === "granted"
                                        ? `Due today. TaskFlow checks for a browser reminder at ${formatReminderTime(reminderTime)}; if that time has passed, it checks shortly after you save or reopen the app.`
                                        : "This task is due today. Enable deadline reminders to receive a browser notification."
                                    : dueDate < today
                                        ? "This date is in the past. If the task remains pending, it will be marked overdue. No deadline reminder will be sent."
                                        : notificationPermission === "granted"
                                            ? `A browser reminder is set for ${formatReminderTime(reminderTime)} on ${formatDueDate(dueDate)} while TaskFlow is open.`
                                            : "This task has a future deadline. Enable deadline reminders to receive a browser notification."}
                            </p>
                        )}
                    </>
                )}

                {!showRecurringControls && onAddPendingFiles && (
                    <TaskAttachments
                        todoId={editingId}
                        mode={editingId !== null ? "form-edit" : "form-draft"}
                        pendingFiles={pendingFiles}
                        pendingError={pendingAttachmentError}
                        uploadingPending={uploadingAttachments}
                        retryTodoId={retryTodoId}
                        retryError={retryError}
                        onAddPendingFiles={onAddPendingFiles}
                        onRemovePendingFile={onRemovePendingFile}
                        onRetryUpload={onRetryUpload}
                        onAttachmentsChanged={refreshTodos}
                    />
                )}

                <button
                    type="submit"
                    className="primary-button"
                    disabled={saving}
                >
                    {saving
                        ? "Saving..."
                        : editingId !== null
                            ? "Save Changes"
                            : showRecurringControls
                                ? "+ Create Recurring Schedule"
                                : "+ Add Task"}
                </button>

                {editingId !== null && (
                    <button
                        type="button"
                        className="cancel-button"
                        onClick={handleCancel}
                    >
                        Cancel Editing
                    </button>
                )}
            </form>

            <div className="form-tip">
                <span>✦</span>
                Keep your tasks clear and actionable.
            </div>

        </aside>
    );
}

export default TaskForm;