import { useEffect, useState } from "react";
import { useFocus } from "../context/FocusContext";
import { useNotifications } from "../context/NotificationContext";
import { useTodos } from "../context/TodosContext";
import { formatClockTime } from "../utils/formatDuration";
import { formatUnreadBadge } from "../utils/notifications";

function Sidebar({ user, activePage, onNavigate, onLogout, loggingOut = false }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { activeSession, remainingSeconds } = useFocus();
  const { unreadCount } = useNotifications();
  const { trashCount } = useTodos();
  const unreadBadge = formatUnreadBadge(unreadCount);

  useEffect(() => {
    if (!sidebarOpen) return;

    const handleKeyDown = (event) => {
      if (event.key === "Escape") setSidebarOpen(false);
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [sidebarOpen]);

  const navigate = (path) => {
    onNavigate(path);
    setSidebarOpen(false);
  };

  const initials = user?.name
    ? user.name.trim().charAt(0).toUpperCase()
    : "U";
  const isSuperAdmin = user?.role === "super_admin";
  const isAdmin = isSuperAdmin || user?.role === "admin";

  return (
    <>
      <button
        type="button"
        className="sidebar-menu-toggle"
        aria-label={sidebarOpen ? "Close navigation menu" : "Open navigation menu"}
        aria-expanded={sidebarOpen}
        aria-controls="taskflow-sidebar"
        onClick={() => setSidebarOpen((open) => !open)}
        title={sidebarOpen ? "Close menu" : "Open menu"}
      >
        {sidebarOpen ? "×" : "☰"}
      </button>

      {sidebarOpen && (
        <button
          type="button"
          className="sidebar-backdrop"
          aria-label="Close navigation menu"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside id="taskflow-sidebar" className={`app-sidebar ${sidebarOpen ? "sidebar-open" : ""}`} aria-hidden={!sidebarOpen} inert={!sidebarOpen}>
        <button
          type="button"
          className="sidebar-brand"
          onClick={() => navigate("/")}
          aria-label="Go to TaskFlow dashboard"
        >
          <img
            src="/icon-192.png?v=taskflow-2"
            alt=""
            className="sidebar-brand-logo"
          />
          <span className="sidebar-brand-copy">
            <strong>TaskFlow</strong>
            <small>PERSONAL WORKSPACE</small>
          </span>
        </button>

        <div className="sidebar-section-label">WORKSPACE</div>
        <nav className="sidebar-nav" aria-label="Main navigation">
          <button
            type="button"
            className={`sidebar-nav-item ${activePage === "dashboard" ? "active" : ""}`}
            onClick={() => navigate("/")}
            aria-current={activePage === "dashboard" ? "page" : undefined}
          >
            <span className="sidebar-nav-icon" aria-hidden="true">▦</span>
            <span>Dashboard</span>
          </button>

          <button
            type="button"
            className={`sidebar-nav-item ${activePage === "all-tasks" ? "active" : ""}`}
            onClick={() => navigate("/all-tasks")}
            aria-current={activePage === "all-tasks" ? "page" : undefined}
          >
            <span className="sidebar-nav-icon" aria-hidden="true">☷</span>
            <span>All Tasks</span>
          </button>

          <button
            type="button"
            className={`sidebar-nav-item ${activePage === "recurring-tasks" ? "active" : ""}`}
            onClick={() => navigate("/recurring-tasks")}
            aria-current={activePage === "recurring-tasks" ? "page" : undefined}
          >
            <span className="sidebar-nav-icon" aria-hidden="true">↻</span>
            <span>Recurring Tasks</span>
          </button>

          <button
            type="button"
            className={`sidebar-nav-item ${activePage === "calendar" ? "active" : ""}`}
            onClick={() => navigate("/calendar")}
            aria-current={activePage === "calendar" ? "page" : undefined}
          >
            <span className="sidebar-nav-icon" aria-hidden="true">📅</span>
            <span>Calendar</span>
          </button>

          <button
            type="button"
            className={`sidebar-nav-item ${activePage === "focus" ? "active" : ""}`}
            onClick={() => navigate("/focus")}
            aria-current={activePage === "focus" ? "page" : undefined}
          >
            <span className="sidebar-nav-icon" aria-hidden="true">⏱</span>
            <span>Focus Mode</span>
            {activeSession && (
              <span
                style={{
                  marginLeft: "auto",
                  fontSize: "11px",
                  fontWeight: 700,
                  padding: "2px 7px",
                  borderRadius: "999px",
                  background: "var(--tf-accent-soft)",
                  color: "var(--tf-primary)",
                }}
              >
                {activeSession.status === "paused"
                  ? "Paused"
                  : formatClockTime(remainingSeconds)}
              </span>
            )}
          </button>

          <button
            type="button"
            className={`sidebar-nav-item ${activePage === "analytics" ? "active" : ""}`}
            onClick={() => navigate("/analytics")}
            aria-current={activePage === "analytics" ? "page" : undefined}
          >
            <span className="sidebar-nav-icon" aria-hidden="true">▥</span>
            <span>Analytics</span>
            {/* <span className="sidebar-nav-soon">NEW</span> */}
          </button>

          <button
            type="button"
            className={`sidebar-nav-item ${activePage === "activities" ? "active" : ""}`}
            onClick={() => navigate("/activities")}
            aria-current={activePage === "activities" ? "page" : undefined}
          >
            <span className="sidebar-nav-icon" aria-hidden="true">▦</span>
            <span>Activities</span>
          </button>

          <button
            type="button"
            className={`sidebar-nav-item ${activePage === "notifications" ? "active" : ""}`}
            onClick={() => navigate("/notifications")}
            aria-current={activePage === "notifications" ? "page" : undefined}
          >
            <span className="sidebar-nav-icon" aria-hidden="true">🔔</span>
            <span>Notifications</span>
            {unreadBadge && (
              <span
                style={{
                  marginLeft: "auto",
                  fontSize: "11px",
                  fontWeight: 700,
                  padding: "2px 7px",
                  borderRadius: "999px",
                  background: "var(--tf-accent-soft)",
                  color: "var(--tf-primary)",
                }}
              >
                {unreadBadge}
              </span>
            )}
          </button>

          <button
            type="button"
            className={`sidebar-nav-item ${activePage === "trash" ? "active" : ""}`}
            onClick={() => navigate("/trash")}
            aria-current={activePage === "trash" ? "page" : undefined}
          >
            <span className="sidebar-nav-icon" aria-hidden="true">🗑</span>
            <span>Trash</span>
            {trashCount > 0 && (
              <span
                style={{
                  marginLeft: "auto",
                  fontSize: "11px",
                  fontWeight: 700,
                  padding: "2px 7px",
                  borderRadius: "999px",
                  background: "var(--tf-accent-soft)",
                  color: "var(--tf-primary)",
                }}
              >
                {trashCount}
              </span>
            )}
          </button>
        </nav>

        <div className="sidebar-section-label sidebar-account-label">ACCOUNT</div>
        <nav className="sidebar-nav" aria-label="Account navigation">
          <button
            type="button"
            className={`sidebar-nav-item ${activePage === "settings" ? "active" : ""}`}
            onClick={() => navigate("/settings")}
            aria-current={activePage === "settings" ? "page" : undefined}
          >
            <span className="sidebar-nav-icon" aria-hidden="true">⚙</span>
            <span>Profile &amp; Settings</span>
          </button>

          <button
            type="button"
            className={`sidebar-nav-item ${activePage === "about" ? "active" : ""}`}
            onClick={() => navigate("/about")}
            aria-current={activePage === "about" ? "page" : undefined}
          >
            <span className="sidebar-nav-icon" aria-hidden="true">
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="9" />
                <line x1="12" y1="16" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12.01" y2="8" />
              </svg>
            </span>
            <span>About TaskFlow</span>
          </button>

          <button
            type="button"
            className={`sidebar-nav-item ${activePage === "contact" ? "active" : ""}`}
            onClick={() => navigate("/contact")}
            aria-current={activePage === "contact" ? "page" : undefined}
          >
            <span className="sidebar-nav-icon" aria-hidden="true">
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
              </svg>
            </span>
            <span>Contact &amp; Feedback</span>
          </button>
        </nav>

        {isAdmin && (
          <>
            <div className="sidebar-section-label sidebar-account-label">
              ADMINISTRATION
            </div>
            <nav className="sidebar-nav" aria-label="Admin navigation">
              <button
                type="button"
                className={`sidebar-nav-item ${
                  activePage === "admin-overview" ? "active" : ""
                }`}
                onClick={() => navigate("/admin")}
                aria-current={activePage === "admin-overview" ? "page" : undefined}
              >
                <span className="sidebar-nav-icon" aria-hidden="true">
                  <svg
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect x="3" y="3" width="7" height="7" rx="1.5" />
                    <rect x="14" y="3" width="7" height="7" rx="1.5" />
                    <rect x="14" y="14" width="7" height="7" rx="1.5" />
                    <rect x="3" y="14" width="7" height="7" rx="1.5" />
                  </svg>
                </span>
                <span>Overview</span>
              </button>

              <button
                type="button"
                className={`sidebar-nav-item ${
                  activePage === "admin-feedback" ? "active" : ""
                }`}
                onClick={() => navigate("/admin/feedback")}
                aria-current={activePage === "admin-feedback" ? "page" : undefined}
              >
                <span className="sidebar-nav-icon" aria-hidden="true">
                  <svg
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
                    <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
                  </svg>
                </span>
                <span>Feedback Inbox</span>
              </button>

              <button
                type="button"
                className={`sidebar-nav-item ${
                  activePage === "admin-users" ? "active" : ""
                }`}
                onClick={() => navigate("/admin/users")}
                aria-current={activePage === "admin-users" ? "page" : undefined}
              >
                <span className="sidebar-nav-icon" aria-hidden="true">
                  <svg
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                </span>
                <span>User Management</span>
              </button>

              <button
                type="button"
                className={`sidebar-nav-item ${
                  activePage === "admin-security-logs" ? "active" : ""
                }`}
                onClick={() => navigate("/admin/security-logs")}
                aria-current={
                  activePage === "admin-security-logs" ? "page" : undefined
                }
              >
                <span className="sidebar-nav-icon" aria-hidden="true">
                  <svg
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                </span>
                <span>Security &amp; Access Logs</span>
              </button>

              <button
                type="button"
                className={`sidebar-nav-item ${
                  activePage === "admin-system-health" ? "active" : ""
                }`}
                onClick={() => navigate("/admin/system-health")}
                aria-current={
                  activePage === "admin-system-health" ? "page" : undefined
                }
              >
                <span className="sidebar-nav-icon" aria-hidden="true">
                  <svg
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
                  </svg>
                </span>
                <span>System Health</span>
              </button>

              {isSuperAdmin && (
                <button
                  type="button"
                  className={`sidebar-nav-item ${
                    activePage === "admin-management" ? "active" : ""
                  }`}
                  onClick={() => navigate("/admin/manage-admins")}
                  aria-current={
                    activePage === "admin-management" ? "page" : undefined
                  }
                >
                  <span className="sidebar-nav-icon" aria-hidden="true">
                    <svg
                      width="17"
                      height="17"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                    </svg>
                  </span>
                  <span>Admin Management</span>
                </button>
              )}
            </nav>
          </>
        )}

        <div className="sidebar-spacer" />

        <div className="sidebar-user-card">
          <div className="sidebar-user-avatar">
            {user?.profile_image_url ? (
              <img src={user.profile_image_url} alt="" />
            ) : (
              <span>{initials}</span>
            )}
          </div>
          <div className="sidebar-user-copy">
            <strong title={user?.name || "User"}>{user?.name || "User"}</strong>
            <small title={user?.email || ""}>{user?.email || ""}</small>
          </div>
        </div>

        <button
          type="button"
          className="sidebar-logout"
          disabled={loggingOut}
          onClick={() => {
            if (loggingOut) return;
            setSidebarOpen(false);
            onLogout();
          }}
        >
          <span className="sidebar-nav-icon" aria-hidden="true">↪</span>
          <span>{loggingOut ? "Logging out..." : "Logout"}</span>
        </button>
      </aside>
    </>
  );
}

export default Sidebar;
