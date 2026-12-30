import { useEffect, useMemo, useRef, useState } from "react";
import api from "../lib/api";
import { useTodos } from "../context/TodosContext";
import "./RecurringTasks.css";

const WEEKDAY_OPTIONS = [
    { value: 1, short: "Mon", full: "Monday" },
    { value: 2, short: "Tue", full: "Tuesday" },
    { value: 3, short: "Wed", full: "Wednesday" },
    { value: 4, short: "Thu", full: "Thursday" },
    { value: 5, short: "Fri", full: "Friday" },
    { value: 6, short: "Sat", full: "Saturday" },
    { value: 0, short: "Sun", full: "Sunday" },
];

const INTERVAL_PRESETS = {
    daily: [
        { label: "Every day", value: 1 },
        { label: "Every 2 days", value: 2 },
        { label: "Every 3 days", value: 3 },
    ],
    weekly: [
        { label: "Every week", value: 1 },
        { label: "Every 2 weeks", value: 2 },
    ],
    monthly: [
        { label: "Every month", value: 1 },
        { label: "Every 2 months", value: 2 },
    ],
};

function getErrorMessage(error, fallback) {
    const validationErrors = error.response?.data?.errors;

    if (validationErrors) {
        const firstError = Object.values(validationErrors).flat()[0];
        if (firstError) return firstError;
    }

    return (
        error.response?.data?.message ||
        error.message ||
        fallback
    );
}

function getWeekdayFromDateString(dateString) {
    if (!dateString) return new Date().getDay();
    const [year, month, day] = dateString.slice(0, 10).split("-").map(Number);
    const parsed = new Date(year, month - 1, day);
    return Number.isNaN(parsed.getTime()) ? new Date().getDay() : parsed.getDay();
}

function formatRecurrenceSummary(schedule) {
    const interval = Math.max(1, Number(schedule.repeat_interval) || 1);

    if (schedule.frequency === "daily") {
        return interval === 1 ? "Every day" : `Every ${interval} days`;
    }

    if (schedule.frequency === "weekly") {
        const selectedDays = Array.isArray(schedule.days_of_week)
            ? schedule.days_of_week.map(Number)
            : [];

        const orderedLabels = WEEKDAY_OPTIONS
            .filter((day) => selectedDays.includes(day.value))
            .map((day) => day.short);

        const weekPart = interval === 1 ? "Every week" : `Every ${interval} weeks`;
        return orderedLabels.length > 0
            ? `${weekPart} · ${orderedLabels.join(", ")}`
            : weekPart;
    }

    if (schedule.frequency === "monthly") {
        const dayNumber = schedule.start_date
            ? Number(String(schedule.start_date).slice(8, 10))
            : null;
        const monthPart = interval === 1 ? "Every month" : `Every ${interval} months`;
        return dayNumber ? `${monthPart} · Day ${dayNumber}` : monthPart;
    }

    return schedule.frequency;
}

export default function RecurringTasks({
    today,
    TODO_CATEGORIES,
    formatDueDate,
    formatReminderTime,
    formatCategory,
    navigateTo,
}) {
    const { refreshTodos } = useTodos();

    const [schedules, setSchedules] = useState([]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [togglingId, setTogglingId] = useState(null);
    const [deletingId, setDeletingId] = useState(null);
    const [statusFilter, setStatusFilter] = useState("all");
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const inFlightCreateRef = useRef(false);
    const inFlightToggleRef = useRef(new Set());
    const inFlightDeleteRef = useRef(new Set());

    // Form state
    const [title, setTitle] = useState("");
    const [description, setDescription] = useState("");
    const [priority, setPriority] = useState("medium");
    const [category, setCategory] = useState("");
    const [reminderTime, setReminderTime] = useState("");
    const [frequency, setFrequency] = useState("weekly");
    const [repeatInterval, setRepeatInterval] = useState(1);
    const [daysOfWeek, setDaysOfWeek] = useState(() => [
        getWeekdayFromDateString(today),
    ]);
    const [startDate, setStartDate] = useState(today);
    const [endDate, setEndDate] = useState("");

    useEffect(() => {
        let isActive = true;

        async function loadSchedules() {
            setLoading(true);
            try {
                const response = await api.get("/api/recurring-tasks");
                if (isActive) {
                    const list = Array.isArray(response.data?.recurring_tasks)
                        ? response.data.recurring_tasks
                        : [];
                    setSchedules(list);
                    setError("");
                }
            } catch (err) {
                if (isActive) {
                    setError(
                        getErrorMessage(
                            err,
                            "Unable to load recurring schedules."
                        )
                    );
                }
            } finally {
                if (isActive) {
                    setLoading(false);
                }
            }
        }

        loadSchedules();

        return () => {
            isActive = false;
        };
    }, []);

    const activeCount = useMemo(
        () => schedules.filter((item) => item.is_active).length,
        [schedules]
    );
    const pausedCount = schedules.length - activeCount;

    const filteredSchedules = useMemo(() => {
        if (statusFilter === "active") {
            return schedules.filter((item) => item.is_active);
        }
        if (statusFilter === "paused") {
            return schedules.filter((item) => !item.is_active);
        }
        return schedules;
    }, [schedules, statusFilter]);

    const resetForm = () => {
        setTitle("");
        setDescription("");
        setPriority("medium");
        setCategory("");
        setReminderTime("");
        setFrequency("weekly");
        setRepeatInterval(1);
        setDaysOfWeek([getWeekdayFromDateString(today)]);
        setStartDate(today);
        setEndDate("");
    };

    const handleToggleWeekday = (dayValue) => {
        setDaysOfWeek((previous) =>
            previous.includes(dayValue)
                ? previous.filter((item) => item !== dayValue)
                : [...previous, dayValue]
        );
    };

    const handleFrequencyChange = (nextFrequency) => {
        setFrequency(nextFrequency);
        setRepeatInterval(1);
        if (nextFrequency === "weekly" && daysOfWeek.length === 0) {
            setDaysOfWeek([getWeekdayFromDateString(startDate || today)]);
        }
    };

    const handleCreateSchedule = async (event) => {
        event.preventDefault();
        if (inFlightCreateRef.current || saving) return;

        setError("");
        setNotice("");

        const trimmedTitle = title.trim();
        if (!trimmedTitle) {
            setError("Please enter a task title.");
            return;
        }

        const parsedInterval = Number(repeatInterval);
        if (!Number.isInteger(parsedInterval) || parsedInterval < 1 || parsedInterval > 365) {
            setError("Repeat interval must be a whole number between 1 and 365.");
            return;
        }

        if (frequency === "weekly" && daysOfWeek.length === 0) {
            setError("Please select at least one weekday for a weekly schedule.");
            return;
        }

        if (!startDate) {
            setError("Please select a start date.");
            return;
        }

        if (endDate && endDate < startDate) {
            setError("End date must be on or after the start date.");
            return;
        }

        inFlightCreateRef.current = true;
        setSaving(true);

        try {
            const payload = {
                title: trimmedTitle,
                description: description.trim() || null,
                priority,
                category: category || null,
                reminder_time: reminderTime || null,
                frequency,
                repeat_interval: parsedInterval,
                days_of_week: frequency === "weekly" ? daysOfWeek : null,
                start_date: startDate,
                end_date: endDate || null,
            };

            const response = await api.post("/api/recurring-tasks", payload);
            const created = response.data.recurring_task;
            const generatedCount = Number(response.data.generated_count) || 0;

            setSchedules((previous) => [created, ...previous]);
            resetForm();

            if (generatedCount > 0) {
                await refreshTodos();
                setNotice(
                    `Recurring schedule created and ${generatedCount} task due today was added to your task list.`
                );
            } else {
                setNotice("Recurring schedule created successfully.");
            }
        } catch (err) {
            setError(
                getErrorMessage(err, "Unable to create recurring schedule.")
            );
        } finally {
            inFlightCreateRef.current = false;
            setSaving(false);
        }
    };

    const handleToggleStatus = async (schedule) => {
        if (inFlightToggleRef.current.has(schedule.id) || togglingId === schedule.id) return;

        inFlightToggleRef.current.add(schedule.id);
        setTogglingId(schedule.id);
        setError("");
        setNotice("");

        try {
            const nextStatus = !schedule.is_active;
            const response = await api.patch(
                `/api/recurring-tasks/${schedule.id}/status`,
                { is_active: nextStatus }
            );

            const updated = response.data.recurring_task;
            const generatedCount = Number(response.data.generated_count) || 0;

            setSchedules((previous) =>
                previous.map((item) =>
                    item.id === schedule.id ? updated : item
                )
            );

            if (generatedCount > 0) {
                await refreshTodos();
            }

            setNotice(
                response.data.message ||
                    (nextStatus
                        ? "Recurring schedule resumed."
                        : "Recurring schedule paused.")
            );
        } catch (err) {
            setError(
                getErrorMessage(err, "Unable to update schedule status.")
            );
        } finally {
            inFlightToggleRef.current.delete(schedule.id);
            setTogglingId((prev) => (prev === schedule.id ? null : prev));
        }
    };

    const handleDeleteSchedule = async (schedule) => {
        if (inFlightDeleteRef.current.has(schedule.id) || deletingId === schedule.id) return;

        const confirmed = window.confirm(
            `Delete the recurring schedule "${schedule.title}"? Previously generated tasks and their completion history will be preserved.`
        );

        if (!confirmed) return;

        inFlightDeleteRef.current.add(schedule.id);
        setDeletingId(schedule.id);
        setError("");
        setNotice("");

        try {
            await api.delete(`/api/recurring-tasks/${schedule.id}`);
            setSchedules((previous) =>
                previous.filter((item) => item.id !== schedule.id)
            );
            setNotice(
                "Recurring schedule deleted. Existing generated tasks were preserved."
            );
        } catch (err) {
            setError(
                getErrorMessage(err, "Unable to delete recurring schedule.")
            );
        } finally {
            inFlightDeleteRef.current.delete(schedule.id);
            setDeletingId((prev) => (prev === schedule.id ? null : prev));
        }
    };

    const presets = INTERVAL_PRESETS[frequency] || [];
    const intervalUnit =
        frequency === "daily"
            ? Number(repeatInterval) === 1
                ? "day"
                : "days"
            : frequency === "weekly"
                ? Number(repeatInterval) === 1
                    ? "week"
                    : "weeks"
                : Number(repeatInterval) === 1
                    ? "month"
                    : "months";

    return (
        <main className="page-container">
            <section className="hero-section">
                <div>
                    <p className="eyebrow">AUTOMATED ROUTINES</p>
                    <h1>
                        Recurring <span>Tasks</span>
                    </h1>
                    <p className="hero-description">
                        Set up schedules that automatically create independent
                        tasks on your chosen days without resetting past history.
                    </p>
                </div>

                <button
                    type="button"
                    className="dashboard-button"
                    onClick={() => navigateTo("/", true)}
                >
                    Back to Dashboard
                </button>
            </section>

            {/* Summary cards */}
            <section className="stats-grid">
                <div className="stat-card">
                    <div className="stat-icon icon-blue">↻</div>
                    <div>
                        <p>Total Schedules</p>
                        <h2>{schedules.length}</h2>
                    </div>
                </div>

                <div className="stat-card">
                    <div className="stat-icon icon-green">▶</div>
                    <div>
                        <p>Active</p>
                        <h2>{activeCount}</h2>
                    </div>
                </div>

                <div className="stat-card">
                    <div className="stat-icon icon-orange">⏸</div>
                    <div>
                        <p>Paused / Ended</p>
                        <h2>{pausedCount}</h2>
                    </div>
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

            <section className="workspace-grid">
                {/* Create Recurring Schedule Form */}
                <aside className="panel form-panel">
                    <div className="panel-heading">
                        <div>
                            <p className="eyebrow">NEW SCHEDULE</p>
                            <h2>Create Recurring Task</h2>
                        </div>
                        <div className="form-icon">↻</div>
                    </div>

                    <form onSubmit={handleCreateSchedule} className="todo-form">
                        <label htmlFor="recurring-title">Task Title</label>
                        <input
                            id="recurring-title"
                            type="text"
                            placeholder="e.g., Go to Gym"
                            value={title}
                            onChange={(event) => setTitle(event.target.value)}
                            required
                            maxLength={255}
                        />

                        <label htmlFor="recurring-description">
                            Description (Optional)
                        </label>
                        <textarea
                            id="recurring-description"
                            placeholder="Add details for each generated task..."
                            value={description}
                            onChange={(event) =>
                                setDescription(event.target.value)
                            }
                            rows={3}
                        />

                        <div className="recurring-inline-row">
                            <div className="recurring-inline-field">
                                <label htmlFor="recurring-priority">
                                    Priority
                                </label>
                                <select
                                    id="recurring-priority"
                                    value={priority}
                                    onChange={(event) =>
                                        setPriority(event.target.value)
                                    }
                                >
                                    <option value="high">High</option>
                                    <option value="medium">Medium</option>
                                    <option value="low">Low</option>
                                </select>
                            </div>

                            <div className="recurring-inline-field">
                                <label htmlFor="recurring-category">
                                    Category
                                </label>
                                <select
                                    id="recurring-category"
                                    value={category}
                                    onChange={(event) =>
                                        setCategory(event.target.value)
                                    }
                                >
                                    <option value="">No Category</option>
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
                        </div>

                        <label htmlFor="recurring-reminder-time">
                            Reminder Time (Optional)
                        </label>
                        <div className="recurring-reminder-row">
                            <input
                                id="recurring-reminder-time"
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

                        <label htmlFor="recurring-frequency">Repeat</label>
                        <select
                            id="recurring-frequency"
                            value={frequency}
                            onChange={(event) =>
                                handleFrequencyChange(event.target.value)
                            }
                        >
                            <option value="daily">Daily</option>
                            <option value="weekly">Weekly</option>
                            <option value="monthly">Monthly</option>
                        </select>

                        <label htmlFor="recurring-interval">
                            Repeat Every ({intervalUnit})
                        </label>
                        <div className="recurring-presets">
                            {presets.map((preset) => (
                                <button
                                    key={preset.value}
                                    type="button"
                                    className={`recurring-chip ${
                                        Number(repeatInterval) === preset.value
                                            ? "active"
                                            : ""
                                    }`}
                                    onClick={() =>
                                        setRepeatInterval(preset.value)
                                    }
                                >
                                    {preset.label}
                                </button>
                            ))}
                        </div>
                        <input
                            id="recurring-interval"
                            type="number"
                            min={1}
                            max={365}
                            value={repeatInterval}
                            onChange={(event) =>
                                setRepeatInterval(event.target.value)
                            }
                            aria-label="Custom repeat interval"
                            required
                        />

                        {frequency === "weekly" && (
                            <>
                                <label>Repeat On Weekdays</label>
                                <div
                                    className="recurring-weekdays-grid"
                                    role="group"
                                    aria-label="Select weekdays"
                                >
                                    {WEEKDAY_OPTIONS.map((day) => {
                                        const isSelected =
                                            daysOfWeek.includes(day.value);
                                        return (
                                            <button
                                                key={day.value}
                                                type="button"
                                                className={`recurring-weekday-button ${
                                                    isSelected ? "active" : ""
                                                }`}
                                                aria-pressed={isSelected}
                                                title={day.full}
                                                onClick={() =>
                                                    handleToggleWeekday(
                                                        day.value
                                                    )
                                                }
                                            >
                                                {day.short}
                                            </button>
                                        );
                                    })}
                                </div>
                            </>
                        )}

                        {frequency === "monthly" && (
                            <p className="recurring-helper-text">
                                Repeats on day{" "}
                                {startDate
                                    ? Number(startDate.slice(8, 10))
                                    : 1}{" "}
                                of the month. Schedules anchored on the 29th,
                                30th, or 31st automatically use the last day of
                                shorter months.
                            </p>
                        )}

                        <div className="recurring-inline-row">
                            <div className="recurring-inline-field">
                                <label htmlFor="recurring-start-date">
                                    Start Date
                                </label>
                                <input
                                    id="recurring-start-date"
                                    type="date"
                                    value={startDate}
                                    onChange={(event) =>
                                        setStartDate(event.target.value)
                                    }
                                    required
                                />
                            </div>

                            <div className="recurring-inline-field">
                                <label htmlFor="recurring-end-date">
                                    End Date (Optional)
                                </label>
                                <input
                                    id="recurring-end-date"
                                    type="date"
                                    value={endDate}
                                    min={startDate || undefined}
                                    onChange={(event) =>
                                        setEndDate(event.target.value)
                                    }
                                />
                            </div>
                        </div>

                        <button
                            type="submit"
                            className="primary-button"
                            disabled={saving}
                        >
                            {saving
                                ? "Creating Schedule..."
                                : "+ Create Recurring Schedule"}
                        </button>
                    </form>

                    <div className="form-tip">
                        <span>✦</span>
                        Each scheduled date generates its own independent task
                        so completing one day never completes future days.
                    </div>
                </aside>

                {/* Recurring Schedules List */}
                <section className="panel tasks-panel">
                    <div className="tasks-heading">
                        <div>
                            <p className="eyebrow">MANAGE SCHEDULES</p>
                            <h2>Your Recurring Schedules</h2>
                        </div>
                        <span className="task-total">
                            {filteredSchedules.length} shown / {schedules.length}{" "}
                            total
                        </span>
                    </div>

                    <div className="filter-tabs">
                        <button
                            type="button"
                            className={`filter-button ${
                                statusFilter === "all" ? "active-filter" : ""
                            }`}
                            onClick={() => setStatusFilter("all")}
                        >
                            All <span>{schedules.length}</span>
                        </button>
                        <button
                            type="button"
                            className={`filter-button ${
                                statusFilter === "active" ? "active-filter" : ""
                            }`}
                            onClick={() => setStatusFilter("active")}
                        >
                            Active <span>{activeCount}</span>
                        </button>
                        <button
                            type="button"
                            className={`filter-button ${
                                statusFilter === "paused" ? "active-filter" : ""
                            }`}
                            onClick={() => setStatusFilter("paused")}
                        >
                            Paused <span>{pausedCount}</span>
                        </button>
                    </div>

                    {loading ? (
                        <div className="empty-state">
                            <div className="loader"></div>
                            <p>Loading recurring schedules...</p>
                        </div>
                    ) : filteredSchedules.length === 0 ? (
                        <div className="empty-state">
                            <div className="empty-icon">↻</div>
                            <h3>
                                {schedules.length === 0
                                    ? "No recurring schedules yet"
                                    : "No schedules match this filter"}
                            </h3>
                            <p>
                                {schedules.length === 0
                                    ? "Create a daily, weekly, or monthly schedule on the left to automate repeating tasks."
                                    : "Try switching the status filter above."}
                            </p>
                        </div>
                    ) : (
                        <div className="todo-list">
                            {filteredSchedules.map((schedule) => (
                                <article
                                    key={schedule.id}
                                    className="todo-card recurring-schedule-card"
                                >
                                    <div className="todo-card-content">
                                        <div className="todo-title-row">
                                            <h3>{schedule.title}</h3>

                                            <span
                                                className={`status-badge ${
                                                    schedule.is_active
                                                        ? "recurring-status-active"
                                                        : "recurring-status-paused"
                                                }`}
                                            >
                                                {schedule.is_active
                                                    ? "● Active"
                                                    : "❚❚ Paused"}
                                            </span>

                                            <span
                                                className={`priority-badge priority-${
                                                    schedule.priority || "medium"
                                                }`}
                                            >
                                                {(
                                                    schedule.priority ||
                                                    "medium"
                                                ).toUpperCase()}
                                            </span>

                                            {schedule.category && (
                                                <span
                                                    className={`todo-category-badge category-${schedule.category}`}
                                                >
                                                    {formatCategory(
                                                        schedule.category
                                                    )}
                                                </span>
                                            )}

                                            <span className="recurring-pattern-badge">
                                                ↻{" "}
                                                {formatRecurrenceSummary(
                                                    schedule
                                                )}
                                            </span>
                                        </div>

                                        <p className="todo-description">
                                            {schedule.description ||
                                                "No description added."}
                                        </p>

                                        <div className="recurring-meta-grid">
                                            <span>
                                                <strong>Next occurrence:</strong>{" "}
                                                <span className="recurring-next-date">
                                                    {schedule.next_occurrence_date
                                                        ? formatDueDate(
                                                              schedule.next_occurrence_date
                                                          )
                                                        : schedule.is_active
                                                            ? "Pending"
                                                            : "Paused / Completed"}
                                                </span>
                                            </span>

                                            <span>
                                                <strong>Start:</strong>{" "}
                                                {formatDueDate(
                                                    schedule.start_date
                                                )}
                                            </span>

                                            <span>
                                                <strong>End:</strong>{" "}
                                                {schedule.end_date
                                                    ? formatDueDate(
                                                          schedule.end_date
                                                      )
                                                    : "No end date"}
                                            </span>

                                            {schedule.reminder_time && (
                                                <span>
                                                    <strong>Reminder:</strong>{" "}
                                                    {formatReminderTime(
                                                        schedule.reminder_time
                                                    )}
                                                </span>
                                            )}

                                            {typeof schedule.todos_count ===
                                                "number" && (
                                                <span>
                                                    <strong>Generated:</strong>{" "}
                                                    {schedule.todos_count}{" "}
                                                    {schedule.todos_count === 1
                                                        ? "task"
                                                        : "tasks"}
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    <div className="todo-actions">
                                        <button
                                            type="button"
                                            className={`action-button ${
                                                schedule.is_active
                                                    ? "edit-button"
                                                    : "complete-button"
                                            }`}
                                            onClick={() =>
                                                handleToggleStatus(schedule)
                                            }
                                            disabled={
                                                togglingId === schedule.id ||
                                                deletingId === schedule.id
                                            }
                                        >
                                            {togglingId === schedule.id
                                                ? "Updating..."
                                                : schedule.is_active
                                                    ? "Pause"
                                                    : "Resume"}
                                        </button>

                                        <button
                                            type="button"
                                            className="action-button delete-button"
                                            onClick={() =>
                                                handleDeleteSchedule(schedule)
                                            }
                                            disabled={
                                                deletingId === schedule.id ||
                                                togglingId === schedule.id
                                            }
                                        >
                                            {deletingId === schedule.id
                                                ? "Deleting..."
                                                : "Delete"}
                                        </button>
                                    </div>
                                </article>
                            ))}
                        </div>
                    )}
                </section>
            </section>
        </main>
    );
}
