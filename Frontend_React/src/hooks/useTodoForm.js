
import { useRef, useState } from "react";
import api from "../lib/api";
import { useTodos } from "../context/TodosContext";
import { validateAttachmentFiles } from "../components/TaskAttachments";

function getLocalDateString() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function getErrorMessage(error, fallback) {
    const validationErrors = error.response?.data?.errors;

    if (validationErrors) {
        const firstError = Object.values(validationErrors).flat()[0];
        if (firstError) return firstError;
    }

    return error.response?.data?.message || error.message || fallback;
}

export default function useTodoForm() {
    const {
        createTodo,
        updateTodo,
        refreshTodos,
        saving,
        setError,
        setNotice,
    } = useTodos();

    // Form states
    const [title, setTitle] = useState("");
    const [description, setDescription] = useState("");
    const [dueDate, setDueDate] = useState("");
    const [reminderTime, setReminderTime] = useState("09:00");
    const [category, setCategory] = useState("");
    const [priority, setPriority] = useState("medium");
    const [estimatedMinutes, setEstimatedMinutes] = useState("");
    const [editingId, setEditingId] = useState(null);

    // Attachment form states (pending files staged before create/save)
    const [pendingFiles, setPendingFiles] = useState([]);
    const [pendingAttachmentError, setPendingAttachmentError] = useState("");
    const [uploadingAttachments, setUploadingAttachments] = useState(false);
    const [retryTodoId, setRetryTodoId] = useState(null);
    const [retryError, setRetryError] = useState("");

    // Optional recurring schedule states (disabled by default)
    const [isRecurring, setIsRecurring] = useState(false);
    const [frequency, setFrequency] = useState("weekly");
    const [repeatInterval, setRepeatInterval] = useState(1);
    const [daysOfWeek, setDaysOfWeek] = useState(() => [new Date().getDay()]);
    const [startDate, setStartDate] = useState(getLocalDateString);
    const [endDate, setEndDate] = useState("");
    const [recurringSaving, setRecurringSaving] = useState(false);
    const inFlightSubmitRef = useRef(false);
    const inFlightRetryRef = useRef(false);

    // Reset form fields
    const resetForm = () => {
        setTitle("");
        setDescription("");
        setDueDate("");
        setReminderTime("09:00");
        setCategory("");
        setPriority("medium");
        setEstimatedMinutes("");
        setEditingId(null);
        setIsRecurring(false);
        setFrequency("weekly");
        setRepeatInterval(1);
        setDaysOfWeek([new Date().getDay()]);
        setStartDate(getLocalDateString());
        setEndDate("");
        setPendingFiles([]);
        setPendingAttachmentError("");
        setRetryTodoId(null);
        setRetryError("");
    };

    const handleAddPendingFiles = (fileList) => {
        const { valid, errors } = validateAttachmentFiles(fileList);
        if (valid.length > 0) {
            setPendingFiles((prev) => [...prev, ...valid]);
        }
        if (errors.length > 0) {
            setPendingAttachmentError(errors[0]);
            return;
        }
        setPendingAttachmentError("");
    };

    const handleRemovePendingFile = (indexToRemove) => {
        setPendingFiles((prev) => prev.filter((_, idx) => idx !== indexToRemove));
        setPendingAttachmentError("");
    };

    const uploadPendingFilesForTodo = async (todoId, filesToUpload) => {
        if (!todoId || filesToUpload.length === 0) return { ok: true };

        const formData = new FormData();
        filesToUpload.forEach((file) => {
            formData.append("files[]", file);
        });

        setUploadingAttachments(true);
        try {
            await api.post(`/api/todos/${todoId}/attachments`, formData, {
                headers: { "Content-Type": "multipart/form-data" },
            });
            await refreshTodos();
            return { ok: true };
        } catch (err) {
            return {
                ok: false,
                message: getErrorMessage(
                    err,
                    "Failed to upload one or more attachments."
                ),
            };
        } finally {
            setUploadingAttachments(false);
        }
    };

    const handleRetryPendingAttachments = async () => {
        if (
            inFlightRetryRef.current ||
            !retryTodoId ||
            pendingFiles.length === 0 ||
            uploadingAttachments
        ) {
            return false;
        }

        inFlightRetryRef.current = true;
        setError("");
        setRetryError("");
        try {
            const result = await uploadPendingFilesForTodo(retryTodoId, pendingFiles);
            if (result.ok) {
                resetForm();
                setNotice("Attachments uploaded successfully.");
                return true;
            }
            setRetryError(result.message);
            setError(`Attachments could not be uploaded: ${result.message}`);
            return false;
        } finally {
            inFlightRetryRef.current = false;
        }
    };

    // Prepare form for creating a task pre-filled with a calendar date
    const prepareCreateForDate = (dateString) => {
        resetForm();
        const safeDate = dateString || getLocalDateString();
        setDueDate(safeDate);
        setStartDate(safeDate);
        setError("");
        setNotice("");
    };

    // Create or update task (or create recurring schedule if toggled)
    const handleSubmit = async (event) => {
        event.preventDefault();
        if (
            inFlightSubmitRef.current ||
            saving ||
            recurringSaving ||
            uploadingAttachments
        ) {
            return false;
        }

        inFlightSubmitRef.current = true;
        try {
            const isEditing = editingId !== null;

            if (!isEditing && isRecurring) {
                const trimmedTitle = title.trim();
                if (!trimmedTitle) {
                    setError("Please enter a task title.");
                    return false;
                }

                const parsedInterval = Number(repeatInterval);
                if (!Number.isInteger(parsedInterval) || parsedInterval < 1 || parsedInterval > 365) {
                    setError("Repeat interval must be a whole number between 1 and 365.");
                    return false;
                }

                if (frequency === "weekly" && daysOfWeek.length === 0) {
                    setError("Please select at least one weekday for a weekly schedule.");
                    return false;
                }

                const effectiveStartDate = startDate || dueDate || getLocalDateString();
                if (endDate && endDate < effectiveStartDate) {
                    setError("End date must be on or after the start date.");
                    return false;
                }

                setRecurringSaving(true);
                setError("");
                setNotice("");

                try {
                    const response = await api.post("/api/recurring-tasks", {
                        title: trimmedTitle,
                        description: description.trim() || null,
                        priority,
                        category: category || null,
                        reminder_time: reminderTime || null,
                        frequency,
                        repeat_interval: parsedInterval,
                        days_of_week: frequency === "weekly" ? daysOfWeek : null,
                        start_date: effectiveStartDate,
                        end_date: endDate || null,
                    });

                    const generatedCount = Number(response.data?.generated_count) || 0;
                    if (generatedCount > 0) {
                        await refreshTodos();
                    }

                    resetForm();
                    setNotice(
                        generatedCount > 0
                            ? "Recurring schedule created and today's task was added."
                            : "Recurring schedule created successfully."
                    );
                    return true;
                } catch (err) {
                    setError(
                        getErrorMessage(err, "Unable to create recurring schedule.")
                    );
                    return false;
                } finally {
                    setRecurringSaving(false);
                }
            }

            const trimmedEstimated = String(estimatedMinutes ?? "").trim();
            let parsedEstimatedMinutes = null;
            if (trimmedEstimated !== "") {
                const numericEstimated = Number(trimmedEstimated);
                if (!Number.isInteger(numericEstimated) || numericEstimated < 1 || numericEstimated > 1440) {
                    setError("Estimated duration must be a whole number between 1 and 1440 minutes.");
                    return false;
                }
                parsedEstimatedMinutes = numericEstimated;
            }

            const payload = {
                title: title.trim(),
                description: description.trim(),
                priority,
                category: category || null,
                due_date: dueDate || null,
                reminder_time: dueDate ? reminderTime : null,
                estimated_minutes: parsedEstimatedMinutes,
            };

            if (!payload.title) {
                setError("Please enter a task title.");
                return false;
            }

            if (isEditing) {
                const success = await updateTodo(editingId, payload);
                if (!success) return false;

                if (pendingFiles.length > 0) {
                    const uploadResult = await uploadPendingFilesForTodo(
                        editingId,
                        pendingFiles
                    );
                    if (!uploadResult.ok) {
                        setRetryTodoId(editingId);
                        setRetryError(
                            "Task updated, but new attachments could not be uploaded. Existing attachments are safe. Click Retry Upload."
                        );
                        setError(
                            `Task updated, but new attachments failed to upload: ${uploadResult.message}`
                        );
                        return false;
                    }
                }

                resetForm();
                return true;
            }

            const createdTodo = await createTodo(payload);
            if (!createdTodo) return false;

            if (pendingFiles.length > 0) {
                const uploadResult = await uploadPendingFilesForTodo(
                    createdTodo.id,
                    pendingFiles
                );
                if (!uploadResult.ok) {
                    // Transition to edit mode and keep retryTodoId so re-submitting updates instead of duplicating the task
                    setEditingId(createdTodo.id);
                    setRetryTodoId(createdTodo.id);
                    setRetryError(
                        "Task created, but attachments failed to upload. Retry below without creating a duplicate task."
                    );
                    setError(
                        `Task "${createdTodo.title}" was created, but attachments failed: ${uploadResult.message}`
                    );
                    setNotice("");
                    return false;
                }
            }

            resetForm();
            return true;
        } finally {
            inFlightSubmitRef.current = false;
        }
    };

    // Load task data into form for editing
    const handleEdit = (todo, { scrollToTop = true } = {}) => {
        setEditingId(todo.id);
        setIsRecurring(false);

        setTitle(todo.title);
        setDescription(todo.description || "");
        setDueDate(todo.due_date || "");
        setReminderTime(
            String(todo.reminder_time || "09:00").slice(0, 5)
        );
        setCategory(todo.category || "");
        setPriority(todo.priority || "medium");
        setEstimatedMinutes(
            todo.estimated_minutes !== null && todo.estimated_minutes !== undefined
                ? String(todo.estimated_minutes)
                : ""
        );
        setPendingFiles([]);
        setPendingAttachmentError("");
        setRetryTodoId(null);
        setRetryError("");

        setError("");
        setNotice("");

        if (scrollToTop) {
            window.scrollTo({
                top: 0,
                behavior: "smooth",
            });
        }
    };

    // Cancel editing
    const handleCancel = () => {
        resetForm();
        setError("");
        setNotice("");
    };

    return {
        title,
        setTitle,
        description,
        setDescription,
        dueDate,
        setDueDate,
        reminderTime,
        setReminderTime,
        category,
        setCategory,
        priority,
        setPriority,
        estimatedMinutes,
        setEstimatedMinutes,
        editingId,
        saving: saving || recurringSaving || uploadingAttachments,
        pendingFiles,
        pendingAttachmentError,
        uploadingAttachments,
        retryTodoId,
        retryError,
        handleAddPendingFiles,
        handleRemovePendingFile,
        handleRetryPendingAttachments,
        isRecurring,
        setIsRecurring,
        frequency,
        setFrequency,
        repeatInterval,
        setRepeatInterval,
        daysOfWeek,
        setDaysOfWeek,
        startDate,
        setStartDate,
        endDate,
        setEndDate,
        resetForm,
        prepareCreateForDate,
        handleSubmit,
        handleEdit,
        handleCancel,
    };
}
