import { formatVerboseDuration } from "../utils/formatDuration";
import "./DurationPicker.css";

function DurationPicker({
    idPrefix,
    label,
    valueMinutes,
    onChange,
    minMinutes = 1,
    maxMinutes = 240,
    disabled = false,
}) {
    const clampedMinutes = Math.max(
        minMinutes,
        Math.min(maxMinutes, Math.round(Number(valueMinutes) || minMinutes))
    );

    const hours = Math.floor(clampedMinutes / 60);
    const minutes = clampedMinutes % 60;
    const maxHours = Math.floor(maxMinutes / 60);

    const hourOptions = [];
    for (let h = 0; h <= maxHours; h += 1) {
        hourOptions.push(h);
    }

    const minAllowedMinutesForHour =
        hours === 0 ? Math.min(59, Math.max(1, minMinutes)) : 0;
    const maxAllowedMinutesForHour = Math.min(59, maxMinutes - hours * 60);

    const minuteOptions = [];
    for (
        let m = minAllowedMinutesForHour;
        m <= maxAllowedMinutesForHour;
        m += 1
    ) {
        minuteOptions.push(m);
    }

    const handleHourChange = (event) => {
        const nextHour = Number(event.target.value);
        const minForNext =
            nextHour === 0 ? Math.min(59, Math.max(1, minMinutes)) : 0;
        const maxForNext = Math.min(59, maxMinutes - nextHour * 60);
        const nextMinute = Math.max(minForNext, Math.min(maxForNext, minutes));
        onChange(nextHour * 60 + nextMinute);
    };

    const handleMinuteChange = (event) => {
        const nextMinute = Number(event.target.value);
        const total = Math.max(
            minMinutes,
            Math.min(maxMinutes, hours * 60 + nextMinute)
        );
        onChange(total);
    };

    return (
        <div className="tf-duration-picker">
            {label && (
                <span className="tf-duration-picker-label">{label}</span>
            )}

            <div className="tf-duration-selects">
                <div className="tf-duration-unit-field">
                    <label
                        className="tf-duration-unit-label"
                        htmlFor={`${idPrefix}-hours`}
                    >
                        Hours
                    </label>
                    <select
                        id={`${idPrefix}-hours`}
                        className="tf-duration-select"
                        value={hours}
                        disabled={disabled}
                        onChange={handleHourChange}
                    >
                        {hourOptions.map((h) => (
                            <option key={h} value={h}>
                                {h} {h === 1 ? "hr" : "hrs"}
                            </option>
                        ))}
                    </select>
                </div>

                <div className="tf-duration-unit-field">
                    <label
                        className="tf-duration-unit-label"
                        htmlFor={`${idPrefix}-minutes`}
                    >
                        Minutes
                    </label>
                    <select
                        id={`${idPrefix}-minutes`}
                        className="tf-duration-select"
                        value={minutes}
                        disabled={disabled}
                        onChange={handleMinuteChange}
                    >
                        {minuteOptions.map((m) => (
                            <option key={m} value={m}>
                                {m} min
                            </option>
                        ))}
                    </select>
                </div>
            </div>

            <p className="tf-duration-summary">
                Selected duration:{" "}
                <strong>{formatVerboseDuration(clampedMinutes)}</strong> ({clampedMinutes} min)
            </p>
        </div>
    );
}

export default DurationPicker;
