import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_DISTRACTION_THRESHOLDS_MS,
  DEV_FAST_THRESHOLDS_MS,
  createDesignatedBreak,
  createInitialRuleState,
  evaluateDistractionThresholds,
  getBreakRemainingMs,
  getChargedBreakEndMs,
  getDistractionThresholdsMs,
  getEffectiveDistractionScheduleMs,
  isBreakExpired,
} from './rules';

describe('distraction clock 5, 10, 15 minute rules with fake clock', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 14, 10, 0, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('triggers first reminder at 5m, second at 10m, and block at 15m across sites', () => {
    let state = createInitialRuleState('sess-1');
    const site1Start = Date.now();

    // Visit youtube.com for 4 minutes -> no reminder yet, 1 minute until 5m threshold
    vi.advanceTimersByTime(4 * 60_000);
    const at4m = evaluateDistractionThresholds(state, Date.now() - site1Start);
    expect(at4m.triggerReminder1).toBe(false);
    expect(at4m.triggerReminder2).toBe(false);
    expect(at4m.triggerBlock).toBe(false);
    expect(at4m.msUntilNextThreshold).toBe(60_000);
    state = at4m.nextState;

    // Switch to reddit.com for 1 more minute -> accumulated 5 minutes triggers reminder 1
    vi.advanceTimersByTime(1 * 60_000);
    const at5m = evaluateDistractionThresholds(state, Date.now() - site1Start);
    expect(at5m.triggerReminder1).toBe(true);
    expect(at5m.triggerReminder2).toBe(false);
    expect(at5m.triggerBlock).toBe(false);
    expect(at5m.msUntilNextThreshold).toBe(5 * 60_000);
    state = at5m.nextState;

    // Re-evaluating at 6m does not re-trigger reminder 1
    vi.advanceTimersByTime(1 * 60_000);
    const at6m = evaluateDistractionThresholds(state, Date.now() - site1Start);
    expect(at6m.triggerReminder1).toBe(false);
    expect(at6m.msUntilNextThreshold).toBe(4 * 60_000);
    state = at6m.nextState;

    // Reach 10 minutes -> triggers reminder 2
    vi.advanceTimersByTime(4 * 60_000);
    const at10m = evaluateDistractionThresholds(state, Date.now() - site1Start);
    expect(at10m.triggerReminder1).toBe(false);
    expect(at10m.triggerReminder2).toBe(true);
    expect(at10m.triggerBlock).toBe(false);
    expect(at10m.msUntilNextThreshold).toBe(5 * 60_000);
    state = at10m.nextState;

    // Reach 15 minutes -> triggers block and leaves no further thresholds
    vi.advanceTimersByTime(5 * 60_000);
    const at15m = evaluateDistractionThresholds(state, Date.now() - site1Start);
    expect(at15m.triggerReminder1).toBe(false);
    expect(at15m.triggerReminder2).toBe(false);
    expect(at15m.triggerBlock).toBe(true);
    expect(at15m.nextState.blocked).toBe(true);
    expect(at15m.msUntilNextThreshold).toBeNull();
  });

  it('supports custom dev thresholds (1/2/3 minutes)', () => {
    const devThresholds = getDistractionThresholdsMs(true);
    expect(devThresholds).toEqual(DEV_FAST_THRESHOLDS_MS);
    expect(getDistractionThresholdsMs(false)).toEqual(DEFAULT_DISTRACTION_THRESHOLDS_MS);

    let state = createInitialRuleState('sess-dev');
    const r1 = evaluateDistractionThresholds(state, 60_000, devThresholds);
    expect(r1.triggerReminder1).toBe(true);
    state = r1.nextState;

    const r2 = evaluateDistractionThresholds(state, 2 * 60_000, devThresholds);
    expect(r2.triggerReminder2).toBe(true);
    state = r2.nextState;

    const r3 = evaluateDistractionThresholds(state, 3 * 60_000, devThresholds);
    expect(r3.triggerBlock).toBe(true);
    expect(DEFAULT_DISTRACTION_THRESHOLDS_MS.blockMs).toBe(15 * 60_000);
  });

  it('supports 0 warnings and 3 custom warnings before block', () => {
    // 0 warnings -> direct block at 10m
    const zeroSchedule = getEffectiveDistractionScheduleMs(
      { preset: 'custom', warningMinutes: [], blockMinutes: 10 },
      false,
    );
    let zeroState = createInitialRuleState('s-zero');
    const beforeZeroBlock = evaluateDistractionThresholds(zeroState, 5 * 60_000, zeroSchedule);
    expect(beforeZeroBlock.triggeredWarningMs).toBeNull();
    expect(beforeZeroBlock.triggerBlock).toBe(false);
    expect(beforeZeroBlock.msUntilNextThreshold).toBe(5 * 60_000);
    zeroState = beforeZeroBlock.nextState;

    const atZeroBlock = evaluateDistractionThresholds(zeroState, 10 * 60_000, zeroSchedule);
    expect(atZeroBlock.triggerBlock).toBe(true);
    expect(atZeroBlock.msUntilNextThreshold).toBeNull();

    // 3 warnings (2, 4, 6) + block at 8m
    const threeSchedule = getEffectiveDistractionScheduleMs(
      { preset: 'custom', warningMinutes: [2, 4, 6], blockMinutes: 8 },
      false,
    );
    let threeState = createInitialRuleState('s-three');
    for (const min of [2, 4, 6]) {
      const ev = evaluateDistractionThresholds(threeState, min * 60_000, threeSchedule);
      expect(ev.triggeredWarningMs).toBe(min * 60_000);
      expect(ev.triggerBlock).toBe(false);
      threeState = ev.nextState;
    }

    const evBlock = evaluateDistractionThresholds(threeState, 8 * 60_000, threeSchedule);
    expect(evBlock.triggerBlock).toBe(true);
    expect(evBlock.msUntilNextThreshold).toBeNull();
  });
});

describe('designated break creation and elapsed charging', () => {
  it('clamps break request to remaining daily allowance and rejects when exhausted', () => {
    const now = new Date(2026, 11, 14, 12, 0, 0).getTime();
    const usage = { date: '2026-12-14', usedMs: 25 * 60_000 };

    // Request 10m when only 5m left -> gets 5m
    const granted = createDesignatedBreak({
      id: 'brk-1',
      sessionId: 'sess-1',
      requestedMinutes: 10,
      allowanceMinutes: 30,
      usage,
      now,
    });
    expect(granted).not.toBeNull();
    expect(granted?.endTime).toBe(now + 5 * 60_000);
    expect(getBreakRemainingMs(granted!, now + 2 * 60_000)).toBe(3 * 60_000);
    expect(isBreakExpired(granted!, now + 5 * 60_000)).toBe(true);

    // Charges only elapsed 2m when ended early
    expect(getChargedBreakEndMs(granted!, now + 2 * 60_000)).toBe(now + 2 * 60_000);
    // Caps at endTime if ended late
    expect(getChargedBreakEndMs(granted!, now + 20 * 60_000)).toBe(now + 5 * 60_000);

    // Exhausted allowance returns null
    const exhausted = createDesignatedBreak({
      id: 'brk-2',
      sessionId: 'sess-1',
      requestedMinutes: 5,
      allowanceMinutes: 30,
      usage: { date: '2026-12-14', usedMs: 30 * 60_000 },
      now,
    });
    expect(exhausted).toBeNull();
  });
});
