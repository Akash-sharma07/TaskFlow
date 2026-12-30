import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import api from "../lib/api";
import "./TaskAttachments.css";

export const ALLOWED_EXTENSIONS = [
    "pdf",
    "doc",
    "docx",
    "txt",
    "jpg",
    "jpeg",
    "png",
    "webp",
    "xls",
    "xlsx",
    "csv",
    "ppt",
    "pptx",
];
export const MAX_SIZE_BYTES = 10 * 1024 * 1024;
export const ACCEPT_ATTR = ALLOWED_EXTENSIONS.map((ext) => `.${ext}`).join(",");

function getErrorMessage(error, fallback) {
    const validationErrors = error.response?.data?.errors;
    if (validationErrors) {
        const firstError = Object.values(validationErrors).flat()[0];
        if (firstError) return firstError;
    }
    return error.response?.data?.message || error.message || fallback;
}

async function extractBlobErrorMessage(error, fallback, action = "preview") {
    const status = error?.response?.status;
    if (status === 401) {
        return "Your session has expired. Please sign in again.";
    }
    if (status === 403) {
        return `You do not have permission to ${action} this attachment.`;
    }
    if (status === 404) {
        return "This attachment could not be found.";
    }
    if (status === 415) {
        return action === "preview"
            ? "This file type cannot be previewed in the browser. You can still download it."
            : "This file type is not supported for download.";
    }

    const data = error?.response?.data;
    if (data instanceof Blob) {
        try {
            const rawText = await data.text();
            const parsed = JSON.parse(rawText);
            if (typeof parsed?.message === "string" && parsed.message.trim()) {
                return parsed.message;
            }
        } catch {
            // Fall through to safe fallback when error blob is not JSON.
        }
    }

    if (typeof data?.message === "string" && data.message.trim()) {
        return data.message;
    }

    return fallback;
}

export function formatFileSize(bytes) {
    const safe = Math.max(0, Number(bytes) || 0);
    if (safe < 1024) return `${safe} B`;
    const kb = safe / 1024;
    if (kb < 1024) return `${kb.toFixed(1)} KB`;
    return `${(kb / 1024).toFixed(2)} MB`;
}

export function validateAttachmentFiles(fileList) {
    const files = Array.from(fileList || []);
    const valid = [];
    const errors = [];

    for (const file of files) {
        const ext = String(file.name.split(".").pop() || "").toLowerCase();
        if (!ALLOWED_EXTENSIONS.includes(ext)) {
            errors.push(
                `"${file.name}" is unsupported. Allowed: PDF, DOC, DOCX, TXT, JPG, JPEG, PNG, WebP, XLS, XLSX, CSV, PPT, PPTX.`
            );
            continue;
        }
        if (file.size > MAX_SIZE_BYTES) {
            errors.push(`"${file.name}" exceeds the 10 MB maximum file size.`);
            continue;
        }
        if (file.size === 0) {
            errors.push(`"${file.name}" is empty and cannot be uploaded.`);
            continue;
        }
        valid.push(file);
    }

    return { valid, errors };
}

function formatUploadDate(isoString) {
    if (!isoString) return "";
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
    }).format(date);
}

function getFileTypeMeta(extension) {
    const ext = String(extension || "").toLowerCase();
    if (ext === "pdf") return { label: "PDF", kind: "pdf" };
    if (ext === "doc" || ext === "docx") return { label: ext.toUpperCase(), kind: "doc" };
    if (ext === "xls" || ext === "xlsx" || ext === "csv") return { label: ext.toUpperCase(), kind: "sheet" };
    if (ext === "ppt" || ext === "pptx") return { label: ext.toUpperCase(), kind: "slide" };
    if (["jpg", "jpeg", "png", "webp"].includes(ext)) return { label: ext === "jpeg" ? "JPG" : ext.toUpperCase(), kind: "image" };
    return { label: ext.toUpperCase() || "FILE", kind: "text" };
}

function PaperclipIcon() {
    return (
        <svg
            width="14"
            height="14"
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

function TaskAttachments({
    todoId = null,
    mode = "persisted", // "persisted" | "form-draft" | "form-edit"
    compact = false,
    onAttachmentsChanged,
    pendingFiles = [],
    onAddPendingFiles,
    onRemovePendingFile,
    pendingError = "",
    uploadingPending = false,
    retryTodoId = null,
    retryError = "",
    onRetryUpload,
}) {
    const isFormMode = mode === "form-draft" || mode === "form-edit";
    const shouldFetchPersisted =
        Boolean(todoId) && (mode === "persisted" || mode === "form-edit");

    const [attachments, setAttachments] = useState([]);
    const [loading, setLoading] = useState(shouldFetchPersisted);
    const [uploading, setUploading] = useState(false);
    const [uploadProgress, setUploadProgress] = useState(0);
    const [deletingId, setDeletingId] = useState(null);
    const [downloadingId, setDownloadingId] = useState(null);
    const [previewLoadingId, setPreviewLoadingId] = useState(null);
    const [isDragging, setIsDragging] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    const [previewModal, setPreviewModal] = useState(null);
    const [previewZoom, setPreviewZoom] = useState(1);
    const [previewBaseWidth, setPreviewBaseWidth] = useState(null);
    const fileInputRef = useRef(null);
    const previewCacheRef = useRef(new Map());
    const previewRequestSeqRef = useRef(0);

    const revokeCachedPreviewUrl = useCallback((attachmentId) => {
        const existingUrl = previewCacheRef.current.get(attachmentId);
        if (existingUrl) {
            URL.revokeObjectURL(existingUrl);
            previewCacheRef.current.delete(attachmentId);
        }
    }, []);

    const clearAllCachedPreviews = useCallback(() => {
        previewCacheRef.current.forEach((url) => {
            URL.revokeObjectURL(url);
        });
        previewCacheRef.current.clear();
    }, []);

    useEffect(() => {
        return () => {
            clearAllCachedPreviews();
        };
    }, [clearAllCachedPreviews]);

    const closePreview = useCallback(() => {
        previewRequestSeqRef.current += 1;
        setPreviewLoadingId(null);
        setPreviewZoom(1);
        setPreviewBaseWidth(null);
        setPreviewModal(null);
    }, []);

    useEffect(() => {
        if (!previewModal) return () => {};
        const onKeyDown = (event) => {
            if (event.key === "Escape") closePreview();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [closePreview, previewModal]);

    const fetchAttachments = useCallback(async () => {
        if (!shouldFetchPersisted || !todoId) return;
        setLoading(true);
        try {
            const response = await api.get(`/api/todos/${todoId}/attachments`);
            setAttachments(
                Array.isArray(response.data?.attachments)
                    ? response.data.attachments
                    : []
            );
            setError("");
        } catch (err) {
            setError(getErrorMessage(err, "Unable to load attachments."));
        } finally {
            setLoading(false);
        }
    }, [shouldFetchPersisted, todoId]);

    useEffect(() => {
        if (shouldFetchPersisted) {
            fetchAttachments();
        }
    }, [fetchAttachments, shouldFetchPersisted]);

    const handleUploadFiles = async (fileList) => {
        const { valid, errors } = validateAttachmentFiles(fileList);
        const validationError = errors.length > 0 ? errors[0] : "";
        if (valid.length === 0 || uploading) {
            if (validationError) setError(validationError);
            if (fileInputRef.current) fileInputRef.current.value = "";
            return;
        }

        setError(validationError);
        setNotice("");

        const formData = new FormData();
        valid.forEach((file) => {
            formData.append("files[]", file);
        });

        setUploading(true);
        setUploadProgress(0);

        try {
            const response = await api.post(
                `/api/todos/${todoId}/attachments`,
                formData,
                {
                    headers: { "Content-Type": "multipart/form-data" },
                    onUploadProgress: (progressEvent) => {
                        if (progressEvent.total) {
                            setUploadProgress(
                                Math.round(
                                    (progressEvent.loaded / progressEvent.total) * 100
                                )
                            );
                        }
                    },
                }
            );

            await fetchAttachments();
            if (onAttachmentsChanged) {
                await onAttachmentsChanged();
            }
            if (validationError) {
                setError(validationError);
            }
            setNotice(
                validationError
                    ? `Uploaded ${valid.length} valid file(s). Some files were skipped.`
                    : response.data?.message || "Attachments uploaded successfully."
            );
        } catch (err) {
            setError(getErrorMessage(err, "Failed to upload attachments."));
        } finally {
            setUploading(false);
            setUploadProgress(0);
            if (fileInputRef.current) {
                fileInputRef.current.value = "";
            }
        }
    };

    const handleFormFileSelect = (event) => {
        const fileList = event.target.files;
        if (onAddPendingFiles && fileList?.length) {
            onAddPendingFiles(fileList);
        }
        event.target.value = "";
    };

    const handleDownload = async (attachment) => {
        if (downloadingId) return;
        setDownloadingId(attachment.id);
        setError("");

        try {
            const response = await api.get(
                `/api/attachments/${attachment.id}/download`,
                { responseType: "blob" }
            );
            const blobUrl = URL.createObjectURL(response.data);
            const link = document.createElement("a");
            link.href = blobUrl;
            link.download = attachment.original_name || "attachment";
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
        } catch (err) {
            const friendlyMessage = await extractBlobErrorMessage(
                err,
                "Unable to download attachment.",
                "download"
            );
            setError(friendlyMessage);
        } finally {
            setDownloadingId(null);
        }
    };

    const handlePreview = async (attachment, { forceRefresh = false } = {}) => {
        if (!attachment.is_previewable) return;

        const requestSeq = ++previewRequestSeqRef.current;
        setError("");
        setPreviewZoom(1);
        setPreviewBaseWidth(null);

        if (forceRefresh) {
            revokeCachedPreviewUrl(attachment.id);
        }

        const cachedUrl = previewCacheRef.current.get(attachment.id);
        if (cachedUrl) {
            setPreviewLoadingId(null);
            setPreviewModal({
                attachment,
                url: cachedUrl,
                status: "ready",
                error: "",
            });
            return;
        }

        setPreviewLoadingId(attachment.id);
        setPreviewModal({
            attachment,
            url: null,
            status: "loading",
            error: "",
        });

        try {
            const response = await api.get(
                `/api/attachments/${attachment.id}/preview`,
                { responseType: "blob" }
            );
            if (previewRequestSeqRef.current !== requestSeq) {
                return;
            }

            const headerMime = response.headers?.["content-type"]?.split(";")[0]?.trim()?.toLowerCase();
            if (
                headerMime === "application/json" ||
                headerMime === "text/html" ||
                headerMime === "text/plain"
            ) {
                throw new Error("UNEXPECTED_TEXT_PREVIEW_RESPONSE");
            }

            const mime =
                headerMime ||
                attachment.mime_type ||
                response.data?.type ||
                "application/octet-stream";
            const typedBlob = new Blob([response.data], { type: mime });
            if (typedBlob.size === 0) {
                throw new Error("EMPTY_PREVIEW_BLOB");
            }

            const objectUrl = URL.createObjectURL(typedBlob);
            previewCacheRef.current.set(attachment.id, objectUrl);
            setPreviewModal({
                attachment,
                url: objectUrl,
                status: "ready",
                error: "",
            });
        } catch (err) {
            if (previewRequestSeqRef.current !== requestSeq) {
                return;
            }
            const friendlyMessage = await extractBlobErrorMessage(
                err,
                "Unable to preview attachment. You can still download the file.",
                "preview"
            );
            setPreviewModal({
                attachment,
                url: null,
                status: "error",
                error: friendlyMessage,
            });
        } finally {
            if (previewRequestSeqRef.current === requestSeq) {
                setPreviewLoadingId(null);
            }
        }
    };

    const handleZoomOut = () => {
        setPreviewZoom((prev) => Math.max(0.5, Number((prev - 0.25).toFixed(2))));
    };

    const handleZoomIn = () => {
        setPreviewZoom((prev) => Math.min(3, Number((prev + 0.25).toFixed(2))));
    };

    const handleZoomReset = () => {
        setPreviewZoom(1);
    };

    const handlePreviewItemKeyDown = (event, attachment) => {
        if (!attachment.is_previewable) return;
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            handlePreview(attachment);
        }
    };

    const handleRemove = async (attachment) => {
        if (deletingId) return;

        const confirmed = window.confirm(
            `Remove attachment "${attachment.original_name}"? This file will be permanently deleted.`
        );
        if (!confirmed) return;

        setDeletingId(attachment.id);
        setError("");
        setNotice("");

        try {
            const response = await api.delete(`/api/attachments/${attachment.id}`);
            revokeCachedPreviewUrl(attachment.id);
            if (previewModal?.attachment?.id === attachment.id) {
                closePreview();
            }
            setAttachments((prev) =>
                prev.filter((item) => item.id !== attachment.id)
            );
            if (onAttachmentsChanged) {
                await onAttachmentsChanged();
            }
            setNotice(response.data?.message || "Attachment removed successfully.");
        } catch (err) {
            setError(getErrorMessage(err, "Unable to remove attachment."));
            await fetchAttachments();
        } finally {
            setDeletingId(null);
        }
    };

    const previewModalNode =
        previewModal && typeof document !== "undefined"
            ? createPortal(
                  <div
                      className="attachment-preview-backdrop"
                      data-preview-modal="true"
                      role="dialog"
                      aria-modal="true"
                      aria-label={`Preview ${previewModal.attachment.original_name}`}
                      onClick={closePreview}
                  >
                      <div
                          className="attachment-preview-modal"
                          onClick={(event) => event.stopPropagation()}
                      >
                          <div className="attachment-preview-header">
                              <h3
                                  className="attachment-preview-title"
                                  title={previewModal.attachment.original_name}
                              >
                                  {previewModal.attachment.original_name}
                              </h3>
                              <div className="attachment-preview-header-actions">
                                  {previewModal.attachment.preview_type === "image" &&
                                      previewModal.status === "ready" && (
                                          <div
                                              className="attachment-preview-zoom-controls"
                                              aria-label="Image zoom controls"
                                          >
                                              <button
                                                  type="button"
                                                  className="attachment-action-btn"
                                                  onClick={handleZoomOut}
                                                  disabled={previewZoom <= 0.5}
                                                  aria-label="Zoom out"
                                                  title="Zoom out"
                                              >
                                                  -
                                              </button>
                                              <span className="attachment-preview-zoom-label">
                                                  {Math.round(previewZoom * 100)}%
                                              </span>
                                              <button
                                                  type="button"
                                                  className="attachment-action-btn"
                                                  onClick={handleZoomIn}
                                                  disabled={previewZoom >= 3}
                                                  aria-label="Zoom in"
                                                  title="Zoom in"
                                              >
                                                  +
                                              </button>
                                              <button
                                                  type="button"
                                                  className="attachment-action-btn"
                                                  onClick={handleZoomReset}
                                                  disabled={previewZoom === 1}
                                              >
                                                  Reset
                                              </button>
                                          </div>
                                      )}
                                  <button
                                      type="button"
                                      className="attachment-action-btn"
                                      disabled={
                                          downloadingId === previewModal.attachment.id
                                      }
                                      onClick={() =>
                                          handleDownload(previewModal.attachment)
                                      }
                                  >
                                      {downloadingId === previewModal.attachment.id
                                          ? "Downloading..."
                                          : "Download"}
                                  </button>
                                  <button
                                      type="button"
                                      className="attachment-action-btn"
                                      onClick={closePreview}
                                      aria-label="Close preview"
                                  >
                                      Close
                                  </button>
                              </div>
                          </div>

                          <div className="attachment-preview-body">
                              {previewModal.status === "loading" ? (
                                  <div className="attachment-preview-state">
                                      Loading preview...
                                  </div>
                              ) : previewModal.status === "error" ? (
                                  <div className="attachment-preview-state is-error">
                                      <p>{previewModal.error}</p>
                                      <button
                                          type="button"
                                          className="attachment-action-btn"
                                          onClick={() =>
                                              handlePreview(previewModal.attachment, {
                                                  forceRefresh: true,
                                              })
                                          }
                                      >
                                          Retry
                                      </button>
                                  </div>
                              ) : previewModal.attachment.preview_type === "image" ? (
                                  <div className="attachment-preview-image-stage">
                                      <img
                                          src={previewModal.url}
                                          alt={previewModal.attachment.original_name}
                                          className={`attachment-preview-image ${
                                              previewZoom > 1 ? "is-zoomed" : ""
                                          }`}
                                          style={
                                              previewZoom !== 1 && previewBaseWidth
                                                  ? {
                                                        width: `${Math.round(
                                                            previewBaseWidth *
                                                                previewZoom
                                                        )}px`,
                                                        height: "auto",
                                                        maxWidth: "none",
                                                        maxHeight: "none",
                                                    }
                                                  : undefined
                                          }
                                          onLoad={(event) => {
                                              if (
                                                  previewZoom === 1 &&
                                                  event.currentTarget.clientWidth > 0
                                              ) {
                                                  setPreviewBaseWidth(
                                                      event.currentTarget.clientWidth
                                                  );
                                              }
                                          }}
                                          onError={() => {
                                              revokeCachedPreviewUrl(
                                                  previewModal.attachment.id
                                              );
                                              setPreviewModal((prev) =>
                                                  prev
                                                      ? {
                                                            ...prev,
                                                            url: null,
                                                            status: "error",
                                                            error: "Unable to display this image preview. You can still download the original file.",
                                                        }
                                                      : null
                                              );
                                          }}
                                      />
                                  </div>
                              ) : (
                                  <iframe
                                      src={previewModal.url}
                                      title={previewModal.attachment.original_name}
                                      className="attachment-preview-pdf"
                                  />
                              )}
                          </div>
                      </div>
                  </div>,
                  document.body
              )
            : null;

    if (isFormMode) {
        return (
            <div className="attachments-form-box">
                <div className="attachments-form-header">
                    <span className="attachments-form-title">Attachments</span>
                    <button
                        type="button"
                        className="attachments-form-add-btn"
                        disabled={uploadingPending}
                        onClick={() => fileInputRef.current?.click()}
                    >
                        <PaperclipIcon />
                        <span>
                            {mode === "form-edit" ? "Add More Files" : "Add Files"}
                        </span>
                    </button>
                </div>

                <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept={ACCEPT_ATTR}
                    hidden
                    onChange={handleFormFileSelect}
                />

                {error && (
                    <div className="task-details-alert task-details-error" role="alert">
                        {error}
                    </div>
                )}
                {notice && (
                    <div className="task-details-alert task-details-success" role="status">
                        {notice}
                    </div>
                )}
                {pendingError && (
                    <div className="task-details-alert task-details-error" role="alert">
                        {pendingError}
                    </div>
                )}

                {retryTodoId && pendingFiles.length > 0 && (
                    <div className="attachments-retry-box" role="alert">
                        <span>
                            {retryError ||
                                "Task was saved, but some attachments failed to upload."}
                        </span>
                        <button
                            type="button"
                            className="attachments-retry-btn"
                            disabled={uploadingPending}
                            onClick={onRetryUpload}
                        >
                            {uploadingPending ? "Retrying..." : "Retry Upload"}
                        </button>
                    </div>
                )}

                {mode === "form-edit" && (
                    <>
                        <p className="attachments-form-subtitle">
                            Existing Attachments ({attachments.length})
                        </p>
                        {loading ? (
                            <p className="attachments-form-hint">Loading attachments...</p>
                        ) : attachments.length === 0 ? (
                            <p className="attachments-form-hint">
                                No files attached yet.
                            </p>
                        ) : (
                            <ul className="attachments-pending-list">
                                {attachments.map((attachment) => (
                                    <li
                                        key={attachment.id}
                                        className="attachments-pending-row"
                                    >
                                        <div
                                            className={`attachments-pending-info ${
                                                attachment.is_previewable
                                                    ? "is-clickable"
                                                    : ""
                                            }`}
                                            role={
                                                attachment.is_previewable
                                                    ? "button"
                                                    : undefined
                                            }
                                            tabIndex={
                                                attachment.is_previewable ? 0 : undefined
                                            }
                                            onClick={
                                                attachment.is_previewable
                                                    ? () => handlePreview(attachment)
                                                    : undefined
                                            }
                                            onKeyDown={(event) =>
                                                handlePreviewItemKeyDown(event, attachment)
                                            }
                                        >
                                            <span
                                                className="attachments-pending-name"
                                                title={attachment.original_name}
                                            >
                                                {attachment.original_name}
                                            </span>
                                            <span className="attachments-pending-size">
                                                {formatFileSize(attachment.size_bytes)}
                                            </span>
                                        </div>
                                        <div className="attachment-row-actions">
                                            {attachment.is_previewable && (
                                                <button
                                                    type="button"
                                                    className="attachment-action-btn"
                                                    disabled={previewLoadingId === attachment.id}
                                                    onClick={() => handlePreview(attachment)}
                                                >
                                                    Preview
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                className="attachment-action-btn"
                                                disabled={downloadingId === attachment.id}
                                                onClick={() => handleDownload(attachment)}
                                            >
                                                Download
                                            </button>
                                            <button
                                                type="button"
                                                className="attachments-pending-remove"
                                                disabled={deletingId === attachment.id}
                                                onClick={() => handleRemove(attachment)}
                                            >
                                                {deletingId === attachment.id ? "..." : "Remove"}
                                            </button>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        )}
                        <div className="attachments-section-divider" />
                    </>
                )}

                {pendingFiles.length > 0 && (
                    <>
                        {mode === "form-edit" && (
                            <p className="attachments-form-subtitle">
                                Ready to Upload on Save ({pendingFiles.length})
                            </p>
                        )}
                        <ul className="attachments-pending-list">
                            {pendingFiles.map((file, index) => (
                                <li
                                    key={`${file.name}-${file.size}-${index}`}
                                    className="attachments-pending-row"
                                >
                                    <div className="attachments-pending-info">
                                        <span
                                            className="attachments-pending-name"
                                            title={file.name}
                                        >
                                            {file.name}
                                        </span>
                                        <span className="attachments-pending-size">
                                            {formatFileSize(file.size)}
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        className="attachments-pending-remove"
                                        disabled={uploadingPending}
                                        onClick={() => onRemovePendingFile?.(index)}
                                    >
                                        Remove
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </>
                )}

                <p className="attachments-form-hint">
                    PDF, Word, Excel, PowerPoint, TXT, CSV, Images (max 10 MB each).
                </p>

                {previewModalNode}
            </div>
        );
    }

    return (
        <section
            className={`attachments-section ${compact ? "is-compact" : ""}`}
            aria-label="Task attachments"
        >
            <div className="attachments-heading">
                <div>
                    <p className="task-details-eyebrow">FILES &amp; DOCUMENTS</p>
                    <h2>Attachments ({attachments.length})</h2>
                </div>

                <button
                    type="button"
                    className="attachments-add-btn"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                >
                    {uploading ? "Uploading..." : "+ Add Attachment"}
                </button>
            </div>

            <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={ACCEPT_ATTR}
                hidden
                onChange={(event) => handleUploadFiles(event.target.files)}
            />

            <div
                className={`attachments-dropzone ${isDragging ? "is-dragging" : ""}`}
                onDragEnter={(event) => {
                    event.preventDefault();
                    setIsDragging(true);
                }}
                onDragOver={(event) => {
                    event.preventDefault();
                    setIsDragging(true);
                }}
                onDragLeave={(event) => {
                    event.preventDefault();
                    setIsDragging(false);
                }}
                onDrop={(event) => {
                    event.preventDefault();
                    setIsDragging(false);
                    handleUploadFiles(event.dataTransfer?.files);
                }}
            >
                <p className="attachments-dropzone-title">
                    Drag &amp; drop files here
                </p>
                <p className="attachments-dropzone-hint">
                    Supports PDF, Word, Excel, PowerPoint, TXT, CSV, and Images (JPG, PNG, WebP) up to 10 MB each.
                </p>
                <button
                    type="button"
                    className="attachments-browse-btn"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                >
                    Browse Files
                </button>
            </div>

            {uploading && (
                <div className="attachments-progress-wrap" role="status">
                    <span className="attachments-progress-label">
                        Uploading attachments... {uploadProgress}%
                    </span>
                    <div className="attachments-progress-track">
                        <div
                            className="attachments-progress-fill"
                            style={{ width: `${uploadProgress}%` }}
                        />
                    </div>
                </div>
            )}

            {error && (
                <div className="task-details-alert task-details-error" role="alert">
                    {error}
                </div>
            )}
            {notice && (
                <div className="task-details-alert task-details-success" role="status">
                    {notice}
                </div>
            )}

            {loading ? (
                <div className="attachments-empty-state">Loading attachments...</div>
            ) : attachments.length === 0 ? (
                <div className="attachments-empty-state">
                    No attachments yet. Upload files to keep everything related to this task in one place.
                </div>
            ) : (
                <ul className="attachments-list">
                    {attachments.map((attachment) => {
                        const typeMeta = getFileTypeMeta(attachment.extension);
                        return (
                            <li key={attachment.id} className="attachment-row">
                                <div
                                    className={`attachment-row-main ${
                                        attachment.is_previewable ? "is-clickable" : ""
                                    }`}
                                    role={attachment.is_previewable ? "button" : undefined}
                                    tabIndex={attachment.is_previewable ? 0 : undefined}
                                    onClick={
                                        attachment.is_previewable
                                            ? () => handlePreview(attachment)
                                            : undefined
                                    }
                                    onKeyDown={(event) =>
                                        handlePreviewItemKeyDown(event, attachment)
                                    }
                                >
                                    <span
                                        className={`attachment-type-icon kind-${typeMeta.kind}`}
                                        aria-hidden="true"
                                    >
                                        {typeMeta.label}
                                    </span>

                                    <div className="attachment-row-info">
                                        <span
                                            className="attachment-filename"
                                            title={attachment.original_name}
                                        >
                                            {attachment.original_name}
                                        </span>
                                        <div className="attachment-meta">
                                            <span>{formatFileSize(attachment.size_bytes)}</span>
                                            {attachment.created_at && (
                                                <span>
                                                    Uploaded {formatUploadDate(attachment.created_at)}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                <div className="attachment-row-actions">
                                    {attachment.is_previewable && (
                                        <button
                                            type="button"
                                            className="attachment-action-btn"
                                            disabled={previewLoadingId === attachment.id}
                                            onClick={() => handlePreview(attachment)}
                                        >
                                            {previewLoadingId === attachment.id
                                                ? "Opening..."
                                                : "Preview"}
                                        </button>
                                    )}

                                    <button
                                        type="button"
                                        className="attachment-action-btn"
                                        disabled={downloadingId === attachment.id}
                                        onClick={() => handleDownload(attachment)}
                                    >
                                        {downloadingId === attachment.id
                                            ? "Downloading..."
                                            : "Download"}
                                    </button>

                                    <button
                                        type="button"
                                        className="attachment-action-btn is-danger"
                                        disabled={deletingId === attachment.id}
                                        onClick={() => handleRemove(attachment)}
                                    >
                                        {deletingId === attachment.id ? "Removing..." : "Remove"}
                                    </button>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            )}

            {previewModalNode}
        </section>
    );
}

export default TaskAttachments;

