import { supabase } from '../lib/supabaseClient';
import { energyNow, msUntilFull, watchEnergy } from './energy';
import { askToNotify, fetchUserKey, inToss, recall, remember, type Agreement } from './toss';

/**
 * The two alerts a player can ask for, by their console template codes.
 *
 * Today's city is sent by Toss itself every day at noon to whoever agreed.
 * The jelly one depends on this player's own clock, so the game tells the
 * server when its jellies will be full and a scheduled job sends the push
 * then (see the jelly-alerts workflow on main). Only the anonymous key of a
 * player who agreed is ever sent, and only for that.
 */
export const ALERTS = {
    daily: 'mazewhiskers-daily-city',
    jelly: 'mazewhiskers-jelly-full'
} as const;

export type AlertKind = keyof typeof ALERTS;

const flagKey = (kind: AlertKind) => `mazewhiskers.alert.${kind}`;

/** Whether this player already agreed on this device (or a restored one). */
export const subscribed = (kind: AlertKind): boolean => {
    try {
        return window.localStorage.getItem(flagKey(kind)) === '1';
    } catch {
        return false;
    }
};

/** Whether the button is worth drawing at all. */
export const canAsk = (): boolean => inToss();

/** Tells the server when this player's jellies will be full; -1 cancels. */
export const scheduleJellyAlert = async (): Promise<void> => {
    if (!subscribed('jelly')) return;
    const ms = msUntilFull(energyNow());
    const key = await fetchUserKey();
    if (!key) return;
    const { error } = await supabase.rpc('schedule_jelly_alert', {
        p_key: key,
        p_minutes: ms === null ? -1 : Math.ceil(ms / 60_000)
    });
    if (error) console.warn('[alerts] schedule', error.message);
};

/** Shows Toss's consent sheet and remembers a yes. */
export const subscribe = async (kind: AlertKind): Promise<Agreement> => {
    const result = await askToNotify(ALERTS[kind]);
    if (result === 'agreed') {
        remember(flagKey(kind), '1');
        if (kind === 'jelly') void scheduleJellyAlert();
    }
    return result;
};

/** Brings the flags back after iOS cleared storage, and follows the jellies. */
export const startAlerts = (): void => {
    if (!inToss()) return;
    (Object.keys(ALERTS) as AlertKind[]).forEach((kind) => {
        void recall(flagKey(kind)).then((value) => {
            if (value === '1') remember(flagKey(kind), '1');
        });
    });
    watchEnergy(() => void scheduleJellyAlert());
};
