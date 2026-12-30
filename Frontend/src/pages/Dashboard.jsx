
import TaskForm from "../components/TaskForm";
import TodoCard from "../components/TodoCard";

function Dashboard({
    user,
    todos,
    filteredTodos,
    loading,
    pendingCount,
    completedCount,
    overdueCount,
    error,
    notice,
    setError,
    setNotice,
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
    today,
    notificationPermission,
    formatReminderTime,
    formatDueDate,
    TODO_CATEGORIES,
    handleSubmit,
    handleCancel,
    saving,
    handleEnableNotifications,
    search,
    setSearch,
    activeFilter,
    setActiveFilter,
    priorityFilter,
    setPriorityFilter,
    categoryFilter,
    setCategoryFilter,
    activeFilterCount,
    taskNumbers,
    updatingId,
    deletingId,
    handleToggleComplete,
    handleEdit,
    handleDelete,
    handleLogout,
    navigateTo,
    formatCategory,
    getSubtaskProgress,
    isTodoOverdue,
    isTodoDueToday,
    isTodoUpcoming,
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
    estimatedMinutes = "",
    setEstimatedMinutes,
    pendingFiles = [],
    pendingAttachmentError = "",
    uploadingAttachments = false,
    retryTodoId = null,
    retryError = "",
    onAddPendingFiles,
    onRemovePendingFile,
    onRetryUpload,
    onStartFocus,
    onOpenAttachments,
    loggingOut = false,
}) {

    const todaysTasks = todos
    .filter((todo) => isTodoDueToday(todo, today))
    .slice(0, 5);

    return (
        <main className="page-container">

            {/* Welcome section */}
            <section className="hero-section">
                <div>
                    <p className="eyebrow">
                        YOUR PRODUCTIVITY SPACE
                    </p>

                    <h1>
                        Make room for <span>what matters.</span>
                    </h1>

                    <p className="hero-description">
                        Welcome back, {user.name}. Organize your tasks,
                        stay focused and make progress every day.
                    </p>
                </div>

                <div className="hero-note">
                    <span>✦</span>

                    One task at a time.

                    <button
                        type="button"
                        className="action-button edit-button"
                        onClick={handleLogout}
                        disabled={loggingOut}
                    >
                        {loggingOut ? "Logging out..." : "Logout"}
                    </button>
                </div>
            </section>

            {/* Statistics cards */}
            <section className="stats-grid">

                <div className="stat-card">
                    <div className="stat-icon icon-blue">▤</div>

                    <div>
                        <p>Total Tasks</p>
                        <h2>{todos.length}</h2>
                    </div>
                </div>

                <div className="stat-card">
                    <div className="stat-icon icon-orange">◷</div>

                    <div>
                        <p>Pending</p>
                        <h2>{pendingCount}</h2>
                    </div>
                </div>

                <div className="stat-card">
                    <div className="stat-icon icon-green">✓</div>

                    <div>
                        <p>Completed</p>
                        <h2>{completedCount}</h2>
                    </div>
                </div>

            </section>

            {/* Notifications */}
            {error && (
                <div
                    className="notification error-message"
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

            {notice && (
                <div className="notification success-message">
                    {notice}

                    <button
                        type="button"
                        onClick={() => setNotice("")}
                    >
                        ×
                    </button>
                </div>
            )}

            {/* Main workspace */}
            <section className="workspace-grid">

                {/* Add / Edit Form */}
                <TaskForm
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
                    estimatedMinutes={estimatedMinutes}
                    setEstimatedMinutes={setEstimatedMinutes}
                    pendingFiles={pendingFiles}
                    pendingAttachmentError={pendingAttachmentError}
                    uploadingAttachments={uploadingAttachments}
                    retryTodoId={retryTodoId}
                    retryError={retryError}
                    onAddPendingFiles={onAddPendingFiles}
                    onRemovePendingFile={onRemovePendingFile}
                    onRetryUpload={onRetryUpload}
                    today={today}
                    notificationPermission={notificationPermission}
                    formatReminderTime={formatReminderTime}
                    formatDueDate={formatDueDate}
                    TODO_CATEGORIES={TODO_CATEGORIES}
                    handleSubmit={handleSubmit}
                    handleCancel={handleCancel}
                    saving={saving}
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
                />
                {/* Today's Tasks */}
                <section className="panel tasks-panel">

                    <div className="tasks-heading">
                        <div>
                            <p className="eyebrow">STAY FOCUSED</p>
                            <h2>Today's Tasks</h2>
                        </div>

                        <button
                            type="button"
                            className="view-all-button"
                            onClick={() => navigateTo("/all-tasks")}
                        >
                            View All →
                        </button>
                    </div>

                    {loading ? (

                        <div className="empty-state">
                            <div className="loader"></div>
                            <p>Loading your tasks...</p>
                        </div>

                    ) : todaysTasks.length === 0 ? (

                        <div className="empty-state">
                            <div className="empty-icon">✓</div>
                            <h3>You're all caught up!</h3>
                            <p>No pending tasks due today.</p>
                        </div>

                    ) : (

                        <div className="todo-list">
                            {todaysTasks.map((todo) => (
                                <TodoCard
                                    key={todo.id}
                                    todo={todo}
                                    today={today}
                                    taskNumber={taskNumbers.get(todo.id)}
                                    updatingId={updatingId}
                                    deletingId={deletingId}
                                    onViewDetails={(task) =>
                                        navigateTo(`/tasks/${task.id}`)
                                    }
                                    onToggleComplete={handleToggleComplete}
                                    onEdit={handleEdit}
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
            </section>
        </main>
    );
}

export default Dashboard;
