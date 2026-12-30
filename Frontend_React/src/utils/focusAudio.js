let audioCtx = null;

function getAudioContext() {
    if (typeof window === "undefined") return null;

    const AudioContextClass =
        window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;

    if (audioCtx && audioCtx.state === "closed") {
        audioCtx = null;
    }

    if (!audioCtx) {
        audioCtx = new AudioContextClass();
    }

    return audioCtx;
}

function getNotesForEvent(eventType) {
    switch (eventType) {
        case "focus_started":
            return [
                { freq: 440, offset: 0, duration: 0.16, gain: 0.06 },
                { freq: 554.37, offset: 0.13, duration: 0.22, gain: 0.06 },
            ];

        case "focus_completed":
            return [
                { freq: 523.25, offset: 0, duration: 0.2, gain: 0.07 },
                { freq: 659.25, offset: 0.14, duration: 0.2, gain: 0.07 },
                { freq: 783.99, offset: 0.28, duration: 0.35, gain: 0.07 },
            ];

        case "focus_interrupted":
            return [
                { freq: 440, offset: 0, duration: 0.16, gain: 0.055 },
                { freq: 329.63, offset: 0.14, duration: 0.24, gain: 0.05 },
            ];

        case "break_started":
            return [
                { freq: 587.33, offset: 0, duration: 0.18, gain: 0.05 },
                { freq: 493.88, offset: 0.15, duration: 0.24, gain: 0.05 },
            ];

        case "break_completed":
            return [
                { freq: 523.25, offset: 0, duration: 0.18, gain: 0.06 },
                { freq: 659.25, offset: 0.16, duration: 0.28, gain: 0.06 },
            ];

        default:
            return null;
    }
}

async function tryResumeContext(ctx) {
    if (!ctx) return false;
    if (ctx.state === "running") return true;

    try {
        await Promise.race([
            Promise.resolve(ctx.resume()),
            new Promise((resolve) => setTimeout(resolve, 80)),
        ]);
    } catch {
        return false;
    }

    return ctx.state === "running";
}

export function getFocusAudioStatus() {
    if (typeof window === "undefined") return "unsupported";
    const AudioContextClass =
        window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return "unsupported";

    const ctx = getAudioContext();
    if (!ctx) return "unsupported";
    return ctx.state === "running" ? "running" : "suspended";
}

export async function unlockFocusAudio() {
    try {
        const ctx = getAudioContext();
        if (!ctx) return false;
        return await tryResumeContext(ctx);
    } catch {
        return false;
    }
}

function scheduleNotes(ctx, notes) {
    const baseTime = ctx.currentTime + 0.02;

    notes.forEach(({ freq, offset, duration, gain = 0.08, type = "sine" }) => {
        const oscillator = ctx.createOscillator();
        const gainNode = ctx.createGain();

        oscillator.type = type;
        oscillator.frequency.setValueAtTime(freq, baseTime + offset);

        gainNode.gain.setValueAtTime(0.0001, baseTime + offset);
        gainNode.gain.exponentialRampToValueAtTime(gain, baseTime + offset + 0.02);
        gainNode.gain.exponentialRampToValueAtTime(0.0001, baseTime + offset + duration);

        oscillator.connect(gainNode);
        gainNode.connect(ctx.destination);

        oscillator.start(baseTime + offset);
        oscillator.stop(baseTime + offset + duration + 0.02);
    });
}

export async function playFocusSound(eventType, enabled = true) {
    if (!enabled) {
        return { played: false, reason: "disabled" };
    }

    const notes = getNotesForEvent(eventType);
    if (!notes) {
        return { played: false, reason: "unknown_event" };
    }

    try {
        const ctx = getAudioContext();
        if (!ctx) {
            return { played: false, reason: "unsupported" };
        }

        const running = await tryResumeContext(ctx);
        if (!running || ctx.state !== "running") {
            return { played: false, reason: "suspended" };
        }

        scheduleNotes(ctx, notes);
        return { played: true, reason: "played" };
    } catch {
        return { played: false, reason: "error" };
    }
}
