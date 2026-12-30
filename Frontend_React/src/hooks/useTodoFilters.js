
import { useMemo, useState } from "react";

function isOverdue(todo, today) {
    return Boolean(
        !todo.is_completed &&
        todo.due_date &&
        todo.due_date < today
    );
}

export default function useTodoFilters(todos, today) {

    // Search and filter states
    const [search, setSearch] = useState("");
    const [activeFilter, setActiveFilter] = useState("all");
    const [priorityFilter, setPriorityFilter] = useState("all");
    const [categoryFilter, setCategoryFilter] = useState("all");

    // Task statistics
    const completedCount = useMemo(
        () => todos.filter((todo) => todo.is_completed).length,
        [todos]
    );

    const pendingCount = todos.length - completedCount;

    const overdueCount = useMemo(
        () => todos.filter((todo) => isOverdue(todo, today)).length,
        [todos, today]
    );

    // Count active filters
    const activeFilterCount = [
        activeFilter !== "all",
        priorityFilter !== "all",
        categoryFilter !== "all",
    ].filter(Boolean).length;

    // Generate individual task numbers
    const taskNumbers = useMemo(() => {
        const orderedTodos = [...todos].sort((a, b) => {
            const dateA = new Date(a.created_at).getTime();
            const dateB = new Date(b.created_at).getTime();

            const safeDateA = Number.isFinite(dateA) ? dateA : 0;
            const safeDateB = Number.isFinite(dateB) ? dateB : 0;

            return safeDateA - safeDateB || Number(a.id) - Number(b.id);
        });

        return new Map(
            orderedTodos.map((todo, index) => [
                todo.id,
                index + 1,
            ])
        );
    }, [todos]);

    // Search and filter tasks
    const filteredTodos = useMemo(() => {
        return todos.filter((todo) => {

            const matchesSearch =
                (todo.title || "")
                    .toLowerCase()
                    .includes(search.toLowerCase()) ||
                (todo.description || "")
                    .toLowerCase()
                    .includes(search.toLowerCase());

            const matchesFilter =
                activeFilter === "all" ||
                (activeFilter === "pending" && !todo.is_completed) ||
                (activeFilter === "overdue" && isOverdue(todo, today)) ||
                (activeFilter === "completed" && todo.is_completed);

            const matchesPriority =
                priorityFilter === "all" ||
                (todo.priority || "medium") === priorityFilter;

            const matchesCategory =
                categoryFilter === "all" ||
                (categoryFilter === "uncategorized"
                    ? !todo.category
                    : todo.category === categoryFilter);

            return (
                matchesSearch &&
                matchesFilter &&
                matchesPriority &&
                matchesCategory
            );
        });
    }, [
        todos,
        search,
        activeFilter,
        priorityFilter,
        categoryFilter,
        today,
    ]);

    return {
        search,
        setSearch,
        activeFilter,
        setActiveFilter,
        priorityFilter,
        setPriorityFilter,
        categoryFilter,
        setCategoryFilter,
        completedCount,
        pendingCount,
        overdueCount,
        activeFilterCount,
        taskNumbers,
        filteredTodos,
    };
}
