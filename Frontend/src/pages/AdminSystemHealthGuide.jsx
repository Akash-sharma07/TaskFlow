import { useEffect } from "react";
import "../styles/admin-shared.css";
import "./AdminSystemHealthGuide.css";

const GUIDE_SECTIONS = [
    {
        id: "application",
        title: "1. Application Health",
        whatIsIt:
            "Application Health gives you one combined summary of whether TaskFlow as a whole is working smoothly for users.",
        whyMonitor:
            "Instead of checking every part individually, administrators can look at this top status to immediately see if the platform needs attention.",
        howItWorks:
            "TaskFlow evaluates database availability, file storage, background scheduling, queue processing, application modules, and recent errors together and assigns the highest active alert level.",
        statuses: [
            "Healthy — Core services and monitored modules are operating normally.",
            "Warning — TaskFlow is online, but a service is delayed, unverified (Unknown), or recorded a non-critical error recently.",
            "Critical — A required service or feature is unavailable or failing repeatedly and needs prompt escalation.",
        ],
        userImpact:
            "When Healthy, users experience normal performance. Warnings or Critical alerts identify which specific area may slow down or show errors.",
        adminAction:
            "Review whichever service, module, or incident is highlighted on System Health and report ongoing Critical alerts to the technical team.",
    },
    {
        id: "database",
        title: "2. Database Health",
        whatIsIt:
            "Database Availability checks whether TaskFlow can connect to and read from its main data store where tasks, users, schedules, and focus history live.",
        whyMonitor:
            "Almost every action in TaskFlow — signing in, loading tasks, saving subtasks, or checking notifications — relies on the database.",
        howItWorks:
            "TaskFlow runs a lightweight read-only check and measures how quickly the database responds without accessing any private user data.",
        statuses: [
            "Healthy — Connected and responding within normal speed.",
            "Warning — Connected, but responding more slowly than expected.",
            "Critical — Database cannot be reached.",
        ],
        userImpact:
            "If the database slows down, pages load slowly. If it is Critical, users cannot sign in, view tasks, or save updates.",
        adminAction:
            "If Warning appears, refresh once after a minute. If Critical persists, notify the technical team immediately with the exact time.",
    },
    {
        id: "storage",
        title: "3. Storage Health",
        whatIsIt:
            "Storage Health checks whether TaskFlow can safely save and read uploaded files such as task attachments and profile photos, and monitors free disk capacity where supported.",
        whyMonitor:
            "If file storage runs out of space or becomes read-only, users can no longer attach documents or view existing uploaded files.",
        howItWorks:
            "TaskFlow writes a tiny temporary verification file, reads it back to confirm integrity, deletes it immediately, and reads free space metrics when supported by the storage type.",
        statuses: [
            "Healthy — File read/write check passed and plenty of capacity remains.",
            "Warning — File storage works, but disk usage is high (85% or above).",
            "Critical — Storage check failed or disk space is critically full (95% or above).",
        ],
        userImpact:
            "Users may see errors when uploading attachments or changing profile pictures if storage fails.",
        adminAction:
            "Inform the technical team if storage space enters Warning or Critical so capacity can be expanded or cleaned up.",
    },
    {
        id: "scheduler",
        title: "4. Scheduler & Background Jobs",
        whatIsIt:
            "Checks whether TaskFlow's automatic background processes are running on schedule.",
        whyMonitor:
            "Automatic task reminders, recurring task creation, deadline notifications, and 30-day Trash cleanup depend on the background scheduler.",
        howItWorks:
            "Each scheduled background job records when it starts, finishes, and succeeds. TaskFlow compares the last run against each job's expected interval (for example, every minute vs daily).",
        statuses: [
            "Healthy — Background loop and scheduled jobs are running within expected timing.",
            "Warning — Some scheduled jobs are slightly delayed behind their expected interval.",
            "Critical — A required background job failed or stopped running for an extended period.",
            "Unknown — Background jobs have not recorded a run yet (for example, newly started environment or a daily job awaiting midnight).",
        ],
        userImpact:
            "Task reminders may arrive late and new recurring task occurrences may not appear until the scheduler resumes.",
        adminAction:
            "Report Critical or persistent Warning alerts to the technical team along with the time and affected background job name.",
    },
    {
        id: "queue",
        title: "5. Queue Health",
        whatIsIt:
            "Queue Health checks whether background work items waiting to be processed are moving smoothly or piling up.",
        whyMonitor:
            "If background jobs stall or fail repeatedly, queued work builds a backlog instead of completing.",
        howItWorks:
            "When TaskFlow runs in asynchronous queue mode, it counts waiting and failed background tasks. When TaskFlow runs in synchronous mode, tasks execute immediately during requests without a separate worker.",
        statuses: [
            "Not Applicable — Synchronous Processing: Normal when background worker queueing is disabled and jobs run inline.",
            "Healthy — No jobs are backed up or failing.",
            "Warning — A small number of failed jobs or short waiting backlog was detected.",
            "Critical — Multiple failed jobs or jobs stuck waiting too long without a worker.",
        ],
        userImpact:
            "In synchronous mode, users are unaffected. In queued mode, large delays mean background updates take longer to complete.",
        adminAction:
            "No action is needed for 'Not Applicable — Synchronous Processing'. Escalate persistent Warning or Critical queue states to technical support.",
    },
    {
        id: "modules",
        title: "6. Application Modules Health",
        whatIsIt:
            "Application Modules Health tracks whether TaskFlow's actual user features (Authentication, Task Management, Recurring Tasks, Notifications, Email Reminders, Attachments, Focus Mode, Admin Panel) are working properly.",
        whyMonitor:
            "Even if the database is online, a specific feature could experience errors. Module monitoring highlights exactly which part of TaskFlow is affected.",
        howItWorks:
            "TaskFlow records lightweight operational counts (successful completions vs unexpected system failures). Normal user mistakes such as wrong passwords or empty form fields are excluded so they never cause false alerts.",
        statuses: [
            "Healthy — Verified recent successful operations with zero system errors.",
            "Warning — Occasional system errors occurred alongside working operations.",
            "Critical — Repeated system errors detected in the module.",
            "Unknown — Not enough recent operation activity exists yet to verify health.",
            "Not Monitored — Monitoring instrumentation is disabled for that module.",
        ],
        userImpact:
            "Each module card describes what users may notice if that feature degrades.",
        adminAction:
            "Check Error Insights for that module and follow the suggested next action.",
    },
    {
        id: "errors",
        title: "7. Errors & Incidents",
        whatIsIt:
            "Error Insights summarizes recent system errors in plain language, while Incident History logs when an important service or module developed an issue and when it recovered.",
        whyMonitor:
            "Grouping repeated errors and recording incident start/recovery times lets you spot patterns quickly without reading raw server logs.",
        howItWorks:
            "Identical unexpected server errors are grouped by signature with occurrence counts, impact, and severity (Low, Medium, High, Critical). Incident History records one ongoing incident per issue until the component returns to Healthy.",
        statuses: [
            "Ongoing (Incident) — The affected component has not yet returned to Healthy.",
            "Resolved (Incident) — The component recovered and returned to Healthy automatically.",
        ],
        userImpact:
            "Each error and incident card includes a plain-language User Impact summary so you know whether users are affected.",
        adminAction:
            "Use the date range filters (Last 24 hours, 7 days, 30 days) and share the friendly title, module name, and timestamp if technical escalation is needed.",
    },
    {
        id: "statuses",
        title: "8. Status Definitions",
        whatIsIt:
            "Standard meanings used across every status badge on the System Health dashboard.",
        whyMonitor:
            "Consistent definitions prevent false alarms and help administrators tell the difference between real outages and missing data.",
        howItWorks:
            "TaskFlow never marks an unverified component as Healthy purely because no errors were seen.",
        statuses: [
            "Healthy — Verified operational with real checks or successful activity.",
            "Warning — Operational with delays, elevated usage, or isolated errors to watch.",
            "Critical — Verified failure or severe threshold breach affecting functionality.",
            "Unknown — Monitoring is configured, but not enough evidence exists yet to confirm state.",
            "Not Monitored — Component does not currently have active monitoring enabled.",
            "Not Applicable — Synchronous Processing: Queue worker monitoring is not needed because jobs run inline.",
        ],
        userImpact:
            "Only Warning and Critical statuses indicate active degradation or risk to users.",
        adminAction:
            "Focus first on Critical items, monitor Warning items over a couple of refreshes, and treat Unknown on new or daily items calmly until first execution.",
    },
];

function AdminSystemHealthGuide({ initialAnchor = "", onNavigate }) {
    useEffect(() => {
        if (!initialAnchor) return;
        const targetEl = document.getElementById(`guide-${initialAnchor}`);
        if (targetEl) {
            targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
        }
    }, [initialAnchor]);

    const scrollToSection = (sectionId) => {
        const el = document.getElementById(`guide-${sectionId}`);
        if (el) {
            el.scrollIntoView({ behavior: "smooth", block: "start" });
        }
    };

    return (
        <main className="page-container admin-health-guide-page">
            <div className="admin-detail-topbar">
                <button
                    type="button"
                    className="admin-secondary-btn"
                    onClick={() => onNavigate("/admin/system-health")}
                >
                    ← Back to System Health
                </button>
            </div>

            <header className="admin-header-row">
                <div>
                    <p className="tf-eyebrow">SYSTEM HEALTH GUIDE</p>
                    <h2>Understanding System Health</h2>
                    <p className="admin-subtitle">
                        A plain-language reference explaining what each TaskFlow health metric means, how users are affected, and what steps to take.
                    </p>
                </div>
            </header>

            <nav className="tf-surface-panel admin-guide-toc" aria-label="Guide sections">
                <span className="admin-guide-toc-label">Jump to section:</span>
                <div className="admin-guide-toc-links">
                    {GUIDE_SECTIONS.map((sec) => (
                        <button
                            key={sec.id}
                            type="button"
                            className={`admin-guide-toc-btn ${
                                initialAnchor === sec.id ? "is-highlighted" : ""
                            }`}
                            onClick={() => scrollToSection(sec.id)}
                        >
                            {sec.title}
                        </button>
                    ))}
                </div>
            </nav>

            <div className="admin-guide-sections">
                {GUIDE_SECTIONS.map((section) => (
                    <section
                        key={section.id}
                        id={`guide-${section.id}`}
                        className={`tf-surface-panel admin-guide-card ${
                            initialAnchor === section.id ? "is-target" : ""
                        }`}
                    >
                        <h3>{section.title}</h3>

                        <div className="admin-guide-grid">
                            <div className="admin-guide-block">
                                <h4>What is it?</h4>
                                <p>{section.whatIsIt}</p>
                            </div>

                            <div className="admin-guide-block">
                                <h4>Why do we monitor it?</h4>
                                <p>{section.whyMonitor}</p>
                            </div>

                            <div className="admin-guide-block">
                                <h4>How does it work?</h4>
                                <p>{section.howItWorks}</p>
                            </div>

                            <div className="admin-guide-block">
                                <h4>How does it affect users?</h4>
                                <p>{section.userImpact}</p>
                            </div>
                        </div>

                        <div className="admin-guide-statuses">
                            <h4>What do the statuses mean?</h4>
                            <ul>
                                {section.statuses.map((line, index) => (
                                    <li key={index}>{line}</li>
                                ))}
                            </ul>
                        </div>

                        <div className="admin-guide-action-box">
                            <strong>What should Admin do?</strong>
                            <p>{section.adminAction}</p>
                        </div>
                    </section>
                ))}
            </div>
        </main>
    );
}

export default AdminSystemHealthGuide;
