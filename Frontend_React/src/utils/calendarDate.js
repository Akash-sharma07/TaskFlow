export const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const WEEKDAY_NAMES_MAP = {
    0: "Sun",
    1: "Mon",
    2: "Tue",
    3: "Wed",
    4: "Thu",
    5: "Fri",
    6: "Sat",
};

export function parseLocalDate(dateString) {
    if (!dateString || typeof dateString !== "string") return null;
    const parts = dateString.slice(0, 10).split("-").map(Number);
    if (parts.length !== 3 || parts.some((n) => !Number.isInteger(n))) {
        return null;
    }
    const [year, month, day] = parts;
    const date = new Date(year, month - 1, day);
    if (
        date.getFullYear() !== year ||
        date.getMonth() !== month - 1 ||
        date.getDate() !== day
    ) {
        return null;
    }
    return date;
}

export function formatDateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

export function addDaysToKey(dateKey, delta) {
    const parsed = parseLocalDate(dateKey);
    if (!parsed) return dateKey;
    parsed.setDate(parsed.getDate() + delta);
    return formatDateKey(parsed);
}

export function addMonthsToYearMonth(year, monthIndex, delta) {
    const next = new Date(year, monthIndex + delta, 1);
    return {
        year: next.getFullYear(),
        monthIndex: next.getMonth(),
    };
}

/**
 * Monday = 0, Tuesday = 1, ..., Sunday = 6
 */
export function getMondayFirstWeekday(date) {
    return (date.getDay() + 6) % 7;
}

export function getMonthGridDays(year, monthIndex) {
    const firstOfMonth = new Date(year, monthIndex, 1);
    const lastOfMonth = new Date(year, monthIndex + 1, 0);

    const leadingDays = getMondayFirstWeekday(firstOfMonth);
    const trailingDays = 6 - getMondayFirstWeekday(lastOfMonth);

    const gridStart = new Date(year, monthIndex, 1 - leadingDays);
    const totalCells = leadingDays + lastOfMonth.getDate() + trailingDays;

    const days = [];
    for (let i = 0; i < totalCells; i++) {
        const current = new Date(
            gridStart.getFullYear(),
            gridStart.getMonth(),
            gridStart.getDate() + i
        );
        days.push({
            dateKey: formatDateKey(current),
            dayNumber: current.getDate(),
            isCurrentMonth:
                current.getFullYear() === year &&
                current.getMonth() === monthIndex,
        });
    }

    return days;
}

export function getWeekGridDays(anchorDateKey, referenceYear, referenceMonthIndex) {
    const anchor = parseLocalDate(anchorDateKey) || new Date();
    const mondayOffset = getMondayFirstWeekday(anchor);
    const monday = new Date(
        anchor.getFullYear(),
        anchor.getMonth(),
        anchor.getDate() - mondayOffset
    );

    const days = [];
    for (let i = 0; i < 7; i++) {
        const current = new Date(
            monday.getFullYear(),
            monday.getMonth(),
            monday.getDate() + i
        );
        days.push({
            dateKey: formatDateKey(current),
            dayNumber: current.getDate(),
            isCurrentMonth:
                current.getFullYear() === referenceYear &&
                current.getMonth() === referenceMonthIndex,
        });
    }

    return days;
}

export function formatMonthYearHeading(year, monthIndex) {
    const date = new Date(year, monthIndex, 1);
    return new Intl.DateTimeFormat(undefined, {
        month: "long",
        year: "numeric",
    }).format(date);
}

export function formatWeekRangeHeading(weekDays) {
    if (!weekDays || weekDays.length === 0) return "";
    const first = parseLocalDate(weekDays[0].dateKey);
    const last = parseLocalDate(weekDays[weekDays.length - 1].dateKey);
    if (!first || !last) return "";

    const sameYear = first.getFullYear() === last.getFullYear();
    const startLabel = new Intl.DateTimeFormat(undefined, {
        day: "numeric",
        month: "short",
        ...(sameYear ? {} : { year: "numeric" }),
    }).format(first);

    const endLabel = new Intl.DateTimeFormat(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
    }).format(last);

    return `${startLabel} – ${endLabel}`;
}

export function formatSelectedDateHeading(dateKey) {
    const date = parseLocalDate(dateKey);
    if (!date) return dateKey;
    return new Intl.DateTimeFormat(undefined, {
        weekday: "long",
        day: "numeric",
        month: "short",
        year: "numeric",
    }).format(date);
}

export function formatProjectionScheduleSummary(projection) {
    const interval = Math.max(1, Number(projection.repeat_interval) || 1);

    if (projection.frequency === "daily") {
        return interval === 1 ? "Every day" : `Every ${interval} days`;
    }

    if (projection.frequency === "weekly") {
        const days = Array.isArray(projection.days_of_week)
            ? projection.days_of_week.map(Number)
            : [];
        const ordered = [1, 2, 3, 4, 5, 6, 0]
            .filter((d) => days.includes(d))
            .map((d) => WEEKDAY_NAMES_MAP[d]);
        const weekPart = interval === 1 ? "Every week" : `Every ${interval} weeks`;
        return ordered.length > 0
            ? `${weekPart} · ${ordered.join(", ")}`
            : weekPart;
    }

    if (projection.frequency === "monthly") {
        const dayNum = projection.start_date
            ? Number(String(projection.start_date).slice(8, 10))
            : null;
        const monthPart = interval === 1 ? "Every month" : `Every ${interval} months`;
        return dayNum ? `${monthPart} · Day ${dayNum}` : monthPart;
    }

    return "Recurring schedule";
}
