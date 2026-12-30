import { playFocusSound, unlockFocusAudio } from "./focusAudio.js";

const HANDLED_PREFIX = "taskflow:focus-sound-handled:v1:";
const PENDING_PREFIX = "taskflow:focus-sound-pending:v1:";
const CLAIM_PREFIX = "taskflow:focus-sound-claim:v1:";
const CHANNEL_NAME = "taskflow-focus-sound-sync";
const MAX_HANDLED_EVENTS = 60;
const CLAIM_TTL_MS = 4000;

const TAB_ID = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
const inFlightKeys = new Set();

function getStorage() {
    if (typeof window === "undefined") return null;
    try {
        return window.localStorage || null;
    } catch {
        return null;
    }
}

function getHandledStorageKey(userId) {
    return `${HANDLED_PREFIX}${userId}`;
}

function getPendingStorageKey(userId) {
    return `${PENDING_PREFIX}${userId}`;
}

function getClaimStorageKey(userId, eventKey) {
    return `${CLAIM_PREFIX}${userId}:${eventKey}`;
}

export function buildSoundEventKey(sessionId, eventType) {
    return `${sessionId}:${eventType}`;
}

function readHandledList(userId) {
    const storage = getStorage();
    if (!storage || !userId) return [];

    try {
        const raw = storage.getItem(getHandledStorageKey(userId));
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function writeHandledList(userId, list) {
    const storage = getStorage();
    if (!storage || !userId) return;

    try {
        storage.setItem(
            getHandledStorageKey(userId),
            JSON.stringify(list.slice(-MAX_HANDLED_EVENTS))
        );
    } catch {
        // Ignore storage write errors gracefully.
    }
}

export function isSoundEventHandled(userId, sessionId, eventType) {
    if (!userId || !sessionId || !eventType) return false;
    const key = buildSoundEventKey(sessionId, eventType);
    return readHandledList(userId).includes(key);
}

export function markSoundEventHandled(userId, sessionId, eventType) {
    if (!userId || !sessionId || !eventType) return;
    const key = buildSoundEventKey(sessionId, eventType);
    const list = readHandledList(userId);
    if (!list.includes(key)) {
        list.push(key);
        writeHandledList(userId, list);
    }
    broadcastSoundSync(userId);
}

export function getPendingSoundEvent(userId) {
    const storage = getStorage();
    if (!storage || !userId) return null;

    try {
        const raw = storage.getItem(getPendingStorageKey(userId));
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed?.sessionId || !parsed?.eventType) return null;
        if (isSoundEventHandled(userId, parsed.sessionId, parsed.eventType)) {
            storage.removeItem(getPendingStorageKey(userId));
            return null;
        }
        return parsed;
    } catch {
        return null;
    }
}

export function setPendingSoundEvent(userId, event) {
    const storage = getStorage();
    if (!storage || !userId || !event?.sessionId || !event?.eventType) return;

    try {
        storage.setItem(getPendingStorageKey(userId), JSON.stringify(event));
    } catch {
        // Ignore storage write errors gracefully.
    }
    broadcastSoundSync(userId);
}

export function clearPendingSoundEvent(userId) {
    const storage = getStorage();
    if (!storage || !userId) return;

    try {
        storage.removeItem(getPendingStorageKey(userId));
    } catch {
        // Ignore storage write errors gracefully.
    }
    broadcastSoundSync(userId);
}

function tryAcquireTabClaim(userId, eventKey) {
    const storage = getStorage();
    if (!storage || !userId) return true;

    const claimKey = getClaimStorageKey(userId, eventKey);
    const now = Date.now();

    try {
        const existingRaw = storage.getItem(claimKey);
        if (existingRaw) {
            const existing = JSON.parse(existingRaw);
            if (
                existing?.ownerTabId &&
                existing.ownerTabId !== TAB_ID &&
                Number(existing.expiresAt) > now
            ) {
                return false;
            }
        }

        storage.setItem(
            claimKey,
            JSON.stringify({ ownerTabId: TAB_ID, expiresAt: now + CLAIM_TTL_MS })
        );

        // Verify ownership in case two tabs wrote concurrently
        const verifyRaw = storage.getItem(claimKey);
        if (verifyRaw) {
            const verified = JSON.parse(verifyRaw);
            return verified?.ownerTabId === TAB_ID;
        }
    } catch {
        return true;
    }

    return true;
}

function releaseTabClaim(userId, eventKey) {
    const storage = getStorage();
    if (!storage || !userId) return;

    try {
        const claimKey = getClaimStorageKey(userId, eventKey);
        const existingRaw = storage.getItem(claimKey);
        if (existingRaw) {
            const existing = JSON.parse(existingRaw);
            if (existing?.ownerTabId === TAB_ID) {
                storage.removeItem(claimKey);
            }
        }
    } catch {
        // Ignore storage errors.
    }
}

function broadcastSoundSync(userId) {
    if (typeof BroadcastChannel === "undefined") return;
    try {
        const channel = new BroadcastChannel(CHANNEL_NAME);
        channel.postMessage({ type: "sync", userId });
        channel.close();
    } catch {
        // Ignore BroadcastChannel errors in restricted contexts.
    }
}

export function subscribeFocusSoundSync(userId, onSync) {
    if (typeof window === "undefined" || !userId) return () => {};

    const handleStorage = (event) => {
        if (
            event.key === getPendingStorageKey(userId) ||
            event.key === getHandledStorageKey(userId)
        ) {
            onSync();
        }
    };

    window.addEventListener("storage", handleStorage);

    let channel = null;
    if (typeof BroadcastChannel !== "undefined") {
        try {
            channel = new BroadcastChannel(CHANNEL_NAME);
            channel.onmessage = (msg) => {
                if (msg?.data?.userId === userId) {
                    onSync();
                }
            };
        } catch {
            channel = null;
        }
    }

    return () => {
        window.removeEventListener("storage", handleStorage);
        if (channel) {
            try {
                channel.close();
            } catch {
                // Ignore close errors.
            }
        }
    };
}

export async function dispatchFocusSoundEvent({
    userId,
    sessionId,
    eventType,
    soundEnabled,
}) {
    if (!userId || !sessionId || !eventType) {
        return { played: false, reason: "invalid_event", pending: null };
    }

    const eventKey = buildSoundEventKey(sessionId, eventType);
    const flightKey = `${userId}:${eventKey}`;

    if (inFlightKeys.has(flightKey)) {
        return {
            played: false,
            reason: "in_flight",
            pending: getPendingSoundEvent(userId),
        };
    }

    if (isSoundEventHandled(userId, sessionId, eventType)) {
        const currentPending = getPendingSoundEvent(userId);
        if (
            currentPending &&
            buildSoundEventKey(currentPending.sessionId, currentPending.eventType) === eventKey
        ) {
            clearPendingSoundEvent(userId);
        }
        return { played: false, reason: "already_handled", pending: null };
    }

    if (!soundEnabled) {
        // Sound disabled: mark handled so muted events do not replay later if re-enabled
        clearPendingSoundEvent(userId);
        markSoundEventHandled(userId, sessionId, eventType);
        return { played: false, reason: "disabled", pending: null };
    }

    inFlightKeys.add(flightKey);
    const claimed = tryAcquireTabClaim(userId, eventKey);
    if (!claimed) {
        inFlightKeys.delete(flightKey);
        return {
            played: false,
            reason: "claimed_by_other_tab",
            pending: null,
        };
    }

    try {
        // Re-check after acquiring claim in case another tab finished just before us
        if (isSoundEventHandled(userId, sessionId, eventType)) {
            return { played: false, reason: "already_handled", pending: null };
        }

        const result = await playFocusSound(eventType, true);
        if (result.played) {
            markSoundEventHandled(userId, sessionId, eventType);
            const currentPending = getPendingSoundEvent(userId);
            if (
                currentPending &&
                buildSoundEventKey(currentPending.sessionId, currentPending.eventType) === eventKey
            ) {
                clearPendingSoundEvent(userId);
            }
            return { played: true, reason: "played", pending: null };
        }

        if (result.reason === "suspended") {
            const pending = {
                sessionId,
                eventType,
                createdAt: Date.now(),
            };
            setPendingSoundEvent(userId, pending);
            return { played: false, reason: "suspended", pending };
        }

        return { played: false, reason: result.reason, pending: null };
    } finally {
        releaseTabClaim(userId, eventKey);
        inFlightKeys.delete(flightKey);
    }
}

export async function flushPendingFocusSound({ userId, soundEnabled }) {
    if (!userId) return { played: false, pending: null };

    const pending = getPendingSoundEvent(userId);
    if (!pending) {
        return { played: false, pending: null };
    }

    if (!soundEnabled) {
        clearPendingSoundEvent(userId);
        markSoundEventHandled(userId, pending.sessionId, pending.eventType);
        return { played: false, reason: "disabled", pending: null };
    }

    const unlocked = await unlockFocusAudio();
    if (!unlocked) {
        return { played: false, reason: "suspended", pending };
    }

    return await dispatchFocusSoundEvent({
        userId,
        sessionId: pending.sessionId,
        eventType: pending.eventType,
        soundEnabled: true,
    });
}
