import { useEffect, useState } from 'react';
import { remember } from './toss';

/**
 * Paw jellies (발바닥 젤리): what a run costs.
 *
 * One per run, whichever way it starts. They come back on their own, one
 * every REFILL_MS, up to MAX and no further; a rewarded ad the player chooses
 * to watch brings AD_REWARD at once. The reward changes how often you can
 * play, never how a run plays — the cat sets out the same either way.
 *
 * Stored as a count and the moment the next one started growing, so the
 * refill is worked out from the clock whenever it is read, including after
 * the app was closed for a day.
 */
export const ENERGY = {
    MAX: 5,
    REFILL_MS: 15 * 60 * 1000,
    /** Must match the reward quantity on the console's rewarded ad group. */
    AD_REWARD: 3
} as const;

export const ENERGY_KEY = 'mazewhiskers.energy';

interface Stored {
    count: number;
    /** When the jelly now growing started; meaningless while full. */
    since: number;
}

const read = (now: number): Stored => {
    let stored: Stored = { count: ENERGY.MAX, since: now };
    try {
        const raw = window.localStorage.getItem(ENERGY_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as Partial<Stored>;
            if (typeof parsed.count === 'number' && typeof parsed.since === 'number') {
                stored = { count: Math.max(0, Math.min(ENERGY.MAX, Math.floor(parsed.count))), since: parsed.since };
            }
        }
    } catch {
        // Unreadable: a full tank rather than a locked game.
    }

    if (stored.count >= ENERGY.MAX) return { count: ENERGY.MAX, since: now };
    // A clock set back would otherwise hold the next jelly hostage.
    if (stored.since > now) stored.since = now;
    const grown = Math.floor((now - stored.since) / ENERGY.REFILL_MS);
    const count = Math.min(ENERGY.MAX, stored.count + grown);
    return { count, since: count >= ENERGY.MAX ? now : stored.since + grown * ENERGY.REFILL_MS };
};

const listeners = new Set<() => void>();

const write = (stored: Stored): void => {
    remember(ENERGY_KEY, JSON.stringify(stored));
    listeners.forEach((listener) => listener());
};

export interface EnergyState {
    count: number;
    /** Milliseconds until the next jelly, or null when full. */
    nextInMs: number | null;
}

export const energyNow = (): EnergyState => {
    const now = Date.now();
    const { count, since } = read(now);
    return { count, nextInMs: count >= ENERGY.MAX ? null : since + ENERGY.REFILL_MS - now };
};

/** Takes one for a run. False, and nothing taken, when there is none. */
export const spendEnergy = (): boolean => {
    const now = Date.now();
    const stored = read(now);
    if (stored.count < 1) return false;
    // Spending from full starts the clock on the one just used.
    write({ count: stored.count - 1, since: stored.count >= ENERGY.MAX ? now : stored.since });
    return true;
};

/** Adds jellies, never past the cap. */
export const grantEnergy = (amount: number): void => {
    const now = Date.now();
    const stored = read(now);
    const count = Math.min(ENERGY.MAX, stored.count + amount);
    write({ count, since: count >= ENERGY.MAX ? now : stored.since });
};

/** Milliseconds until every jelly is back, or null when already full. */
export const msUntilFull = ({ count, nextInMs }: EnergyState): number | null =>
    nextInMs === null ? null : nextInMs + (ENERGY.MAX - count - 1) * ENERGY.REFILL_MS;

/** Calls back whenever jellies are spent or granted. Returns the unsubscribe. */
export const watchEnergy = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

/** Whether watching the ad would pay out in full: offered only then. */
export const roomForReward = (count: number): boolean => count <= ENERGY.MAX - ENERGY.AD_REWARD;

/** The current count and countdown, kept up to the second. */
export const useEnergy = (): EnergyState => {
    const [state, setState] = useState(energyNow);

    useEffect(() => {
        const update = () => setState(energyNow());
        listeners.add(update);
        const timer = window.setInterval(update, 1000);
        update();
        return () => {
            listeners.delete(update);
            window.clearInterval(timer);
        };
    }, []);

    return state;
};
