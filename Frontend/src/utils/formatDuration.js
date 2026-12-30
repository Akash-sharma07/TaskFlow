export function formatDurationFromMinutes(totalMinutes) {
    const mins = Math.max(0, Math.round(Number(totalMinutes) || 0));
    if (mins < 60) {
        return `${mins} min`;
    }

    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;

    if (rem === 0) {
        return hrs === 1 ? "1 hour" : `${hrs}h`;
    }

    return `${hrs}h ${rem}m`;
}

export function formatDurationFromSeconds(totalSeconds) {
    const secs = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    if (secs === 0) {
        return "0 min";
    }

    if (secs < 60) {
        return `${secs}s`;
    }

    const roundedMinutes = Math.round(secs / 60);
    return formatDurationFromMinutes(roundedMinutes);
}

export function formatClockTime(totalSeconds) {
    const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const hrs = Math.floor(safe / 3600);
    const mins = Math.floor((safe % 3600) / 60);
    const secs = safe % 60;

    if (hrs > 0) {
        return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(
            2,
            "0"
        )}:${String(secs).padStart(2, "0")}`;
    }

    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatVerboseDuration(totalMinutes) {
    const mins = Math.max(0, Math.round(Number(totalMinutes) || 0));
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    const parts = [];

    if (hrs > 0) {
        parts.push(hrs === 1 ? "1 hour" : `${hrs} hours`);
    }

    if (rem > 0 || parts.length === 0) {
        parts.push(rem === 1 ? "1 minute" : `${rem} minutes`);
    }

    return parts.join(" ");
}
