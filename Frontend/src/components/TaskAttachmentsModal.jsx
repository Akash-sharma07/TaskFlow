import { useEffect } from "react";
import TaskAttachments from "./TaskAttachments";

function TaskAttachmentsModal({ todo, onClose, onAttachmentsChanged }) {
    useEffect(() => {
        if (!todo) return () => {};
        const handleKeyDown = (event) => {
            if (event.key === "Escape") {
                if (document.querySelector('[data-preview-modal="true"]')) {
                    return;
                }
                onClose();
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [onClose, todo]);

    if (!todo) return null;

    return (
        <div
            className="attachment-preview-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={`Attachments for ${todo.title}`}
            onClick={onClose}
        >
            <div
                className="attachment-preview-modal attachment-manager-modal"
                onClick={(event) => event.stopPropagation()}
            >
                <div className="attachment-preview-header">
                    <h3 className="attachment-preview-title" title={todo.title}>
                        Attachments — {todo.title}
                    </h3>
                    <button
                        type="button"
                        className="attachment-action-btn"
                        onClick={onClose}
                        aria-label="Close attachments modal"
                    >
                        Close
                    </button>
                </div>

                <div className="attachment-manager-modal-body">
                    <TaskAttachments
                        todoId={todo.id}
                        mode="persisted"
                        compact={true}
                        onAttachmentsChanged={onAttachmentsChanged}
                    />
                </div>
            </div>
        </div>
    );
}

export default TaskAttachmentsModal;
