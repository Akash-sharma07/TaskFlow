
import { useEffect, useState } from "react";
import api from "../lib/api";
import FocusWeeklyReport from "../components/FocusWeeklyReport";
import "./Analytics.css";

function Analytics() {
    const [analytics, setAnalytics] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        const fetchAnalytics = async () => {
            try {
                const response = await api.get("/api/analytics");
                setAnalytics(response.data);
            } catch (err) {
                setError(
                    err.response?.data?.message ||
                    "Unable to load analytics."
                );
            } finally {
                setLoading(false);
            }
        };

        fetchAnalytics();
    }, []);

    if (loading) {
        return (
            <main className="page-container analytics-page">
                <div className="panel empty-state">
                    <div className="loader"></div>
                    <p>Loading analytics...</p>
                </div>
            </main>
        );
    }

    if (error) {
        return (
            <main className="page-container analytics-page">
                <div className="notification error-message" role="alert">
                    {error}
                </div>
            </main>
        );
    }

    if (!analytics) return null;

    const {
        summary,
        deadline_performance,
        subtask_statistics,
        weekly_productivity,
        monthly_productivity,
        category_distribution,
    } = analytics;

    const statCards = [
        {
            label: "Total Tasks",
            value: summary.total_tasks,
            icon: "▤",
            caption: "All tasks in your workspace",
        },
        {
            label: "Completed",
            value: summary.completed_tasks,
            icon: "✓",
            caption: "Finished tasks so far",
        },
        {
            label: "Pending",
            value: summary.pending_tasks,
            icon: "◷",
            caption: "Tasks still in progress",
        },
        {
            label: "Overdue",
            value: summary.overdue_tasks,
            icon: "!",
            caption: "Past due date and pending",
        },
    ];

    const renderBarChart = (items, labelKey, valueKey) => {
        const max = Math.max(
            1,
            ...items.map((item) => Number(item[valueKey] || 0))
        );

        return (
            <div className="analytics-bar-chart">
                {items.map((item, index) => {
                    const value = Number(item[valueKey] || 0);
                    const height = (value / max) * 100;

                    return (
                        <div className="analytics-bar-item" key={index}>
                            <span className="analytics-bar-value">{value}</span>
                            <div className="analytics-bar-track">
                                <div
                                    className="analytics-bar"
                                    style={{ height: `${height}%` }}
                                />
                            </div>
                            <span className="analytics-bar-label">
                                {item[labelKey]}
                            </span>
                        </div>
                    );
                })}
            </div>
        );
    };

    return (
        <main className="page-container analytics-page">
            <div className="analytics-header">
                <span className="tf-eyebrow">PRODUCTIVITY INSIGHTS</span>
                <h1>Productivity Analytics</h1>
                <p>Track your task completion and productivity.</p>
            </div>

            <div className="analytics-stat-grid">
                {statCards.map((stat) => (
                    <article className="tf-metric-card" key={stat.label}>
                        <div className="tf-metric-top">
                            <span className="tf-metric-label">{stat.label}</span>
                            <span className="tf-metric-icon" aria-hidden="true">
                                {stat.icon}
                            </span>
                        </div>
                        <strong className="tf-metric-value">{stat.value}</strong>
                        <small className="tf-metric-caption">{stat.caption}</small>
                    </article>
                ))}
            </div>

            <div className="analytics-stat-card analytics-completion-card">
                <p>Overall Completion Rate</p>
                <h2>{summary.completion_rate}%</h2>
                <div className="analytics-progress-track">
                    <div
                        className="analytics-progress-fill"
                        style={{ width: `${summary.completion_rate}%` }}
                    />
                </div>
            </div>

            <div className="analytics-section-grid">
                <div className="analytics-stat-card">
                    <h3>Deadline Performance</h3>
                    <p>Completed on time: {deadline_performance.on_time}</p>
                    <p>Completed late: {deadline_performance.late}</p>
                    <p>
                        Tasks with deadlines:{" "}
                        {deadline_performance.total_with_deadline}
                    </p>
                </div>

                <div className="analytics-stat-card">
                    <h3>Subtask Statistics</h3>
                    <p>Total: {subtask_statistics.total}</p>
                    <p>Completed: {subtask_statistics.completed}</p>
                    <p>Pending: {subtask_statistics.pending}</p>
                    <p>
                        Completion rate: {subtask_statistics.completion_rate}%
                    </p>
                </div>
            </div>

            <div className="analytics-chart-grid">
                <div className="analytics-stat-card">
                    <h3>Weekly Productivity</h3>
                    {renderBarChart(
                        weekly_productivity,
                        "day",
                        "completed"
                    )}
                </div>

                <div className="analytics-stat-card">
                    <h3>Monthly Productivity</h3>
                    {renderBarChart(
                        monthly_productivity,
                        "month",
                        "completed"
                    )}
                </div>
            </div>

            <div className="analytics-stat-card analytics-category-card">
                <h3>Category Distribution</h3>

                {category_distribution.map((category, index) => (
                    <div className="analytics-category-row" key={index}>
                        <div className="analytics-category-info">
                            <span>{category.category}</span>
                            <strong>{category.count}</strong>
                        </div>

                        <div className="analytics-progress-track">
                            <div
                                className="analytics-progress-fill"
                                style={{
                                    width: `${
                                        summary.total_tasks
                                            ? (category.count / summary.total_tasks) * 100
                                            : 0
                                    }%`,
                                }}
                            />
                        </div>
                    </div>
                ))}
            </div>

            <FocusWeeklyReport title="Weekly Focus Productivity" />
        </main>
    );
}

export default Analytics;
