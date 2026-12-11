jest.mock('./toss', () => ({
    remember: (key: string, value: string) => globalThis.localStorage.setItem(key, value)
}));

import { ENERGY, energyNow, grantEnergy, msUntilFull, spendEnergy } from './energy';

const MIN = 60 * 1000;
let now = 1_000_000_000;
beforeEach(() => {
    window.localStorage.clear();
    jest.spyOn(Date, 'now').mockImplementation(() => now);
});

test('starts full, spends one a run, refuses at zero', () => {
    expect(energyNow()).toEqual({ count: ENERGY.MAX, nextInMs: null });
    for (let i = 0; i < ENERGY.MAX; i++) expect(spendEnergy()).toBe(true);
    expect(spendEnergy()).toBe(false);
    expect(energyNow().count).toBe(0);
});

test('grows back one per interval, never past the cap', () => {
    spendEnergy();
    spendEnergy();
    expect(energyNow()).toEqual({ count: ENERGY.MAX - 2, nextInMs: ENERGY.REFILL_MS });
    now += ENERGY.REFILL_MS + 5 * MIN;
    expect(energyNow()).toEqual({ count: ENERGY.MAX - 1, nextInMs: ENERGY.REFILL_MS - 5 * MIN });
    now += 24 * 60 * MIN;
    expect(energyNow()).toEqual({ count: ENERGY.MAX, nextInMs: null });
});

test('the ad tops up, capped', () => {
    for (let i = 0; i < ENERGY.MAX; i++) spendEnergy();
    grantEnergy(ENERGY.AD_REWARD);
    expect(energyNow().count).toBe(ENERGY.AD_REWARD);
    grantEnergy(ENERGY.AD_REWARD);
    expect(energyNow().count).toBe(ENERGY.MAX);
});

test('time until full counts every jelly still to grow', () => {
    expect(msUntilFull(energyNow())).toBeNull();
    spendEnergy();
    spendEnergy();
    expect(msUntilFull(energyNow())).toBe(2 * ENERGY.REFILL_MS);
    now += 5 * MIN;
    expect(msUntilFull(energyNow())).toBe(2 * ENERGY.REFILL_MS - 5 * MIN);
});
