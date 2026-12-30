import { useEffect, useRef, useState } from "react";
import "./TaskCardActions.css";

function PaperclipIcon({ size = 15 }) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
        </svg>
    );
}

function PencilIcon({ size = 15 }) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
            <path d="m15 5 4 4" />
        </svg>
    );
}

function TrashIcon({ size = 15 }) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d="M3 6h18" />
            <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
            <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
            <line x1="10" x2="10" y1="11" y2="17" />
            <line x1="14" x2="14" y1="11" y2="17" />
        </svg>
    );
}

function MoreVerticalIcon({ size = 15 }) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <circle cx="12" cy="5" r="1.2" fill="currentColor" />
            <circle cx="12" cy="12" r="1.2" fill="currentColor" />
            <circle cx="12" cy="19" r="1.2" fill="currentColor" />
        </svg>
    );
}

function EyeIcon({ size = 15 }) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
            <circle cx="12" cy="12" r="3" />
        </svg>
    );
}

function TaskCardActions({
    todo,
    deletingId,
    onViewDetails,
    onEdit,
    onDelete,
    onOpenAttachments,
}) {
    const [menuOpen, setMenuOpen] = useState(false);
    const wrapperRef = useRef(null);
    const triggerRef = useRef(null);

    const attachmentCount = Number(todo.attachments_count) || 0;
    const isDeleting = deletingId === todo.id;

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

    const runAndClose = (callback) => {
        setMenuOpen(false);
        if (callback) callback();
    };

    const handleAttach = (event) => {
        event.stopPropagation();
        runAndClose(() => onOpenAttachments?.(todo));
    };

    const handleEdit = (event) => {
        event.stopPropagation();
        runAndClose(() => onEdit?.(todo));
    };

    const handleDelete = (event) => {
        event.stopPropagation();
        if (isDeleting) return;
        runAndClose(() => onDelete?.(todo.id));
    };

    const handleViewDetails = (event) => {
        event.stopPropagation();
        runAndClose(() => onViewDetails?.(todo));
    };

    return (
        <div
            className="task-card-actions-bar"
            onClick={(event) => event.stopPropagation()}
        >
            <button
                type="button"
                className={`task-icon-btn ${attachmentCount > 0 ? "has-attachments" : ""}`}
                onClick={handleAttach}
                title={
                    attachmentCount > 0
                        ? `Add attachment (${attachmentCount} attached)`
                        : "Add attachment"
                }
                aria-label={
                    attachmentCount > 0
                        ? `Manage ${attachmentCount} attachments for ${todo.title}`
                        : `Add attachment to ${todo.title}`
                }
            >
                <PaperclipIcon />
                {attachmentCount > 0 && (
                    <span className="task-attach-count">{attachmentCount}</span>
                )}
            </button>

            <button
                type="button"
                className="task-icon-btn is-edit"
                onClick={handleEdit}
                title="Edit task"
                aria-label={`Edit ${todo.title}`}
            >
                <PencilIcon />
            </button>

            <button
                type="button"
                className="task-icon-btn is-delete"
                onClick={handleDelete}
                disabled={isDeleting}
                title="Delete task"
                aria-label={`Delete ${todo.title}`}
            >
                <TrashIcon />
            </button>

            <div className="task-more-menu-wrapper" ref={wrapperRef}>
                <button
                    ref={triggerRef}
                    type="button"
                    className={`task-icon-btn ${menuOpen ? "is-menu-active" : ""}`}
                    onClick={(event) => {
                        event.stopPropagation();
                        setMenuOpen((prev) => !prev);
                    }}
                    title="More actions"
                    aria-label={`More actions for ${todo.title}`}
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                >
                    <MoreVerticalIcon />
                </button>

                {menuOpen && (
                    <div
                        className="task-actions-dropdown"
                        role="menu"
                        aria-label="Task Actions"
                    >
                        <button
                            type="button"
                            role="menuitem"
                            className="task-actions-menu-item"
                            onClick={handleViewDetails}
                        >
                            <EyeIcon />
                            <span>View Details</span>
                        </button>

                        <button
                            type="button"
                            role="menuitem"
                            className="task-actions-menu-item"
                            onClick={handleEdit}
                        >
                            <PencilIcon />
                            <span>Edit</span>
                        </button>

                        <div className="task-actions-divider" />

                        <button
                            type="button"
                            role="menuitem"
                            className="task-actions-menu-item is-danger"
                            disabled={isDeleting}
                            onClick={handleDelete}
                        >
                            <TrashIcon />
                            <span>{isDeleting ? "Deleting..." : "Delete"}</span>
                        </button>

                        <div className="task-actions-divider" />

                        <button
                            type="button"
                            role="menuitem"
                            className="task-actions-menu-item"
                            onClick={handleAttach}
                        >
                            <PaperclipIcon />
                            <span>Add Attachment</span>
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}

export default TaskCardActions;
