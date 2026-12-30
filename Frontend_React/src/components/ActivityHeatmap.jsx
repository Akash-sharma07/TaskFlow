
import { useEffect, useMemo, useRef, useState } from "react";
import api from "../lib/api";
import "./ActivityHeatmap.css";

const ACTIVITY_TYPES = [
  { key: "app_visit", label: "App Visits", color: "#8b82ef", icon: "↗" },
  { key: "task_created", label: "Tasks Created", color: "#b9b4ff", icon: "+" },
  { key: "task_updated", label: "Tasks Updated", color: "#655be4", icon: "✎" },
  { key: "task_completed", label: "Tasks Completed", color: "#332b9e", icon: "✓" },
  { key: "task_deleted", label: "Tasks Deleted", color: "#d9d6ff", icon: "×" },
  { key: "focus_started", label: "Focus Started", color: "#5046e5", icon: "▶" },
  { key: "focus_completed", label: "Focus Completed", color: "#16a34a", icon: "★" },
  { key: "focus_interrupted", label: "Focus Interrupted", color: "#d97706", icon: "⏸" },
];

const MONTH_NAMES = [
  "January", "February", "March", "April",
  "May", "June", "July", "August",
  "September", "October", "November", "December",
];

const INITIAL_DATA = {
  total_activities: 0,
  active_days: 0,
  current_streak: 0,
  daily_activities: [],
  activity_breakdown: {},
  recent_activities: [],
  monthly_comparison: null,
};

const ACTIVITY_DESCRIPTIONS = {
  app_visit: "Visited TaskFlow",
  task_created: "Created a task",
  task_updated: "Updated a task",
  task_completed: "Completed a task",
  task_deleted: "Deleted a task",
  focus_started: "Started a focus session",
  focus_completed: "Completed a focus session",
  focus_interrupted: "Ended a focus session early",
};

const ACTIVITY_ICONS = {
  app_visit: "↗",
  task_created: "+",
  task_updated: "✎",
  task_completed: "✓",
  task_deleted: "×",
  focus_started: "▶",
  focus_completed: "★",
  focus_interrupted: "⏸",
};

export default function ActivityHeatmap() {
  const today = new Date();

  // Selected month and year
  const [month, setMonth] = useState(today.getMonth());
  const [year, setYear] = useState(today.getFullYear());

  // Selected calendar date
  const [selectedDate, setSelectedDate] = useState(
    `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`
  );

  // Monthly activity data
  const [activityData, setActivityData] = useState(INITIAL_DATA);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Selected-date activity data
  const [dateActivities, setDateActivities] = useState([]);
  const [dateActivityLoading, setDateActivityLoading] = useState(false);
  const [dateActivityError, setDateActivityError] = useState("");

  // Pagination
  const [activityPage, setActivityPage] = useState(1);

  const [activityPagination, setActivityPagination] = useState({
    current_page: 1,
    last_page: 1,
    total: 0,
    has_more_pages: false,
  });

  // Donut chart interaction
  const [hoveredActivityKey, setHoveredActivityKey] = useState(null);

  // Month/year picker
  const [isMonthPickerOpen, setIsMonthPickerOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState(today.getFullYear());
  const pickerRef = useRef(null);

  // Timeline expansion
  const [showAllActivities, setShowAllActivities] = useState(false);

  // Retry failed pagination requests
  const [activityRequestKey, setActivityRequestKey] = useState(0);

  // Close month picker when clicking outside or pressing Escape
  useEffect(() => {
    if (!isMonthPickerOpen) return;

    const handleOutsideClick = (event) => {
      if (
        pickerRef.current &&
        !pickerRef.current.contains(event.target)
      ) {
        setIsMonthPickerOpen(false);
      }
    };

    const handleEscape = (event) => {
      if (event.key === "Escape") {
        setIsMonthPickerOpen(false);
      }
    };

    document.addEventListener("pointerdown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("pointerdown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [isMonthPickerOpen]);

  // Fetch monthly activity data
  useEffect(() => {
    let isMounted = true;

    const fetchActivityData = async () => {
      try {
        setLoading(true);
        setError("");

        const response = await api.get("/api/analytics/activity", {
          params: {
            month: month + 1,
            year,
          },
        });

        if (isMounted) {
          setActivityData({
            ...INITIAL_DATA,
            ...response.data,
          });

          setHoveredActivityKey(null);
          setShowAllActivities(false);
        }
      } catch (err) {
        if (isMounted) {
          setError("Unable to load activity data. Please try again.");
          console.error("Activity heatmap error:", err);
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    fetchActivityData();

    return () => {
      isMounted = false;
    };
  }, [month, year]);

  // Fetch selected-date activities with pagination
  useEffect(() => {
    let isMounted = true;

    const fetchDateActivities = async () => {
      try {
        setDateActivityLoading(true);
        setDateActivityError("");

        const response = await api.get(
          "/api/analytics/activity/date",
          {
            params: {
              date: selectedDate,
              page: activityPage,
            },
          }
        );

        if (isMounted) {
          const newActivities = response.data.activities || [];

          // Replace page 1, append subsequent pages
          setDateActivities((previous) =>
            activityPage === 1
              ? newActivities
              : [...previous, ...newActivities]
          );

          setActivityPagination(
            response.data.pagination || {
              current_page: 1,
              last_page: 1,
              total: response.data.total_activities || 0,
              has_more_pages: false,
            }
          );
        }
      } catch (err) {
        if (isMounted) {
          setDateActivityError(
            "Unable to load activities for this date."
          );

          console.error("Date activity error:", err);
        }
      } finally {
        if (isMounted) {
          setDateActivityLoading(false);
        }
      }
    };

    fetchDateActivities();

    return () => {
      isMounted = false;
    };
  }, [selectedDate, activityPage, activityRequestKey]);

  // Reset date activities and pagination
  const resetDateActivities = (date) => {
    if (date === selectedDate) {
      setShowAllActivities(false);
      return;
    }

    setSelectedDate(date);
    setActivityPage(1);
    setShowAllActivities(false);

    setDateActivities([]);
    setDateActivityError("");

    setActivityPagination({
      current_page: 1,
      last_page: 1,
      total: 0,
      has_more_pages: false,
    });
  };

  // Map dates to activity counts
  const activityMap = useMemo(() => {
    const map = {};

    activityData.daily_activities.forEach((item) => {
      map[item.date] = item.count;
    });

    return map;
  }, [activityData.daily_activities]);

  // Activity breakdown
  const breakdownItems = useMemo(() => {
    return ACTIVITY_TYPES.map((item) => ({
      ...item,
      count: Number(
        activityData.activity_breakdown?.[item.key] || 0
      ),
    }));
  }, [activityData.activity_breakdown]);

  // Generate donut chart segments
  const donutSegments = useMemo(() => {
    const total = breakdownItems.reduce(
      (sum, item) => sum + item.count,
      0
    );

    if (!total) return [];

    const circumference = 2 * Math.PI * 55;
    let offset = 0;

    return breakdownItems
      .filter((item) => item.count > 0)
      .map((item) => {
        const length = (item.count / total) * circumference;

        const segment = {
          ...item,
          dashArray: `${length} ${circumference - length}`,
          dashOffset: -offset,
        };

        offset += length;

        return segment;
      });
  }, [breakdownItems]);

  const hoveredActivity = breakdownItems.find(
    (item) => item.key === hoveredActivityKey
  );

  // Generate monthly calendar
  const calendarDays = useMemo(() => {
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const totalCells = Math.ceil(
      (firstDay + daysInMonth) / 7
    ) * 7;

    return Array.from({ length: totalCells }, (_, index) => {
      const day = index - firstDay + 1;

      if (day < 1 || day > daysInMonth) {
        return null;
      }

      const date = [
        year,
        String(month + 1).padStart(2, "0"),
        String(day).padStart(2, "0"),
      ].join("-");

      return {
        day,
        date,
        count: activityMap[date] || 0,
      };
    });
  }, [year, month, activityMap]);

  const maxActivity = Math.max(
    0,
    ...Object.values(activityMap)
  );

  // Activity intensity
  const getActivityLevel = (count) => {
    if (count === 0 || maxActivity === 0) return 0;

    const ratio = count / maxActivity;

    if (ratio <= 0.25) return 1;
    if (ratio <= 0.50) return 2;
    if (ratio <= 0.75) return 3;

    return 4;
  };

  // Change month
  const changeMonth = (direction) => {
    const newDate = new Date(year, month + direction, 1);

    if (
      newDate.getFullYear() < 2000 ||
      newDate.getFullYear() > 2100
    ) {
      return;
    }

    setMonth(newDate.getMonth());
    setYear(newDate.getFullYear());

    setPickerYear(newDate.getFullYear());

    resetDateActivities(
      `${newDate.getFullYear()}-${String(newDate.getMonth() + 1).padStart(2, "0")}-01`
    );

    setIsMonthPickerOpen(false);
  };

  // Open or close month picker
  const toggleMonthPicker = () => {
    if (!isMonthPickerOpen) {
      setPickerYear(year);
    }

    setIsMonthPickerOpen((previous) => !previous);
  };

  // Select a month from picker
  const selectMonth = (selectedMonth) => {
    const nextDate =
      `${pickerYear}-${String(selectedMonth + 1).padStart(2, "0")}-01`;

    setMonth(selectedMonth);
    setYear(pickerYear);

    resetDateActivities(nextDate);
    setIsMonthPickerOpen(false);
  };

  // Go to current month
  const goToCurrentMonth = () => {
    const currentDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");

    setMonth(today.getMonth());
    setYear(today.getFullYear());
    setPickerYear(today.getFullYear());

    resetDateActivities(currentDate);
    setIsMonthPickerOpen(false);
  };

  const monthName = MONTH_NAMES[month];

  // Selected date count
  const selectedDayCount = activityMap[selectedDate] || 0;

  // Busiest day
  const busiestDay = useMemo(() => {
    if (!activityData.daily_activities.length) return null;

    return activityData.daily_activities.reduce((max, item) =>
      item.count > max.count ? item : max
    );
  }, [activityData.daily_activities]);

  // Most frequent activity
  const mostFrequentActivity = useMemo(() => {
    return breakdownItems.reduce(
      (max, item) => item.count > max.count ? item : max,
      { label: "No activity", count: 0 }
    );
  }, [breakdownItems]);

  // Monthly comparison
  const monthlyComparison = activityData.monthly_comparison;
  const activityChange = monthlyComparison?.activity_change_percent;

  const comparisonLabel =
    activityChange === null || activityChange === undefined
      ? "No previous-month data"
      : `${activityChange > 0 ? "+" : ""}${activityChange}%`;

  // Format date
  const formatDate = (dateString) => {
    if (!dateString) return "";

    const [y, m, d] = dateString.split("-").map(Number);

    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(y, m - 1, d));
  };

  // Format activity timestamp
  const formatTimestamp = (timestamp) => {
    const date = new Date(timestamp);

    if (Number.isNaN(date.getTime())) {
      return "Date unavailable";
    }

    return date.toLocaleString("en-IN", {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    });
  };

  // Pagination data
  const visibleActivities = showAllActivities
    ? dateActivities
    : dateActivities.slice(0, 5);

  const hasMoreActivities =
    dateActivities.length > 5 ||
    activityPagination.has_more_pages;

  // Timeline button behavior
  const handleActivityTimelineToggle = () => {
    if (dateActivityLoading) return;

    // Retry a failed request without skipping a page
    if (dateActivityError) {
      setDateActivityError("");
      setActivityRequestKey((previous) => previous + 1);
      return;
    }

    if (!showAllActivities) {
      setShowAllActivities(true);

      if (activityPagination.has_more_pages) {
        setActivityPage((previous) => previous + 1);
      }

      return;
    }

    if (activityPagination.has_more_pages) {
      // Load next page
      setActivityPage((previous) => previous + 1);
    } else {
      // Collapse after all records are loaded
      setShowAllActivities(false);
    }
  };

  return (
    <section className="activities-dashboard">

      {/* Dashboard heading */}
      <div className="activity-dashboard-heading">
        <div>
          <span className="activity-eyebrow">YOUR PRODUCTIVITY</span>
          <h2>Your Activity</h2>
          <p>Track your progress, consistency and daily activities.</p>
        </div>

        <div className="activity-date-badge">
          <span>MONTHLY OVERVIEW</span>
          <strong>{monthName} {year}</strong>
        </div>
      </div>

      {error && (
        <div className="activity-dashboard-error">
          {error}
        </div>
      )}

      {/* Metric cards */}
      <div className="activity-metrics-grid">

        <article className="activity-metric-card">
          <div className="activity-metric-top">
            <span>Total Activities</span>
            <span className="activity-metric-icon">✦</span>
          </div>
          <strong>{loading ? "—" : activityData.total_activities}</strong>
          <small>Events recorded this month</small>
        </article>

        <article className="activity-metric-card">
          <div className="activity-metric-top">
            <span>Active Days</span>
            <span className="activity-metric-icon">▦</span>
          </div>
          <strong>{loading ? "—" : activityData.active_days}</strong>
          <small>Days with recorded activity</small>
        </article>

        <article className="activity-metric-card">
          <div className="activity-metric-top">
            <span>Current Streak</span>
            <span className="activity-metric-icon">♨</span>
          </div>
          <strong>
            {loading ? "—" : activityData.current_streak}
            <small className="activity-streak-unit"> days</small>
          </strong>
          <small>Consecutive active days</small>
        </article>

      </div>

      {/* Main dashboard */}
      <div className="activity-main-grid">

        {/* Calendar */}
        <article className="activity-panel activity-calendar-panel">

          <div className="activity-panel-header">
            <div>
              <h3>Activity Overview</h3>
              <p>Your daily activity throughout the month.</p>
            </div>

            <div className="activity-month-navigation">

              <button
                type="button"
                className="activity-month-arrow"
                onClick={() => changeMonth(-1)}
                disabled={year === 2000 && month === 0}
                aria-label="Previous month"
              >
                ‹
              </button>

              <div
                className="activity-month-picker-wrapper"
                ref={pickerRef}
              >
                <button
                  type="button"
                  className="activity-current-month"
                  onClick={toggleMonthPicker}
                  aria-expanded={isMonthPickerOpen}
                  aria-haspopup="dialog"
                >
                  <strong>{monthName} {year}</strong>
                  <span className={isMonthPickerOpen ? "picker-arrow-open" : ""}>
                    ▾
                  </span>
                </button>

                {isMonthPickerOpen && (
                  <div
                    className="activity-month-picker"
                    role="dialog"
                    aria-label="Choose month and year"
                  >
                    <div className="activity-picker-title-row">
                      <div>
                        <span className="activity-picker-kicker">
                          CALENDAR
                        </span>
                        <h4>Choose a month</h4>
                      </div>

                      <button
                        type="button"
                        className="activity-picker-close"
                        onClick={() => setIsMonthPickerOpen(false)}
                        aria-label="Close month picker"
                      >
                        ×
                      </button>
                    </div>

                    <div className="activity-picker-year-control">
                      <button
                        type="button"
                        disabled={pickerYear <= 2000}
                        onClick={() =>
                          setPickerYear((previous) =>
                            Math.max(2000, previous - 1)
                          )
                        }
                        aria-label="Previous year"
                      >
                        ‹
                      </button>

                      <strong>{pickerYear}</strong>

                      <button
                        type="button"
                        disabled={pickerYear >= 2100}
                        onClick={() =>
                          setPickerYear((previous) =>
                            Math.min(2100, previous + 1)
                          )
                        }
                        aria-label="Next year"
                      >
                        ›
                      </button>
                    </div>

                    <div className="activity-picker-month-grid">
                      {MONTH_NAMES.map((name, index) => (
                        <button
                          type="button"
                          key={name}
                          className={
                            month === index && year === pickerYear
                              ? "activity-picker-month active"
                              : "activity-picker-month"
                          }
                          onClick={() => selectMonth(index)}
                        >
                          {name.slice(0, 3)}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      className="activity-picker-today"
                      onClick={goToCurrentMonth}
                    >
                      <span>◎</span>
                      Go to current month
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                className="activity-month-arrow"
                onClick={() => changeMonth(1)}
                disabled={year === 2100 && month === 11}
                aria-label="Next month"
              >
                ›
              </button>

            </div>
          </div>

          <div className="activity-calendar">

            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
              (day) => (
                <div className="activity-weekday" key={day}>
                  {day}
                </div>
              )
            )}

            {calendarDays.map((item, index) => {
              if (!item) {
                return (
                  <div
                    className="activity-empty-day"
                    key={`empty-${index}`}
                  />
                );
              }

              const level = getActivityLevel(item.count);
              const isSelected = selectedDate === item.date;

              return (
                <button
                  type="button"
                  key={item.date}
                  className={`activity-day activity-level-${level} ${
                    isSelected ? "activity-day-selected" : ""
                  }`}
                  onClick={() => resetDateActivities(item.date)}
                  title={`${formatDate(item.date)}: ${item.count} activities`}
                  aria-pressed={isSelected}
                >
                  <span className="activity-day-number">
                    {item.day}
                  </span>

                  {item.count > 0 && (
                    <span className="activity-day-count">
                      {item.count}
                      <small> activities</small>
                    </span>
                  )}
                </button>
              );
            })}

          </div>

          <div className="activity-calendar-footer">

            <div className="activity-selected-info">
              <span className="activity-selected-dot" />
              <span>
                {formatDate(selectedDate)}:
                {" "}
                <strong>{selectedDayCount} activities</strong>
              </span>
            </div>

            <div className="activity-legend">
              <span>Less</span>

              {[0, 1, 2, 3, 4].map((level) => (
                <div
                  key={level}
                  className={`activity-legend-box activity-level-${level}`}
                />
              ))}

              <span>More</span>
            </div>

          </div>
        </article>

        {/* Activity breakdown */}
        <article className="activity-panel activity-breakdown-panel">

          <div className="activity-panel-header">
            <div>
              <h3>Activity Breakdown</h3>
              <p>Hover over a chart section to see its details.</p>
            </div>
          </div>

          <div className="activity-donut-section">

            <div className="activity-donut">

              <svg
                className="activity-donut-svg"
                viewBox="0 0 160 160"
                role="group"
                aria-label="Monthly activity breakdown"
              >
                <circle
                  className="activity-donut-track"
                  cx="80"
                  cy="80"
                  r="55"
                  fill="none"
                  stroke="#efeff5"
                  strokeWidth="19"
                />

                <g transform="rotate(-90 80 80)">
                  {donutSegments.map((segment) => (
                    <circle
                      key={segment.key}
                      className="activity-donut-segment"
                      cx="80"
                      cy="80"
                      r="55"
                      fill="none"
                      stroke={segment.color}
                      strokeWidth="19"
                      strokeDasharray={segment.dashArray}
                      strokeDashoffset={segment.dashOffset}
                      strokeLinecap="butt"
                      tabIndex="0"
                      role="button"
                      aria-label={`${segment.label}: ${segment.count} activities`}
                      onMouseEnter={() =>
                        setHoveredActivityKey(segment.key)
                      }
                      onMouseLeave={() =>
                        setHoveredActivityKey(null)
                      }
                      onFocus={() =>
                        setHoveredActivityKey(segment.key)
                      }
                      onBlur={() =>
                        setHoveredActivityKey(null)
                      }
                    >
                      <title>
                        {segment.label}: {segment.count} activities
                      </title>
                    </circle>
                  ))}
                </g>
              </svg>

              <div className="activity-donut-center">
                <strong>
                  {loading
                    ? "—"
                    : hoveredActivity
                      ? hoveredActivity.count
                      : activityData.total_activities}
                </strong>

                <span>
                  {hoveredActivity
                    ? hoveredActivity.label
                    : "Total Activities"}
                </span>
              </div>

            </div>

            <div className="activity-breakdown-list">

              {breakdownItems.map((item) => (
                <div
                  className={`activity-breakdown-row ${
                    hoveredActivityKey === item.key ? "highlighted" : ""
                  }`}
                  key={item.key}
                  onMouseEnter={() =>
                    setHoveredActivityKey(item.key)
                  }
                  onMouseLeave={() =>
                    setHoveredActivityKey(null)
                  }
                >
                  <div className="activity-breakdown-name">
                    <span
                      className="activity-breakdown-dot"
                      style={{ background: item.color }}
                    />
                    <span>{item.label}</span>
                  </div>

                  <strong>{item.count}</strong>
                </div>
              ))}

            </div>
          </div>

          <div className="activity-breakdown-total">
            <span>Monthly total</span>
            <strong>{activityData.total_activities} activities</strong>
          </div>

        </article>
      </div>

      {/* Bottom dashboard */}
      <div className="activity-bottom-grid">

        {/* Selected date timeline */}
        <article className="activity-panel activity-timeline-panel">

          <div className="activity-panel-header">
            <div>
              <h3>Recent Activity</h3>
              <p>Activities recorded on {formatDate(selectedDate)}.</p>
            </div>

            <span className="activity-live-label">
              {dateActivityLoading
                ? "LOADING"
                : showAllActivities
                  ? `SHOWING ${dateActivities.length}`
                  : `RECENT ${Math.min(5, dateActivities.length)}`}
            </span>
          </div>

          {dateActivityLoading && dateActivities.length === 0 ? (
            <div className="activity-empty-state">
              Loading activities for {formatDate(selectedDate)}...
            </div>
          ) : dateActivityError && dateActivities.length === 0 ? (
            <div className="activity-empty-state">
              {dateActivityError}
            </div>
          ) : dateActivities.length === 0 ? (
            <div className="activity-empty-state">
              <div>
                <span style={{ fontSize: "27px" }}>▦</span>
                <p>No activities recorded on this date.</p>
                <small>Select another date to view its activity.</small>
              </div>
            </div>
          ) : (
            <div className="activity-timeline-list">

              {visibleActivities.map((item) => (
                <div
                  className="activity-timeline-item"
                  key={item.id}
                >
                  <div
                    className={`activity-timeline-icon activity-icon-${item.activity_type}`}
                  >
                    {ACTIVITY_ICONS[item.activity_type] || "•"}
                  </div>

                  <div className="activity-timeline-content">

                    <strong>
                      {ACTIVITY_DESCRIPTIONS[item.activity_type] ||
                        "Activity recorded"}
                    </strong>

                    {item.todo_title && (
                      <span>{item.todo_title}</span>
                    )}

                    {!item.todo_title &&
                      item.activity_type === "task_deleted" && (
                        <span>Task record removed</span>
                    )}

                    <small>
                      {formatTimestamp(item.created_at)}
                    </small>

                  </div>
                </div>
              ))}

            </div>
          )}

          {dateActivityError && dateActivities.length > 0 && (
            <div className="activity-dashboard-error">
              {dateActivityError}
            </div>
          )}

          {!dateActivityLoading && hasMoreActivities && (
            <button
              type="button"
              className="activity-timeline-footer-button"
              onClick={handleActivityTimelineToggle}
            >
              {dateActivityError
                ? "Retry loading activities"
                : showAllActivities
                  ? activityPagination.has_more_pages
                    ? "Load older activities"
                    : "Show fewer activities"
                  : "View all activities"}

              <span>
                {showAllActivities &&
                !activityPagination.has_more_pages
                  ? "↑"
                  : "↓"}
              </span>
            </button>
          )}

        </article>

        {/* Key insights */}
        <article className="activity-panel activity-insights-panel">

          <div className="activity-panel-header">
            <div>
              <h3>Key Insights</h3>
              <p>Your monthly activity highlights.</p>
            </div>

            <span className="activity-insight-symbol">✧</span>
          </div>

          <div className="activity-insight-item">
            <span className="activity-insight-label">
              Most active day
            </span>

            <strong>
              {busiestDay
                ? formatDate(busiestDay.date)
                : "No activity yet"}
            </strong>

            {busiestDay && (
              <small>
                {busiestDay.count} activities recorded
              </small>
            )}
          </div>

          <div className="activity-insight-item">
            <span className="activity-insight-label">
              Most frequent activity
            </span>

            <strong>{mostFrequentActivity.label}</strong>

            <small>
              {mostFrequentActivity.count} recorded events
            </small>
          </div>

          <div className="activity-insight-item">
            <span className="activity-insight-label">
              Monthly comparison
            </span>

            <strong
              className={
                activityChange > 0
                  ? "activity-positive"
                  : activityChange < 0
                    ? "activity-negative"
                    : ""
              }
            >
              {comparisonLabel}
            </strong>

            <small>
              {monthlyComparison?.previous_month
                ? `Compared with ${monthlyComparison.previous_month}`
                : "Previous-month data unavailable"}
            </small>
          </div>

        </article>
      </div>

    </section>
  );
}
