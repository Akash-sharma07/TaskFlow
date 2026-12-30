import { useEffect, useRef, useState } from "react";
import { useTheme } from "../context/ThemeContext";
import NotificationBell from "./NotificationBell";
import "./Header.css";

function MoonIcon() {
    return (
        <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </svg>
    );
}

function SunIcon() {
    return (
        <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2" />
            <path d="M12 20v2" />
            <path d="m4.93 4.93 1.41 1.41" />
            <path d="m17.66 17.66 1.41 1.41" />
            <path d="M2 12h2" />
            <path d="M20 12h2" />
            <path d="m6.34 17.66-1.41 1.41" />
            <path d="m19.07 4.93-1.41 1.41" />
        </svg>
    );
}

function UserEditIcon() {
    return (
        <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
            <circle cx="12" cy="7" r="4" />
        </svg>
    );
}

function SettingsIcon() {
    return (
        <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
    );
}

function LogoutIcon() {
    return (
        <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <polyline points="16 17 21 12 16 7" />
            <line x1="21" y1="12" x2="9" y2="12" />
        </svg>
    );
}

function Header({ totalTodos, user, activePage, onNavigate, onLogout, loggingOut = false }) {
    const { resolvedTheme, setTheme } = useTheme();
    const [menuOpen, setMenuOpen] = useState(false);

    const wrapperRef = useRef(null);
    const triggerRef = useRef(null);

    const isDark = resolvedTheme === "dark";
    const themeTooltip = isDark ? "Switch to Light Mode" : "Switch to Dark Mode";

    const handleToggleTheme = () => {
        setTheme(isDark ? "light" : "dark");
    };

    useEffect(() => {
        if (!menuOpen) return () => {};

        const handleOutsidePointerDown = (event) => {
            if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
                setMenuOpen(false);
            }
        };

        const handleKeyDown = (event) => {
            if (event.key === "Escape") {
                setMenuOpen(false);
                triggerRef.current?.focus();
            }
        };

        const handlePopState = () => {
            setMenuOpen(false);
        };

        document.addEventListener("pointerdown", handleOutsidePointerDown);
        window.addEventListener("keydown", handleKeyDown);
        window.addEventListener("popstate", handlePopState);

        return () => {
            document.removeEventListener("pointerdown", handleOutsidePointerDown);
            window.removeEventListener("keydown", handleKeyDown);
            window.removeEventListener("popstate", handlePopState);
        };
    }, [menuOpen]);

    const handleNavigateProfile = () => {
        setMenuOpen(false);
        if (onNavigate) {
            onNavigate("/settings");
        }
    };

    const handleNavigateAccountSettings = () => {
        setMenuOpen(false);
        if (onNavigate) {
            onNavigate("/settings");
            window.requestAnimationFrame(() => {
                window.setTimeout(() => {
                    const securitySection = document.getElementById(
                        "settings-account-security"
                    );
                    securitySection?.scrollIntoView({
                        behavior: "smooth",
                        block: "start",
                    });
                }, 40);
            });
        }
    };

    const handleLogoutClick = () => {
        if (loggingOut) return;
        setMenuOpen(false);
        if (onLogout) {
            onLogout();
        }
    };

    const initials = user?.name
        ? user.name.trim().charAt(0).toUpperCase()
        : "U";

    return (
        <header className="site-header">
            <div className="header-inner">
                <div className="header-page-title">
                    <span className="online-dot" />
                    <span>My Workspace</span>
                </div>

                <div className="header-right-cluster">
                    <div className="header-count">
                        {totalTodos} {totalTodos === 1 ? "Task" : "Tasks"}
                    </div>

                    <NotificationBell onNavigate={onNavigate} />

                    <button
                        type="button"
                        className="header-theme-toggle"
                        onClick={handleToggleTheme}
                        title={themeTooltip}
                        aria-label={themeTooltip}
                    >
                        {isDark ? <SunIcon /> : <MoonIcon />}
                    </button>

                    <div className="header-profile-wrapper" ref={wrapperRef}>
                        <button
                            ref={triggerRef}
                            type="button"
                            className="header-avatar-trigger"
                            onClick={() => setMenuOpen((prev) => !prev)}
                            aria-haspopup="menu"
                            aria-expanded={menuOpen}
                            aria-label="Open profile menu"
                            title={user?.name || "Profile menu"}
                        >
                            {user?.profile_image_url ? (
                                <img
                                    src={user.profile_image_url}
                                    alt={user.name ? `${user.name} avatar` : "User avatar"}
                                />
                            ) : (
                                <span>{initials}</span>
                            )}
                        </button>

                        {menuOpen && (
                            <div
                                className="header-profile-dropdown"
                                role="menu"
                                aria-label="User profile and account actions"
                            >
                                <div className="header-dropdown-user">
                                    <div className="header-dropdown-avatar">
                                        {user?.profile_image_url ? (
                                            <img
                                                src={user.profile_image_url}
                                                alt=""
                                            />
                                        ) : (
                                            <span>{initials}</span>
                                        )}
                                    </div>
                                    <div className="header-dropdown-user-info">
                                        <span
                                            className="header-dropdown-name"
                                            title={user?.name || "User"}
                                        >
                                            {user?.name || "User"}
                                        </span>
                                        <span
                                            className="header-dropdown-email"
                                            title={user?.email || ""}
                                        >
                                            {user?.email || ""}
                                        </span>
                                    </div>
                                </div>

                                <div className="header-dropdown-divider" />

                                <button
                                    type="button"
                                    role="menuitem"
                                    className={`header-dropdown-item ${
                                        activePage === "settings" ? "is-active" : ""
                                    }`}
                                    onClick={handleNavigateProfile}
                                >
                                    <span className="header-dropdown-icon">
                                        <UserEditIcon />
                                    </span>
                                    <span>View / Edit Profile</span>
                                </button>

                                <button
                                    type="button"
                                    role="menuitem"
                                    className="header-dropdown-item"
                                    onClick={handleNavigateAccountSettings}
                                >
                                    <span className="header-dropdown-icon">
                                        <SettingsIcon />
                                    </span>
                                    <span>Account Settings</span>
                                </button>

                                <div className="header-dropdown-divider" />

                                <button
                                    type="button"
                                    role="menuitem"
                                    className="header-dropdown-item is-danger"
                                    disabled={loggingOut}
                                    onClick={handleLogoutClick}
                                >
                                    <span className="header-dropdown-icon">
                                        <LogoutIcon />
                                    </span>
                                    <span>{loggingOut ? "Logging out..." : "Logout"}</span>
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </header>
    );
}

export default Header;
