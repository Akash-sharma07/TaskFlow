import "./About.css";

function FeatureIcon({ kind }) {
    const common = {
        width: 20,
        height: 20,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": "true",
    };

    switch (kind) {
        case "tasks":
            return (
                <svg {...common}>
                    <path d="M9 11l3 3L22 4" />
                    <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
                </svg>
            );
        case "calendar":
            return (
                <svg {...common}>
                    <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                    <line x1="16" y1="2" x2="16" y2="6" />
                    <line x1="8" y1="2" x2="8" y2="6" />
                    <line x1="3" y1="10" x2="21" y2="10" />
                    <path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01" />
                </svg>
            );
        case "focus":
            return (
                <svg {...common}>
                    <line x1="10" y1="2" x2="14" y2="2" />
                    <line x1="12" y1="14" x2="15" y2="11" />
                    <circle cx="12" cy="14" r="8" />
                </svg>
            );
        case "notifications":
            return (
                <svg {...common}>
                    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                    <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                </svg>
            );
        case "attachments":
            return (
                <svg {...common}>
                    <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                </svg>
            );
        case "analytics":
            return (
                <svg {...common}>
                    <line x1="18" y1="20" x2="18" y2="10" />
                    <line x1="12" y1="20" x2="12" y2="4" />
                    <line x1="6" y1="20" x2="6" y2="14" />
                </svg>
            );
        case "trash":
        default:
            return (
                <svg {...common}>
                    <polyline points="3 6 5 6 21 6" />
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                    <path d="M10 11v6M14 11v6" />
                </svg>
            );
    }
}

const TASKFLOW_FEATURES = [
    {
        id: "tasks",
        title: "Task Management",
        description:
            "Create, organize, prioritize and track your everyday tasks in one place.",
        tone: "primary",
    },
    {
        id: "calendar",
        title: "Calendar & Recurring Tasks",
        description:
            "Manage deadlines, visualize schedules and automate recurring tasks.",
        tone: "info",
    },
    {
        id: "focus",
        title: "Focus Mode",
        description:
            "Stay productive with Pomodoro sessions, focus tracking and dedicated work sessions.",
        tone: "warning",
    },
    {
        id: "notifications",
        title: "Notification Center",
        description:
            "Stay informed about task reminders, upcoming deadlines and important updates.",
        tone: "primary",
    },
    {
        id: "attachments",
        title: "Task Attachments",
        description:
            "Keep important documents, images and reference files connected to their tasks.",
        tone: "info",
    },
    {
        id: "analytics",
        title: "Analytics & Activity Tracking",
        description:
            "Understand your productivity through task statistics, activity history and progress reports.",
        tone: "success",
    },
    {
        id: "trash",
        title: "Trash & Restore",
        description:
            "Recover accidentally deleted tasks and manage deleted items.",
        tone: "neutral",
    },
];

function About({ onNavigate }) {
    return (
        <main className="page-container about-page">
            {/* Section 1 — Hero Introduction */}
            <section className="tf-surface-panel about-hero" aria-labelledby="about-hero-heading">
                <div className="about-brand-pill">
                    <img
                        src="/icon-192.png?v=taskflow-2"
                        alt=""
                        className="about-brand-mark"
                    />
                    <span>TaskFlow Workspace</span>
                </div>

                <h1 id="about-hero-heading" className="about-hero-title">
                    About TaskFlow
                </h1>

                <p className="about-hero-tagline">
                    Plan your day. Stay focused. Make progress.
                </p>

                <p className="about-hero-description">
                    TaskFlow is a personal productivity workspace designed to help you
                    organize everyday tasks, manage deadlines, stay focused and keep
                    track of your progress — all in one place.
                </p>
            </section>

            {/* Section 2 — Why TaskFlow? */}
            <section className="tf-surface-panel about-why" aria-labelledby="about-why-heading">
                <p className="tf-eyebrow">WHY TASKFLOW?</p>
                <h2 id="about-why-heading" className="about-section-heading">
                    Productivity, made simpler.
                </h2>
                <p className="about-section-copy">
                    Managing everyday responsibilities should not feel complicated.
                    TaskFlow brings your tasks, schedules, reminders and focus sessions
                    together in one organized workspace, helping you spend less time
                    organizing and more time getting things done.
                </p>
            </section>

            {/* Section 3 — What You Can Do with TaskFlow */}
            <section className="about-features-section" aria-labelledby="about-features-heading">
                <div className="about-section-header">
                    <p className="tf-eyebrow">WHAT YOU CAN DO WITH TASKFLOW</p>
                    <h2 id="about-features-heading" className="about-section-heading">
                        Everything you need to stay organized.
                    </h2>
                </div>

                <div className="about-features-grid">
                    {TASKFLOW_FEATURES.map((feature) => (
                        <article key={feature.id} className="about-feature-card">
                            <div className={`about-feature-icon tone-${feature.tone}`}>
                                <FeatureIcon kind={feature.id} />
                            </div>
                            <h3 className="about-feature-title">{feature.title}</h3>
                            <p className="about-feature-desc">{feature.description}</p>
                        </article>
                    ))}
                </div>
            </section>

            {/* Section 4 — Our Philosophy */}
            <section className="tf-surface-panel about-philosophy" aria-labelledby="about-philosophy-heading">
                <p className="tf-eyebrow">OUR PHILOSOPHY</p>
                <h2 id="about-philosophy-heading" className="about-section-heading">
                    Small steps. Big progress.
                </h2>
                <p className="about-section-copy">
                    We believe meaningful progress comes from consistent effort, better
                    organization and focusing on what matters. TaskFlow is designed to
                    make those everyday steps easier to manage, one task at a time.
                </p>
            </section>

            {/* Section 5 — Closing Section */}
            <section className="tf-surface-panel about-closing" aria-labelledby="about-closing-heading">
                <h2 id="about-closing-heading" className="about-closing-heading">
                    Make every day count.
                </h2>
                <p className="about-closing-copy">
                    Organize your responsibilities, focus on your priorities and keep
                    moving forward with TaskFlow.
                </p>
                <button
                    type="button"
                    className="primary-button about-cta-button"
                    onClick={() => onNavigate?.("/")}
                >
                    Go to Dashboard
                </button>
            </section>
        </main>
    );
}

export default About;
