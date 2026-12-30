import { Suspense, lazy, useEffect, useRef, useState } from "react";
import "./App.css";

import Header from "./components/Header";
import Footer from "./components/Footer";
import Sidebar from "./components/Sidebar";
import TaskAttachmentsModal from "./components/TaskAttachmentsModal";
import Register from "./pages/Register";
import Login from "./pages/Login";

import { useAuth } from "./context/AuthContext";
import { useTodos } from "./context/TodosContext";
import { useFocus } from "./context/FocusContext";

import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import Dashboard from "./pages/Dashboard";
import useTodoForm from "./hooks/useTodoForm";
import useTodoFilters from "./hooks/useTodoFilters";
import useTodoReminders from "./hooks/useTodoReminders";

const TaskDetails = lazy(() => import("./pages/TaskDetails"));
const ProfileSettings = lazy(() => import("./pages/ProfileSettings"));
const Analytics = lazy(() => import("./pages/Analytics"));
const AllTasks = lazy(() => import("./pages/AllTasks"));
const Activities = lazy(() => import("./pages/Activities"));
const RecurringTasks = lazy(() => import("./pages/RecurringTasks"));
const Calendar = lazy(() => import("./pages/Calendar"));
const FocusMode = lazy(() => import("./pages/FocusMode"));
const Trash = lazy(() => import("./pages/Trash"));
const Notifications = lazy(() => import("./pages/Notifications"));
const About = lazy(() => import("./pages/About"));
const Contact = lazy(() => import("./pages/Contact"));
const AdminOverview = lazy(() => import("./pages/AdminOverview"));
const AdminFeedback = lazy(() => import("./pages/AdminFeedback"));
const AdminManagement = lazy(() => import("./pages/AdminManagement"));
const AdminUsers = lazy(() => import("./pages/AdminUsers"));
const AdminUserDetails = lazy(() => import("./pages/AdminUserDetails"));
const AdminUserActivities = lazy(() => import("./pages/AdminUserActivities"));
const AdminSecurityLogs = lazy(() => import("./pages/AdminSecurityLogs"));
const AdminSystemHealth = lazy(() => import("./pages/AdminSystemHealth"));
const AdminSystemHealthGuide = lazy(() => import("./pages/AdminSystemHealthGuide"));

// Handle API and Laravel validation errors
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

function getLocalDateString() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}

// layoutProps

function isTodoOverdue(todo, today) {
    return Boolean(
        !todo.is_completed &&
        todo.due_date &&
        todo.due_date < today
    );
}

function isTodoDueToday(todo, today) {
    return Boolean(
        !todo.is_completed &&
        todo.due_date &&
        todo.due_date === today
    );
}

function isTodoUpcoming(todo, today) {
    return Boolean(
        !todo.is_completed &&
        todo.due_date &&
        todo.due_date > today
    );
}

function formatDueDate(dateString) {
    if (!dateString) return "";

    // Parse YYYY-MM-DD as a local date to avoid timezone shifts.
    const [year, month, day] = dateString.split("-").map(Number);
    const date = new Date(year, month - 1, day);

    if (Number.isNaN(date.getTime())) return dateString;

    return new Intl.DateTimeFormat(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
    }).format(date);
}

function formatReminderTime(timeString) {
    const normalizedTime = String(timeString || "09:00").slice(0, 5);
    const [hours, minutes] = normalizedTime.split(":").map(Number);

    if (
        !Number.isInteger(hours) ||
        !Number.isInteger(minutes) ||
        hours < 0 || hours > 23 ||
        minutes < 0 || minutes > 59
    ) {
        return "9:00 AM";
    }

    const date = new Date(2000, 0, 1, hours, minutes);

    return new Intl.DateTimeFormat(undefined, {
        hour: "numeric",
        minute: "2-digit",
    }).format(date);
}

const TODO_CATEGORIES = [
    { value: "work", label: "Work" },
    { value: "personal", label: "Personal" },
    { value: "study", label: "Study" },
    { value: "shopping", label: "Shopping" },
    { value: "health", label: "Health" },
    { value: "other", label: "Other" },
];

function formatCategory(category) {
    return TODO_CATEGORIES.find((item) => item.value === category)?.label || "Other";
}

function getSubtaskProgress(todo) {
    const total = Math.max(0, Number(todo.subtasks_count) || 0);
    const completed = Math.max(0, Number(todo.completed_subtasks_count) || 0);

    if (total === 0) return 0;

    return Math.round((Math.min(completed, total) / total) * 100);
}

function AuthenticatedLayout({
    children,
    totalTodos,
    user,
    activePage,
    onNavigate,
    onLogout,
    loggingOut,
    attachmentModalTodo,
    onCloseAttachmentModal,
    onAttachmentsChanged,
    logoutGuardModal,
    onCloseLogoutGuard,
    onGoToFocusMode,
    onRetryLogout,
}) {
    useEffect(() => {
        if (!logoutGuardModal) return undefined;

        const handleKeyDown = (event) => {
            if (event.key === "Escape" && !loggingOut) {
                onCloseLogoutGuard();
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [logoutGuardModal, loggingOut, onCloseLogoutGuard]);

    return (
        <div className="app-layout">
            <Sidebar
                user={user}
                activePage={activePage}
                onNavigate={onNavigate}
                onLogout={onLogout}
                loggingOut={loggingOut}
            />
            <div className="app-main">
                <Header
                    totalTodos={totalTodos}
                    user={user}
                    activePage={activePage}
                    onNavigate={onNavigate}
                    onLogout={onLogout}
                    loggingOut={loggingOut}
                />
                <Suspense
                    fallback={
                        <main className="page-container">
                            <div className="empty-state">
                                <div className="loader"></div>
                                <p>Loading page...</p>
                            </div>
                        </main>
                    }
                >
                    {children}
                </Suspense>
                <Footer />
            </div>
            <TaskAttachmentsModal
                todo={attachmentModalTodo}
                onClose={onCloseAttachmentModal}
                onAttachmentsChanged={onAttachmentsChanged}
            />
            {logoutGuardModal && (
                <div
                    className="logout-guard-backdrop"
                    onClick={() => {
                        if (!loggingOut) onCloseLogoutGuard();
                    }}
                >
                    <div
                        className="logout-guard-modal"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="logout-guard-title"
                        aria-describedby="logout-guard-message"
                        onClick={(event) => event.stopPropagation()}
                    >
                        <button
                            type="button"
                            className="task-edit-modal-close"
                            aria-label="Close modal"
                            disabled={loggingOut}
                            onClick={onCloseLogoutGuard}
                        >
                            ×
                        </button>
                        <p className="tf-eyebrow">
                            {logoutGuardModal.type === "active"
                                ? "FOCUS MODE"
                                : "LOGOUT CHECK"}
                        </p>
                        <h3 id="logout-guard-title" className="logout-guard-title">
                            {logoutGuardModal.type === "active"
                                ? "Focus Session Active"
                                : "Unable to Verify Focus Session"}
                        </h3>
                        <p id="logout-guard-message" className="logout-guard-message">
                            {logoutGuardModal.type === "active"
                                ? "Your Focus Mode timer is currently active. Please end your focus session before logging out."
                                : logoutGuardModal.message}
                        </p>
                        <div className="logout-guard-actions">
                            {logoutGuardModal.type === "active" ? (
                                <>
                                    <button
                                        type="button"
                                        className="logout-guard-btn logout-guard-btn-primary"
                                        onClick={onGoToFocusMode}
                                    >
                                        Go to Focus Mode
                                    </button>
                                    <button
                                        type="button"
                                        className="logout-guard-btn logout-guard-btn-secondary"
                                        onClick={onCloseLogoutGuard}
                                    >
                                        Stay Logged In
                                    </button>
                                </>
                            ) : (
                                <>
                                    <button
                                        type="button"
                                        className="logout-guard-btn logout-guard-btn-primary"
                                        disabled={loggingOut}
                                        onClick={onRetryLogout}
                                    >
                                        {loggingOut ? "Checking..." : "Retry"}
                                    </button>
                                    <button
                                        type="button"
                                        className="logout-guard-btn logout-guard-btn-secondary"
                                        disabled={loggingOut}
                                        onClick={onCloseLogoutGuard}
                                    >
                                        Stay Logged In
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

function App() {

  
  // Authentication states
  const [authPage, setAuthPage] = useState(() => {
    if (window.location.pathname === "/reset-password") return "reset";
    if (/^(\/tasks\/\d+|\/analytics|\/settings|\/all-tasks|\/activities|\/recurring-tasks|\/calendar|\/focus|\/trash|\/notifications|\/about|\/contact|\/admin(?:\/(?:feedback|users(?:\/\d+(?:\/activities)?)?|security-logs|system-health(?:\/guide)?|manage-admins))?)\/?$/.test(window.location.pathname)) return "login";
    return "register";
  });

const [forgotEmail, setForgotEmail] = useState("");

// Track the current browser path for the Task Details page.
const [currentPath, setCurrentPath] = useState(() => window.location.pathname);
const [taskReturnPath, setTaskReturnPath] = useState("/");
const [attachmentModalTodo, setAttachmentModalTodo] = useState(null);
const [selectedFeedbackId, setSelectedFeedbackId] = useState(null);
const [healthGuideAnchor, setHealthGuideAnchor] = useState("");
const [loggingOut, setLoggingOut] = useState(false);
const [logoutGuardModal, setLogoutGuardModal] = useState(null);
const inFlightLogoutRef = useRef(false);

const navigateTo = (path, replace = false) => {
    if (/^\/tasks\/\d+\/?$/.test(path) && !/^\/tasks\/\d+\/?$/.test(currentPath)) {
        setTaskReturnPath(currentPath || "/");
    }

    if (replace) {
        window.history.replaceState({}, "", path);
    } else {
        window.history.pushState({}, "", path);
    }

    setCurrentPath(path);
    setError("");
    setNotice("");
    window.scrollTo({ top: 0, behavior: "auto" });
};

const {
        user,
        isAdmin,
        isSuperAdmin,
        refreshUser,
        authLoading,
        logout,
        sessionExpiredMessage
      } = useAuth();
      
      // Shared Todo states from TodosContext
      const {
        todos,
        setTodos,
        loading,
        error,
        setError,
        notice,
        setNotice,
        deletingId,
        updatingId,
        deleteTodo,
        toggleTodoComplete,
        refreshTodos,
        bulkCompleteTodos,
        bulkDeleteTodos,
        } = useTodos();

        const {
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
            saving,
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
        } = useTodoForm();

        const {
            notificationPermission,
            handleEnableNotifications,
        } = useTodoReminders(todos, user);

        const { setSelectedTodoId, refreshFocusState } = useFocus();

        const handleStartFocusForTask = (task) => {
            if (task?.id) {
                setSelectedTodoId(String(task.id));
            }
            navigateTo("/focus");
        };

        const handleSidebarNavigate = (path, replace = false) => {
            navigateTo(path, replace);

            const isTaskPage =
                path === "/" ||
                /^\/all-tasks\/?$/.test(path) ||
                /^\/calendar\/?$/.test(path);

            if (isTaskPage && user?.id) {
                refreshTodos();
            } else if (/^\/admin/.test(path) && user?.id) {
                refreshUser();
            }
        };

        // layoutProps
      const [today, setToday] = useState(getLocalDateString);
      const {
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
    } = useTodoFilters(todos, today);
    //   const [notificationPermission, setNotificationPermission] = useState(() =>
    //     "Notification" in window ? Notification.permission : "unsupported"
    //   );
    //   const [priorityFilter, setPriorityFilter] = useState("all");
    //   const [categoryFilter, setCategoryFilter] = useState("all");
    const [sortBy, setSortBy] = useState("newest");
    
    //   // Search and status filter states
    //   const [search, setSearch] = useState("");
    //   const [activeFilter, setActiveFilter] = useState("all");
      
      // Refresh the local date periodically so overdue status updates
      // even when the dashboard remains open across midnight.
      useEffect(() => {
        const dateRefreshTimer = window.setInterval(() => {
          setToday(getLocalDateString());
        }, 60 * 1000);

        return () => window.clearInterval(dateRefreshTimer);
      }, []);

      // Redirect to Login and reset transient client state when session expires or account is suspended
      useEffect(() => {
        const handleSessionReset = () => {
          resetForm();
          setAttachmentModalTodo(null);
          setLogoutGuardModal(null);
          setSelectedFeedbackId(null);
          setHealthGuideAnchor("");
          setSearch("");
          setActiveFilter("all");
          setPriorityFilter("all");
          setCategoryFilter("all");
          setSortBy("newest");
          setAuthPage("login");
        };

        window.addEventListener("session-expired", handleSessionReset);
        window.addEventListener("account-suspended", handleSessionReset);

        return () => {
          window.removeEventListener("session-expired", handleSessionReset);
          window.removeEventListener("account-suspended", handleSessionReset);
        };
      }, [resetForm, setActiveFilter, setCategoryFilter, setPriorityFilter, setSearch]);

      // Keep React in sync when the user presses the browser Back/Forward buttons.
      // Refresh task counts when returning to the dashboard from Task Details.
      useEffect(() => {
        const handlePopState = () => {
          const nextPath = window.location.pathname;
          setCurrentPath(nextPath);

          if (nextPath === "/reset-password") {
            setAuthPage("reset");
          } else if (authPage === "reset") {
            setAuthPage("login");
          }

          if (!nextPath.startsWith("/admin/system-health/guide")) {
            setHealthGuideAnchor("");
          }

          if (user?.id && /^\/admin/.test(nextPath)) {
            refreshUser();
          } else if (user?.id && !/^\/tasks\/\d+\/?$/.test(nextPath)) {
            refreshTodos();
          }
        };

        window.addEventListener("popstate", handlePopState);
        return () => window.removeEventListener("popstate", handlePopState);
      },  [authPage, user?.id, refreshTodos, refreshUser]);

    useEffect(() => {
        if (authLoading || !user) {
            if (!authLoading && !user) {
                if (authPage === "register") {
                    document.title = "TaskFlow | Create Account";
                    return;
                }
                if (authPage === "forgot" || authPage === "reset") {
                    document.title = "TaskFlow | Reset Password";
                    return;
                }
                document.title = "TaskFlow | Sign In";
                return;
            }
            document.title = "TaskFlow";
            return;
        }

        if (currentPath.startsWith("/admin")) {
            document.title = "TaskFlow | Admin Panel";
        } else if (currentPath.startsWith("/tasks/")) {
            document.title = "TaskFlow | Task Details";
        } else if (currentPath === "/all-tasks") {
            document.title = "TaskFlow | All Tasks";
        } else if (currentPath === "/calendar") {
            document.title = "TaskFlow | Calendar";
        } else if (currentPath === "/recurring-tasks") {
            document.title = "TaskFlow | Recurring Tasks";
        } else if (currentPath === "/focus") {
            document.title = "TaskFlow | Focus Mode";
        } else if (currentPath === "/trash") {
            document.title = "TaskFlow | Trash";
        } else if (currentPath === "/notifications") {
            document.title = "TaskFlow | Notifications";
        } else if (currentPath === "/analytics") {
            document.title = "TaskFlow | Analytics";
        } else if (currentPath === "/activities") {
            document.title = "TaskFlow | Activities";
        } else if (currentPath === "/settings") {
            document.title = "TaskFlow | Settings";
        } else if (currentPath === "/about") {
            document.title = "TaskFlow | About";
        } else if (currentPath === "/contact") {
            document.title = "TaskFlow | Contact & Feedback";
        } else {
            document.title = "TaskFlow | Dashboard";
        }
    }, [authLoading, authPage, currentPath, user]);


    // DELETE: Remove Todo
    const handleDelete = async (id) => {
    const confirmed = window.confirm(
        "Are you sure you want to delete this task?"
    );

    if (!confirmed) return;

    const success = await deleteTodo(id);

    if (success && editingId === id) {
        resetForm();
    }
    if (success && attachmentModalTodo?.id === id) {
        setAttachmentModalTodo(null);
    }
};


    // PUT: Toggle Completed / Pending
    const handleToggleComplete = async (todo) => {
    await toggleTodoComplete(todo);
};


    // Logout through Laravel Sanctum (blocked while a Focus Mode session is active)
    const handleLogout = async () => {
        if (inFlightLogoutRef.current) return;
        inFlightLogoutRef.current = true;
        setLoggingOut(true);
        setError("");
        setNotice("");

        let focusState;
        try {
            focusState = await refreshFocusState({ throwOnError: true });
        } catch (err) {
            const status = err?.response?.status;
            const code = err?.response?.data?.code;
            inFlightLogoutRef.current = false;
            setLoggingOut(false);

            if (
                status === 401 ||
                status === 419 ||
                (status === 403 && code === "account_suspended")
            ) {
                setLogoutGuardModal(null);
                return;
            }

            setLogoutGuardModal({
                type: "error",
                message: getErrorMessage(
                    err,
                    "Could not check whether a Focus Mode session is active. Please check your connection and try again."
                ),
            });
            return;
        }

        const activeFocusSession = focusState?.active_session;
        if (
            activeFocusSession &&
            (activeFocusSession.status === "running" ||
                activeFocusSession.status === "paused")
        ) {
            setLogoutGuardModal({ type: "active" });
            inFlightLogoutRef.current = false;
            setLoggingOut(false);
            return;
        }

        setLogoutGuardModal(null);

        try {
            await logout();
        } catch (err) {
            setError(
                getErrorMessage(err, "Unable to log out cleanly.")
            );
        } finally {
            resetForm();
            setAttachmentModalTodo(null);
            setLogoutGuardModal(null);
            setSelectedFeedbackId(null);
            setHealthGuideAnchor("");
            setTodos([]);
            setSearch("");
            setActiveFilter("all");
            setPriorityFilter("all");
            setCategoryFilter("all");
            setSortBy("newest");
            setAuthPage("login");
            navigateTo("/", true);
            inFlightLogoutRef.current = false;
            setLoggingOut(false);
        }

    };


    // Return to the originating page and reload subtask counts after leaving Task Details.
    const handleTaskDetailsBack = async () => {
        navigateTo(taskReturnPath || "/", true);
        await refreshTodos();
    };

    // Match URLs such as /tasks/12 to an existing user's task.
    const taskRouteMatch = currentPath.match(/^\/tasks\/(\d+)\/?$/);
    const selectedTask = taskRouteMatch
        ? todos.find((todo) => String(todo.id) === taskRouteMatch[1])
        : null;

    // Reset Password page
    if (authPage === "reset") {
        return (
            <ResetPassword
                onBackToLogin={() => {
                    window.history.replaceState({}, "", "/");
                    setCurrentPath("/");
                    setAuthPage("login");
                }}
            />
        );
    }


    // Authentication loading
    if (authLoading) {
        return (
            <div className="auth-page">
                Checking your session...
            </div>
        );
    }


    // Authentication pages
    if (!user) {

        if (authPage === "register") {
            return (
                <Register
                    onSwitchToLogin={() => setAuthPage("login")}
                />
            );
        }

        if (authPage === "forgot") {
            return (
                <ForgotPassword
                    initialEmail={forgotEmail}
                    onBackToLogin={() => setAuthPage("login")}
                />
            );
        }

        return (
            <Login
                onSwitchToRegister={() => setAuthPage("register")}
                onSwitchToForgotPassword={(email) => {
                    setForgotEmail(email || "");
                    setAuthPage("forgot");
                }}
                sessionExpiredMessage={sessionExpiredMessage}
            />
        );
    }


    const analyticsRouteMatch = /^\/analytics\/?$/.test(currentPath);
    const settingsRouteMatch = /^\/settings\/?$/.test(currentPath);
    const allTasksRouteMatch = /^\/all-tasks\/?$/.test(currentPath);
    const activitiesRouteMatch = /^\/activities\/?$/.test(currentPath);
    const recurringTasksRouteMatch = /^\/recurring-tasks\/?$/.test(currentPath);
    const calendarRouteMatch = /^\/calendar\/?$/.test(currentPath);
    const focusRouteMatch = /^\/focus\/?$/.test(currentPath);
    const trashRouteMatch = /^\/trash\/?$/.test(currentPath);
    const notificationsRouteMatch = /^\/notifications\/?$/.test(currentPath);
    const aboutRouteMatch = /^\/about\/?$/.test(currentPath);
    const contactRouteMatch = /^\/contact\/?$/.test(currentPath);
    const adminOverviewRouteMatch = /^\/admin\/?$/.test(currentPath);
    const adminFeedbackRouteMatch = /^\/admin\/feedback\/?$/.test(currentPath);
    const adminUsersRouteMatch = /^\/admin\/users\/?$/.test(currentPath);
    const adminUserActivitiesRouteMatch = currentPath.match(/^\/admin\/users\/(\d+)\/activities\/?$/);
    const adminUserDetailRouteMatch = currentPath.match(/^\/admin\/users\/(\d+)\/?$/);
    const adminSecurityLogsRouteMatch = /^\/admin\/security-logs\/?$/.test(currentPath);
    const adminSystemHealthGuideRouteMatch = /^\/admin\/system-health\/guide\/?$/.test(currentPath);
    const adminSystemHealthRouteMatch = /^\/admin\/system-health\/?$/.test(currentPath);
    const adminManagementRouteMatch = /^\/admin\/manage-admins\/?$/.test(currentPath);

    const layoutProps = {
        totalTodos: todos.length,
        user,
        onNavigate: handleSidebarNavigate,
        onLogout: handleLogout,
        loggingOut,
        attachmentModalTodo,
        onCloseAttachmentModal: () => setAttachmentModalTodo(null),
        onAttachmentsChanged: refreshTodos,
        logoutGuardModal,
        onCloseLogoutGuard: () => setLogoutGuardModal(null),
        onGoToFocusMode: () => {
            setLogoutGuardModal(null);
            navigateTo("/focus");
        },
        onRetryLogout: handleLogout,
    };

    const sharedTaskFormProps = {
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
        estimatedMinutes,
        setEstimatedMinutes,
        saving,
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
        pendingFiles,
        pendingAttachmentError,
        uploadingAttachments,
        retryTodoId,
        retryError,
        onAddPendingFiles: handleAddPendingFiles,
        onRemovePendingFile: handleRemovePendingFile,
        onRetryUpload: handleRetryPendingAttachments,
        handleSubmit,
        handleCancel,
    };

    // All Tasks page
    if (allTasksRouteMatch) {
        return (
            <AuthenticatedLayout {...layoutProps} activePage="all-tasks">
                <AllTasks 
                    todos={todos}
                    filteredTodos={filteredTodos}
                    loading={loading}
                    today={today}
                    search={search}
                    setSearch={setSearch}
                    activeFilter={activeFilter}
                    setActiveFilter={setActiveFilter}
                    priorityFilter={priorityFilter}
                    setPriorityFilter={setPriorityFilter}
                    categoryFilter={categoryFilter}
                    setCategoryFilter={setCategoryFilter}
                    activeFilterCount={activeFilterCount}
                    pendingCount={pendingCount}
                    completedCount={completedCount}
                    overdueCount={overdueCount}
                    taskNumbers={taskNumbers}
                    notificationPermission={notificationPermission}
                    handleEnableNotifications={handleEnableNotifications}
                    handleToggleComplete={handleToggleComplete}
                    handleEdit={handleEdit}
                    handleDelete={handleDelete}
                    navigateTo={navigateTo}
                    updatingId={updatingId}
                    deletingId={deletingId}
                    error={error}
                    notice={notice}
                    setError={setError}
                    setNotice={setNotice}
                    formatDueDate={formatDueDate}
                    formatReminderTime={formatReminderTime}
                    formatCategory={formatCategory}
                    getSubtaskProgress={getSubtaskProgress}
                    isTodoOverdue={isTodoOverdue}
                    isTodoDueToday={isTodoDueToday}
                    isTodoUpcoming={isTodoUpcoming}
                    TODO_CATEGORIES={TODO_CATEGORIES}
                    sortBy={sortBy}
                    setSortBy={setSortBy}
                    bulkCompleteTodos={bulkCompleteTodos}
                    bulkDeleteTodos={bulkDeleteTodos}
                    onStartFocus={handleStartFocusForTask}
                    onOpenAttachments={setAttachmentModalTodo}
                    taskFormProps={sharedTaskFormProps}
                />
            </AuthenticatedLayout>
        );
    }

    // Calendar View page
    if (calendarRouteMatch) {
        return (
            <AuthenticatedLayout {...layoutProps} activePage="calendar">
                <Calendar
                    todos={todos}
                    loading={loading}
                    today={today}
                    updatingId={updatingId}
                    deletingId={deletingId}
                    handleToggleComplete={handleToggleComplete}
                    handleEdit={handleEdit}
                    handleDelete={handleDelete}
                    onOpenAttachments={setAttachmentModalTodo}
                    navigateTo={navigateTo}
                    formatDueDate={formatDueDate}
                    formatReminderTime={formatReminderTime}
                    formatCategory={formatCategory}
                    TODO_CATEGORIES={TODO_CATEGORIES}
                    notificationPermission={notificationPermission}
                    error={error}
                    notice={notice}
                    setError={setError}
                    setNotice={setNotice}
                    prepareCreateForDate={prepareCreateForDate}
                    taskFormProps={sharedTaskFormProps}
                />
            </AuthenticatedLayout>
        );
    }

    // Recurring Tasks page
    if (recurringTasksRouteMatch) {
        return (
            <AuthenticatedLayout {...layoutProps} activePage="recurring-tasks">
                <RecurringTasks
                    today={today}
                    TODO_CATEGORIES={TODO_CATEGORIES}
                    formatDueDate={formatDueDate}
                    formatReminderTime={formatReminderTime}
                    formatCategory={formatCategory}
                    navigateTo={navigateTo}
                />
            </AuthenticatedLayout>
        );
    }

    // Focus Mode page
    if (focusRouteMatch) {
        return (
            <AuthenticatedLayout {...layoutProps} activePage="focus">
                <FocusMode />
            </AuthenticatedLayout>
        );
    }

    // Trash & Restore page
    if (trashRouteMatch) {
        return (
            <AuthenticatedLayout {...layoutProps} activePage="trash">
                <Trash
                    TODO_CATEGORIES={TODO_CATEGORIES}
                    formatDueDate={formatDueDate}
                    formatCategory={formatCategory}
                />
            </AuthenticatedLayout>
        );
    }

    // Notification Center page
    if (notificationsRouteMatch) {
        return (
            <AuthenticatedLayout {...layoutProps} activePage="notifications">
                <Notifications onNavigate={navigateTo} />
            </AuthenticatedLayout>
        );
    }

    // About TaskFlow page
    if (aboutRouteMatch) {
        return (
            <AuthenticatedLayout {...layoutProps} activePage="about">
                <About onNavigate={navigateTo} />
            </AuthenticatedLayout>
        );
    }

    // Contact & Feedback page
    if (contactRouteMatch) {
        return (
            <AuthenticatedLayout {...layoutProps} activePage="contact">
                <Contact />
            </AuthenticatedLayout>
        );
    }

    // Admin Panel: Overview Dashboard (Admin + Super Admin only)
    if (adminOverviewRouteMatch) {
        if (!isAdmin) {
            return (
                <AuthenticatedLayout {...layoutProps} activePage="dashboard">
                    <main className="page-container">
                        <section className="panel empty-state">
                            <h2>Access Denied</h2>
                            <p>You do not have administrator permissions to view Admin Overview.</p>
                            <button
                                type="button"
                                className="primary-button"
                                onClick={() => navigateTo("/", true)}
                            >
                                Back to Dashboard
                            </button>
                        </section>
                    </main>
                </AuthenticatedLayout>
            );
        }

        return (
            <AuthenticatedLayout {...layoutProps} activePage="admin-overview">
                <AdminOverview
                    onNavigate={navigateTo}
                    onOpenFeedback={(feedbackId) => {
                        setSelectedFeedbackId(feedbackId);
                        navigateTo("/admin/feedback");
                    }}
                />
            </AuthenticatedLayout>
        );
    }

    // Admin Panel: Feedback Inbox (Admin + Super Admin only)
    if (adminFeedbackRouteMatch) {
        if (!isAdmin) {
            return (
                <AuthenticatedLayout {...layoutProps} activePage="dashboard">
                    <main className="page-container">
                        <section className="panel empty-state">
                            <h2>Access Denied</h2>
                            <p>You do not have administrator permissions to view the Feedback Inbox.</p>
                            <button
                                type="button"
                                className="primary-button"
                                onClick={() => navigateTo("/", true)}
                            >
                                Back to Dashboard
                            </button>
                        </section>
                    </main>
                </AuthenticatedLayout>
            );
        }

        return (
            <AuthenticatedLayout {...layoutProps} activePage="admin-feedback">
                <AdminFeedback
                    initialSubmissionId={selectedFeedbackId}
                    onInitialSubmissionHandled={() => setSelectedFeedbackId(null)}
                />
            </AuthenticatedLayout>
        );
    }

    // Admin Panel: User Management & Activity Monitoring (Admin + Super Admin only)
    if (adminUsersRouteMatch || adminUserDetailRouteMatch || adminUserActivitiesRouteMatch) {
        if (!isAdmin) {
            return (
                <AuthenticatedLayout {...layoutProps} activePage="dashboard">
                    <main className="page-container">
                        <section className="panel empty-state">
                            <h2>Access Denied</h2>
                            <p>You do not have administrator permissions to view User Management.</p>
                            <button
                                type="button"
                                className="primary-button"
                                onClick={() => navigateTo("/", true)}
                            >
                                Back to Dashboard
                            </button>
                        </section>
                    </main>
                </AuthenticatedLayout>
            );
        }

        if (adminUserActivitiesRouteMatch) {
            return (
                <AuthenticatedLayout {...layoutProps} activePage="admin-users">
                    <AdminUserActivities
                        userId={adminUserActivitiesRouteMatch[1]}
                        onNavigate={navigateTo}
                    />
                </AuthenticatedLayout>
            );
        }

        if (adminUserDetailRouteMatch) {
            return (
                <AuthenticatedLayout {...layoutProps} activePage="admin-users">
                    <AdminUserDetails
                        userId={adminUserDetailRouteMatch[1]}
                        onNavigate={navigateTo}
                    />
                </AuthenticatedLayout>
            );
        }

        return (
            <AuthenticatedLayout {...layoutProps} activePage="admin-users">
                <AdminUsers onNavigate={navigateTo} />
            </AuthenticatedLayout>
        );
    }

    // Admin Panel: Security & Access Logs (Admin + Super Admin)
    if (adminSecurityLogsRouteMatch) {
        if (!isAdmin) {
            return (
                <AuthenticatedLayout {...layoutProps} activePage="dashboard">
                    <main className="page-container">
                        <section className="panel empty-state">
                            <h2>Access Denied</h2>
                            <p>You do not have administrator permissions to view Security &amp; Access Logs.</p>
                            <button
                                type="button"
                                className="primary-button"
                                onClick={() => navigateTo("/", true)}
                            >
                                Back to Dashboard
                            </button>
                        </section>
                    </main>
                </AuthenticatedLayout>
            );
        }

        return (
            <AuthenticatedLayout {...layoutProps} activePage="admin-security-logs">
                <AdminSecurityLogs />
            </AuthenticatedLayout>
        );
    }

    // Admin Panel: System Health Guide (Admin + Super Admin)
    if (adminSystemHealthGuideRouteMatch) {
        if (!isAdmin) {
            return (
                <AuthenticatedLayout {...layoutProps} activePage="dashboard">
                    <main className="page-container">
                        <section className="panel empty-state">
                            <h2>Access Denied</h2>
                            <p>You do not have administrator permissions to view the System Health Guide.</p>
                            <button
                                type="button"
                                className="primary-button"
                                onClick={() => navigateTo("/", true)}
                            >
                                Back to Dashboard
                            </button>
                        </section>
                    </main>
                </AuthenticatedLayout>
            );
        }

        const effectiveAnchor = healthGuideAnchor || window.location.hash.replace(/^#/, "");

        return (
            <AuthenticatedLayout {...layoutProps} activePage="admin-system-health">
                <AdminSystemHealthGuide
                    initialAnchor={effectiveAnchor}
                    onNavigate={(path) => {
                        setHealthGuideAnchor("");
                        navigateTo(path);
                    }}
                />
            </AuthenticatedLayout>
        );
    }

    // Admin Panel: System Health Monitoring (Admin + Super Admin)
    if (adminSystemHealthRouteMatch) {
        if (!isAdmin) {
            return (
                <AuthenticatedLayout {...layoutProps} activePage="dashboard">
                    <main className="page-container">
                        <section className="panel empty-state">
                            <h2>Access Denied</h2>
                            <p>You do not have administrator permissions to view System Health.</p>
                            <button
                                type="button"
                                className="primary-button"
                                onClick={() => navigateTo("/", true)}
                            >
                                Back to Dashboard
                            </button>
                        </section>
                    </main>
                </AuthenticatedLayout>
            );
        }

        return (
            <AuthenticatedLayout {...layoutProps} activePage="admin-system-health">
                <AdminSystemHealth
                    onNavigate={navigateTo}
                    onOpenGuide={(anchor) => {
                        setHealthGuideAnchor(anchor || "");
                        navigateTo("/admin/system-health/guide");
                    }}
                />
            </AuthenticatedLayout>
        );
    }

    // Admin Panel: Admin Management (Super Admin only)
    if (adminManagementRouteMatch) {
        if (!isSuperAdmin) {
            return (
                <AuthenticatedLayout {...layoutProps} activePage={isAdmin ? "admin-feedback" : "dashboard"}>
                    <main className="page-container">
                        <section className="panel empty-state">
                            <h2>Access Restricted</h2>
                            <p>Only the Super Admin can access Admin Management.</p>
                            <button
                                type="button"
                                className="primary-button"
                                onClick={() => navigateTo(isAdmin ? "/admin/feedback" : "/", true)}
                            >
                                {isAdmin ? "Back to Feedback Inbox" : "Back to Dashboard"}
                            </button>
                        </section>
                    </main>
                </AuthenticatedLayout>
            );
        }

        return (
            <AuthenticatedLayout {...layoutProps} activePage="admin-management">
                <AdminManagement />
            </AuthenticatedLayout>
        );
    }

    // Activities page
    if (activitiesRouteMatch) {
        return (
            <AuthenticatedLayout {...layoutProps} activePage="activities">
                <Activities />
            </AuthenticatedLayout>
        );
    }

    // Separate analytics page. The analytics widgets will be added in Phase 4.
    if (analyticsRouteMatch) {
        return (
            <AuthenticatedLayout {...layoutProps} activePage="analytics">
                <Analytics />
            </AuthenticatedLayout>
        );
    }

    // Account management page: profile image, personal information, and password.
    if (settingsRouteMatch) {
        return (
            <AuthenticatedLayout {...layoutProps} activePage="settings">
                <ProfileSettings />
            </AuthenticatedLayout>
        );
    }

    // Dedicated Task Details page. It is protected by the authenticated-user check above.
    if (taskRouteMatch) {
        if (loading) {
            return (
                <AuthenticatedLayout {...layoutProps} activePage="dashboard">
                    <main className="page-container">
                        <div className="empty-state">Loading task details...</div>
                    </main>
                </AuthenticatedLayout>
            );
        }

        if (!selectedTask) {
            return (
                <AuthenticatedLayout {...layoutProps} activePage="dashboard">
                    <main className="page-container">
                        <section className="panel empty-state">
                            <h2>Task not found</h2>
                            <p>This task may have been deleted or you may not have access to it.</p>
                            <button
                                type="button"
                                className="primary-button"
                                onClick={() => navigateTo("/", true)}
                            >
                                Back to Dashboard
                            </button>
                        </section>
                    </main>
                </AuthenticatedLayout>
            );
        }

        const taskDetailsBackLabel =
            taskReturnPath === "/calendar"
                ? "Back to Calendar"
                : taskReturnPath === "/all-tasks"
                    ? "Back to All Tasks"
                    : "Back to Dashboard";

        return (
            <AuthenticatedLayout {...layoutProps} activePage="dashboard">
                <TaskDetails
                    todo={selectedTask}
                    onBack={handleTaskDetailsBack}
                    backLabel={taskDetailsBackLabel}
                    onStartFocus={handleStartFocusForTask}
                    onAttachmentsChanged={refreshTodos}
                />
            </AuthenticatedLayout>
        );
    }

    // Dashboard UI (only for "/" — unknown paths show a clean 404 screen)
    const dashboardRouteMatch = /^\/$/.test(currentPath);

    if (!dashboardRouteMatch) {
        return (
            <AuthenticatedLayout {...layoutProps} activePage="">
                <main className="page-container">
                    <section className="panel empty-state">
                        <p className="eyebrow">404</p>
                        <h2>Page not found</h2>
                        <p>The page &ldquo;{currentPath}&rdquo; does not exist.</p>
                        <button
                            type="button"
                            className="primary-button"
                            onClick={() => navigateTo("/", true)}
                        >
                            Back to Dashboard
                        </button>
                    </section>
                </main>
            </AuthenticatedLayout>
        );
    }

    return (
        <AuthenticatedLayout {...layoutProps} activePage="dashboard">
            <Dashboard
                user={user}
                loggingOut={loggingOut}
                todos={todos}
                filteredTodos={filteredTodos}
                loading={loading}
                pendingCount={pendingCount}
                completedCount={completedCount}
                overdueCount={overdueCount}
                error={error}
                notice={notice}
                setError={setError}
                setNotice={setNotice}
                editingId={editingId}
                title={title}
                setTitle={setTitle}
                description={description}
                setDescription={setDescription}
                priority={priority}
                setPriority={setPriority}
                category={category}
                setCategory={setCategory}
                dueDate={dueDate}
                setDueDate={setDueDate}
                reminderTime={reminderTime}
                setReminderTime={setReminderTime}
                today={today}
                notificationPermission={notificationPermission}
                formatReminderTime={formatReminderTime}
                formatDueDate={formatDueDate}
                TODO_CATEGORIES={TODO_CATEGORIES}
                handleSubmit={handleSubmit}
                handleCancel={handleCancel}
                saving={saving}
                handleEnableNotifications={handleEnableNotifications}
                search={search}
                setSearch={setSearch}
                activeFilter={activeFilter}
                setActiveFilter={setActiveFilter}
                priorityFilter={priorityFilter}
                setPriorityFilter={setPriorityFilter}
                categoryFilter={categoryFilter}
                setCategoryFilter={setCategoryFilter}
                activeFilterCount={activeFilterCount}
                taskNumbers={taskNumbers}
                updatingId={updatingId}
                deletingId={deletingId}
                handleToggleComplete={handleToggleComplete}
                handleEdit={handleEdit}
                handleDelete={handleDelete}
                handleLogout={handleLogout}
                navigateTo={navigateTo}
                formatCategory={formatCategory}
                getSubtaskProgress={getSubtaskProgress}
                isTodoOverdue={isTodoOverdue}
                isTodoDueToday={isTodoDueToday}
                isTodoUpcoming={isTodoUpcoming}
                isRecurring={isRecurring}
                setIsRecurring={setIsRecurring}
                frequency={frequency}
                setFrequency={setFrequency}
                repeatInterval={repeatInterval}
                setRepeatInterval={setRepeatInterval}
                daysOfWeek={daysOfWeek}
                setDaysOfWeek={setDaysOfWeek}
                startDate={startDate}
                setStartDate={setStartDate}
                endDate={endDate}
                setEndDate={setEndDate}
                estimatedMinutes={estimatedMinutes}
                setEstimatedMinutes={setEstimatedMinutes}
                pendingFiles={pendingFiles}
                pendingAttachmentError={pendingAttachmentError}
                uploadingAttachments={uploadingAttachments}
                retryTodoId={retryTodoId}
                retryError={retryError}
                onAddPendingFiles={handleAddPendingFiles}
                onRemovePendingFile={handleRemovePendingFile}
                onRetryUpload={handleRetryPendingAttachments}
                onStartFocus={handleStartFocusForTask}
                onOpenAttachments={setAttachmentModalTodo}
            />
        </AuthenticatedLayout>
    );

  }

export default App;