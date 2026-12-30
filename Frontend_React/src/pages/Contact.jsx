import { useState } from "react";
import api from "../lib/api";
import "./Contact.css";

const CONTACT_CATEGORIES = [
    { value: "general", label: "General Inquiry" },
    { value: "feedback", label: "Feedback" },
    { value: "bug", label: "Bug Report" },
    { value: "feature", label: "Feature Request" },
];

const INFO_CARDS = [
    {
        id: "feedback",
        title: "Send Feedback",
        description: "Share your suggestions and ideas to help us improve.",
        tone: "primary",
    },
    {
        id: "bug",
        title: "Report a Bug",
        description: "Let us know about any issues or errors you encounter.",
        tone: "danger",
    },
    {
        id: "feature",
        title: "Request a Feature",
        description: "Suggest new features to make TaskFlow even better.",
        tone: "warning",
    },
    {
        id: "general",
        title: "General Inquiry",
        description: "Have a general question or need assistance?",
        tone: "info",
    },
];

function CategoryInfoIcon({ id }) {
    const common = {
        width: 19,
        height: 19,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": "true",
    };

    if (id === "feedback") {
        return (
            <svg {...common}>
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
        );
    }

    if (id === "bug") {
        return (
            <svg {...common}>
                <path d="m8 2 1.88 1.88" />
                <path d="M14.12 3.88 16 2" />
                <path d="M9 7.13v-1a3.003 3.003 0 1 1 6 0v1" />
                <path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6" />
                <path d="M12 20v-9" />
                <path d="M6.53 9C4.6 8.8 3 7.1 3 5" />
                <path d="M6 13H2" />
                <path d="M3 21c0-2.1 1.7-3.9 3.8-4" />
                <path d="M20.97 5c0 2.1-1.6 3.8-3.5 4" />
                <path d="M22 13h-4" />
                <path d="M17.2 17c2.1.1 3.8 1.9 3.8 4" />
            </svg>
        );
    }

    if (id === "feature") {
        return (
            <svg {...common}>
                <path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5" />
                <path d="M9 18h6" />
                <path d="M10 22h4" />
            </svg>
        );
    }

    return (
        <svg {...common}>
            <rect x="2" y="4" width="20" height="16" rx="2" />
            <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
        </svg>
    );
}

function getApiErrorMessage(error, fallback) {
    const validationErrors = error.response?.data?.errors;
    if (validationErrors) {
        const first = Object.values(validationErrors).flat()[0];
        if (first) return first;
    }
    return error.response?.data?.message || error.message || fallback;
}

function Contact() {
    const [category, setCategory] = useState("");
    const [subject, setSubject] = useState("");
    const [message, setMessage] = useState("");

    const [fieldErrors, setFieldErrors] = useState({});
    const [submitError, setSubmitError] = useState("");
    const [submittedSuccess, setSubmittedSuccess] = useState(false);
    const [submitting, setSubmitting] = useState(false);

    const validateForm = () => {
        const errors = {};
        const trimmedSubject = subject.trim();
        const trimmedMessage = message.trim();

        if (!CONTACT_CATEGORIES.some((item) => item.value === category)) {
            errors.category = "Please select a category.";
        }

        if (trimmedSubject.length < 5) {
            errors.subject = "Subject must be at least 5 characters.";
        } else if (trimmedSubject.length > 150) {
            errors.subject = "Subject cannot exceed 150 characters.";
        }

        if (trimmedMessage.length < 10) {
            errors.message = "Message must be at least 10 characters.";
        } else if (trimmedMessage.length > 3000) {
            errors.message = "Message cannot exceed 3000 characters.";
        }

        return errors;
    };

    const clearFieldError = (field) => {
        if (!fieldErrors[field]) return;
        setFieldErrors((prev) => {
            const next = { ...prev };
            delete next[field];
            return next;
        });
    };

    const handleSubmit = async (event) => {
        event.preventDefault();
        if (submitting) return;

        setSubmitError("");
        setSubmittedSuccess(false);

        const clientErrors = validateForm();
        if (Object.keys(clientErrors).length > 0) {
            setFieldErrors(clientErrors);
            return;
        }

        setFieldErrors({});
        setSubmitting(true);

        try {
            await api.post("/api/contact-messages", {
                category,
                subject: subject.trim(),
                message: message.trim(),
            });

            // Clear form fields only after backend confirms PostgreSQL storage
            setCategory("");
            setSubject("");
            setMessage("");
            setSubmittedSuccess(true);
        } catch (err) {
            const serverValidation = err.response?.data?.errors;
            if (serverValidation) {
                const mapped = {};
                if (serverValidation.category?.[0]) {
                    mapped.category = serverValidation.category[0];
                }
                if (serverValidation.subject?.[0]) {
                    mapped.subject = serverValidation.subject[0];
                }
                if (serverValidation.message?.[0]) {
                    mapped.message = serverValidation.message[0];
                }
                setFieldErrors(mapped);
            }
            setSubmitError(
                getApiErrorMessage(
                    err,
                    "Unable to submit your message right now. Please try again."
                )
            );
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <main className="page-container contact-page">
            <div className="contact-layout">
                {/* Left Column — Introduction and informational category cards */}
                <section className="contact-intro-col" aria-labelledby="contact-page-heading">
                    <div className="contact-intro-header">
                        <p className="tf-eyebrow">CONTACT &amp; FEEDBACK</p>
                        <h1 id="contact-page-heading">Get in Touch</h1>
                        <p className="contact-intro-description">
                            Have an idea, found an issue, or want to share feedback?
                            I&apos;d like to hear from you. Your suggestions help make
                            TaskFlow better.
                        </p>
                    </div>

                    <div className="contact-info-cards">
                        {INFO_CARDS.map((card) => (
                            <article key={card.id} className="contact-info-card">
                                <div className={`contact-info-icon tone-${card.tone}`}>
                                    <CategoryInfoIcon id={card.id} />
                                </div>
                                <div className="contact-info-copy">
                                    <h2>{card.title}</h2>
                                    <p>{card.description}</p>
                                </div>
                            </article>
                        ))}
                    </div>
                </section>

                {/* Right Column — Prominent Contact Form Card */}
                <section
                    className="tf-surface-panel contact-form-card"
                    aria-labelledby="contact-form-heading"
                >
                    <div className="contact-form-header">
                        <h2 id="contact-form-heading">Share Your Message</h2>
                        <p>
                            Select a category, provide a subject and describe your message.
                        </p>
                    </div>

                    {submittedSuccess && (
                        <div className="contact-success-card" role="status">
                            <strong>Thank you for reaching out!</strong>
                            <p>
                                Your message has been submitted successfully. I appreciate
                                your feedback.
                            </p>
                        </div>
                    )}

                    {submitError && (
                        <div className="notification error-message" role="alert">
                            {submitError}
                            <button
                                type="button"
                                aria-label="Dismiss error"
                                onClick={() => setSubmitError("")}
                            >
                                ×
                            </button>
                        </div>
                    )}

                    <form className="contact-form" onSubmit={handleSubmit} noValidate>
                        <div className="contact-field">
                            <label htmlFor="contact-category">
                                Category <span className="contact-required">*</span>
                            </label>
                            <select
                                id="contact-category"
                                value={category}
                                disabled={submitting}
                                aria-invalid={Boolean(fieldErrors.category)}
                                onChange={(event) => {
                                    setCategory(event.target.value);
                                    clearFieldError("category");
                                    setSubmittedSuccess(false);
                                }}
                                required
                            >
                                <option value="" disabled>
                                    Select a category...
                                </option>
                                {CONTACT_CATEGORIES.map((item) => (
                                    <option key={item.value} value={item.value}>
                                        {item.label}
                                    </option>
                                ))}
                            </select>
                            {fieldErrors.category && (
                                <p className="contact-field-error" role="alert">
                                    {fieldErrors.category}
                                </p>
                            )}
                        </div>

                        <div className="contact-field">
                            <label htmlFor="contact-subject">
                                Subject <span className="contact-required">*</span>
                            </label>
                            <input
                                id="contact-subject"
                                type="text"
                                maxLength={150}
                                placeholder="Brief summary of your message (5-150 characters)"
                                value={subject}
                                disabled={submitting}
                                aria-invalid={Boolean(fieldErrors.subject)}
                                onChange={(event) => {
                                    setSubject(event.target.value);
                                    clearFieldError("subject");
                                    setSubmittedSuccess(false);
                                }}
                                required
                            />
                            {fieldErrors.subject && (
                                <p className="contact-field-error" role="alert">
                                    {fieldErrors.subject}
                                </p>
                            )}
                        </div>

                        <div className="contact-field">
                            <label htmlFor="contact-message">
                                Your Message <span className="contact-required">*</span>
                            </label>
                            <textarea
                                id="contact-message"
                                rows={6}
                                maxLength={3000}
                                placeholder="Write your message, bug details, or feature suggestion..."
                                value={message}
                                disabled={submitting}
                                aria-invalid={Boolean(fieldErrors.message)}
                                onChange={(event) => {
                                    setMessage(event.target.value);
                                    clearFieldError("message");
                                    setSubmittedSuccess(false);
                                }}
                                required
                            />
                            <div className="contact-message-footer">
                                {fieldErrors.message ? (
                                    <p className="contact-field-error" role="alert">
                                        {fieldErrors.message}
                                    </p>
                                ) : (
                                    <span className="contact-message-hint">
                                        Minimum 10 characters
                                    </span>
                                )}
                                <span className="contact-char-count">
                                    {message.trim().length} / 3000
                                </span>
                            </div>
                        </div>

                        <button
                            type="submit"
                            className="primary-button contact-submit-btn"
                            disabled={submitting}
                        >
                            {submitting ? "Submitting..." : "Submit Message"}
                        </button>
                    </form>
                </section>
            </div>

            {/* Closing Tagline */}
            <footer className="contact-closing-tagline">
                <strong>Small steps. Big progress.</strong>
                <p>Your feedback helps us build a better productivity experience.</p>
            </footer>
        </main>
    );
}

export default Contact;

