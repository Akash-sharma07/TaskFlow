import {
    createContext,
    useContext,
    useEffect,
    useState,
    useCallback,
    useRef,
} from "react";

import { useAuth } from "./AuthContext";
import { useNotifications } from "./NotificationContext";
import api from "../lib/api";

const TodosContext = createContext(null);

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

function preserveSubtaskCounts(updatedTodo, previousTodo) {
    return {
        ...updatedTodo,
        subtasks_count:
            updatedTodo.subtasks_count ?? previousTodo.subtasks_count ?? 0,
        completed_subtasks_count:
            updatedTodo.completed_subtasks_count ??
            previousTodo.completed_subtasks_count ??
            0,
        attachments_count:
            updatedTodo.attachments_count ??
            previousTodo.attachments_count ??
            0,
    };
}

export function TodosProvider({ children }) {
    const { user, authLoading } = useAuth();
    const { refreshUnreadCount } = useNotifications();
    const [saving, setSaving] = useState(false);
    const [todos, setTodos] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [deletingId, setDeletingId] = useState(null);
    const [updatingId, setUpdatingId] = useState(null);
    const [bulkLoading, setBulkLoading] = useState(false);
    const [trashCount, setTrashCount] = useState(0);
    const inFlightDeleteRef = useRef(new Set());
    const inFlightUpdateRef = useRef(new Set());
    const inFlightCreateRef = useRef(false);
    const inFlightBulkRef = useRef(false);
    const userId = user?.id ?? null;

    // Fetch tasks after authentication
    useEffect(() => {
        if (authLoading) return;

        if (!userId) {
            setTodos([]);
            setTrashCount(0);
            setLoading(false);
            setError("");
            setNotice("");
            return;
        }

        let isActive = true;

        async function fetchTodos() {
            setLoading(true);

            try {
                const [todosResponse, trashCountResponse] = await Promise.all([
                    api.get("/api/todos"),
                    api.get("/api/trash/count").catch(() => null),
                ]);

                if (isActive) {
                    setTodos(
                        Array.isArray(todosResponse.data)
                            ? todosResponse.data
                            : []
                    );
                    if (trashCountResponse?.data?.trash_count !== undefined) {
                        setTrashCount(Number(trashCountResponse.data.trash_count) || 0);
                    }

                    setError("");
                }
            } catch (err) {
                if (isActive) {
                    setError(
                        getErrorMessage(err, "Unable to fetch Todos.")
                    );
                }
            } finally {
                if (isActive) {
                    setLoading(false);
                }
            }
        }

        fetchTodos();

        return () => {
            isActive = false;
        };
    }, [userId, authLoading]);

// Refresh tasks from Laravel
const refreshTodos = useCallback(async ({ preserveError = false } = {}) => {
    try {
        const response = await api.get("/api/todos");

        setTodos(
            Array.isArray(response.data)
                ? response.data
                : []
        );

        if (!preserveError) {
            setError("");
        }
        return true;

    } catch (err) {
        setError(
            getErrorMessage(err, "Unable to refresh tasks.")
        );

        return false;
    }
}, []);

    // Create a new task
const createTodo = async (payload) => {
    if (inFlightCreateRef.current) return null;
    inFlightCreateRef.current = true;
    setSaving(true);
    setError("");
    setNotice("");

    try {
        const response = await api.post("/api/todos", payload);
        const todo = response.data.todo;

        setTodos((previousTodos) => [
            {
                ...todo,
                subtasks_count: todo.subtasks_count ?? 0,
                completed_subtasks_count:
                    todo.completed_subtasks_count ?? 0,
                attachments_count: todo.attachments_count ?? 0,
            },
            ...previousTodos,
        ]);

        setNotice("New Todo added successfully.");
        refreshUnreadCount();
        return todo;
    } catch (err) {
        setError(getErrorMessage(err, "Unable to save Todo."));
        return null;
    } finally {
        inFlightCreateRef.current = false;
        setSaving(false);
    }
};

// Update an existing task
const updateTodo = async (id, payload) => {
    setSaving(true);
    setError("");
    setNotice("");

    try {
        const response = await api.put(`/api/todos/${id}`, payload);
        const updatedTodo = response.data.todo;

        setTodos((previousTodos) =>
            previousTodos.map((todo) =>
                todo.id === id
                    ? preserveSubtaskCounts(updatedTodo, todo)
                    : todo
            )
        );

        setNotice("Todo updated successfully.");
        refreshUnreadCount();
        return true;
    } catch (err) {
        setError(getErrorMessage(err, "Unable to save Todo."));
        return false;
    } finally {
        setSaving(false);
    }
};

const refreshTrashCount = useCallback(async () => {
    try {
        const response = await api.get("/api/trash/count");
        setTrashCount(Number(response.data?.trash_count) || 0);
        return true;
    } catch {
        return false;
    }
}, []);

const prependRestoredTodo = useCallback((restoredTodo) => {
    if (!restoredTodo?.id) return;
    setTodos((previousTodos) => {
        const filtered = previousTodos.filter((t) => t.id !== restoredTodo.id);
        return [restoredTodo, ...filtered];
    });
    refreshUnreadCount();
}, [refreshUnreadCount]);

// Delete a task (moves to Trash via SoftDeletes)
const deleteTodo = async (id) => {
    if (inFlightDeleteRef.current.has(id)) return false;
    inFlightDeleteRef.current.add(id);
    setDeletingId(id);
    setError("");
    setNotice("");

    try {
        await api.delete(`/api/todos/${id}`);

        setTodos((previousTodos) =>
            previousTodos.filter((todo) => todo.id !== id)
        );
        setTrashCount((prev) => prev + 1);

        setNotice("Todo moved to Trash.");
        return true;
    } catch (err) {
        setError(getErrorMessage(err, "Unable to delete Todo."));
        return false;
    } finally {
        inFlightDeleteRef.current.delete(id);
        setDeletingId((prev) => (prev === id ? null : prev));
    }
};

// Toggle task completion
const toggleTodoComplete = async (todo) => {
    if (!todo?.id || inFlightUpdateRef.current.has(todo.id)) return false;
    inFlightUpdateRef.current.add(todo.id);
    setUpdatingId(todo.id);
    setError("");
    setNotice("");

    try {
        const response = await api.put(
            `/api/todos/${todo.id}`,
            {
                title: todo.title,
                description: todo.description || "",
                is_completed: !todo.is_completed,
            }
        );

        const updatedTodo = response.data.todo;

        setTodos((previousTodos) =>
            previousTodos.map((item) =>
                item.id === todo.id
                    ? preserveSubtaskCounts(updatedTodo, item)
                    : item
            )
        );

        setNotice(
            updatedTodo.is_completed
                ? "Task marked as completed."
                : "Task moved back to pending."
        );

        if (updatedTodo.is_completed) {
            refreshUnreadCount();
        }

        return true;
    } catch (err) {
        setError(
            getErrorMessage(err, "Unable to update task status.")
        );
        return false;
    } finally {
        inFlightUpdateRef.current.delete(todo.id);
        setUpdatingId((prev) => (prev === todo.id ? null : prev));
    }
};

// Mark multiple tasks as completed
const bulkCompleteTodos = async (selectedIds) => {
    if (
        inFlightBulkRef.current ||
        bulkLoading ||
        !Array.isArray(selectedIds) ||
        selectedIds.length === 0
    ) {
        return false;
    }

    inFlightBulkRef.current = true;
    setBulkLoading(true);
    setError("");
    setNotice("");

    try {
        const selectedTodos = todos.filter((todo) =>
            selectedIds.includes(todo.id)
        );

        const results = await Promise.all(
            selectedTodos
                .filter((todo) => !todo.is_completed)
                .map((todo) =>
                    api.put(`/api/todos/${todo.id}`, {
                        title: todo.title,
                        description: todo.description || "",
                        is_completed: true,
                    })
                )
        );

        const updatedTodos = results.map(
            (response) => response.data.todo
        );

        setTodos((previousTodos) =>
            previousTodos.map((todo) => {
                const updated = updatedTodos.find(
                    (item) => item.id === todo.id
                );

                return updated
                    ? preserveSubtaskCounts(updated, todo)
                    : todo;
            })
        );

        setNotice("Selected tasks marked as completed.");
        refreshUnreadCount();
        return true;
    } catch (err) {
        setError(
            getErrorMessage(err, "Unable to complete selected tasks.")
        );
        await refreshTodos({ preserveError: true });
        return false;
    } finally {
        inFlightBulkRef.current = false;
        setBulkLoading(false);
    }
};

// Delete multiple tasks
const bulkDeleteTodos = async (selectedIds) => {
    if (
        inFlightBulkRef.current ||
        bulkLoading ||
        !Array.isArray(selectedIds) ||
        selectedIds.length === 0
    ) {
        return false;
    }

    inFlightBulkRef.current = true;
    setBulkLoading(true);
    setError("");
    setNotice("");

    try {
        await Promise.all(
            selectedIds.map((id) =>
                api.delete(`/api/todos/${id}`)
            )
        );

        setTodos((previousTodos) =>
            previousTodos.filter(
                (todo) => !selectedIds.includes(todo.id)
            )
        );
        await refreshTrashCount();

        setNotice("Selected tasks moved to Trash.");
        return true;
    } catch (err) {
        setError(
            getErrorMessage(err, "Unable to delete selected tasks.")
        );
        await Promise.all([
            refreshTodos({ preserveError: true }),
            refreshTrashCount(),
        ]);
        return false;
    } finally {
        inFlightBulkRef.current = false;
        setBulkLoading(false);
    }
};

    const value = {
        todos,
        setTodos,
        loading,
        setLoading,
        error,
        setError,
        notice,
        setNotice,
        saving,
        createTodo,
        updateTodo,
        deletingId,
        updatingId,
        bulkLoading,
        trashCount,
        setTrashCount,
        refreshTrashCount,
        prependRestoredTodo,
        deleteTodo,
        toggleTodoComplete,
        refreshTodos,
        bulkCompleteTodos,
        bulkDeleteTodos,
    };

    return (
        <TodosContext.Provider value={value}>
            {children}
        </TodosContext.Provider>
    );
}

export function useTodos() {
    const context = useContext(TodosContext);

    if (!context) {
        throw new Error(
            "useTodos must be used inside TodosProvider"
        );
    }

    return context;
}
