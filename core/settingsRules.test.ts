import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DISTRACTION_LIMITS,
  DEFAULT_IDLE_TIMEOUT_MINUTES,
  DISTRACTION_PRESETS,
  PRESET_BLOCKED_SITES,
  canChangeDailyAllowance,
  canChangeDistractionLimits,
  canChangeIdleTimeout,
  canRemoveBlockedSite,
  validateDistractionLimits,
  validateIdleTimeoutMinutes,
  validatePersonalMessage,
} from './settingsRules';

describe('active session settings guards', () => {
  it('blocks removing sites and locks limits, presets, and idle timeout during a session', () => {
    expect(canRemoveBlockedSite(false)).toEqual({ ok: true });
    expect(canRemoveBlockedSite(true).ok).toBe(false);

    expect(canChangeDistractionLimits(false)).toEqual({ ok: true });
    expect(canChangeDistractionLimits(true).ok).toBe(false);

    expect(canChangeIdleTimeout(false)).toEqual({ ok: true });
    expect(canChangeIdleTimeout(true).ok).toBe(false);
  });

  it('prevents raising daily allowance during a session but allows lowering it', () => {
    expect(canChangeDailyAllowance(30, 60, false)).toEqual({ ok: true });
    expect(canChangeDailyAllowance(30, 15, false)).toEqual({ ok: true });

    expect(canChangeDailyAllowance(30, 15, true)).toEqual({ ok: true });
    expect(canChangeDailyAllowance(30, 30, true)).toEqual({ ok: true });
    expect(canChangeDailyAllowance(30, 31, true).ok).toBe(false);
  });

  it('provides one-click preset sites', () => {
    expect(PRESET_BLOCKED_SITES.map((s) => s.domain)).toEqual([
      'youtube.com',
      'instagram.com',
      'reddit.com',
      'x.com',
    ]);
  });
});

describe('distraction limits and presets validation', () => {
  it('defines Gentle, Normal (default), and Strict presets', () => {
    expect(DISTRACTION_PRESETS.gentle).toEqual({
      preset: 'gentle',
      warningMinutes: [10, 20],
      blockMinutes: 30,
    });
    expect(DISTRACTION_PRESETS.normal).toEqual(DEFAULT_DISTRACTION_LIMITS);
    expect(DISTRACTION_PRESETS.normal).toEqual({
      preset: 'normal',
      warningMinutes: [5, 10],
      blockMinutes: 15,
    });
    expect(DISTRACTION_PRESETS.strict).toEqual({
      preset: 'strict',
      warningMinutes: [2, 4],
      blockMinutes: 6,
    });
  });

  it('supports 0 to 3 strictly increasing warnings and 1-1440 whole minutes', () => {
    expect(validateDistractionLimits([], 15, 'custom')).toEqual({
      ok: true,
      limits: { preset: 'custom', warningMinutes: [], blockMinutes: 15 },
    });

    expect(validateDistractionLimits([3, 6, 9], 1440, 'custom')).toEqual({
      ok: true,
      limits: { preset: 'custom', warningMinutes: [3, 6, 9], blockMinutes: 1440 },
    });

    // Reject 4 warnings, missing block, non-increasing, >= block, decimals, and > 1440
    expect(validateDistractionLimits([1, 2, 3, 4], 10).ok).toBe(false);
    expect(validateDistractionLimits([5], '').ok).toBe(false);
    expect(validateDistractionLimits([10, 10], 15).ok).toBe(false);
    expect(validateDistractionLimits([10, 5], 15).ok).toBe(false);
    expect(validateDistractionLimits([5, 15], 15).ok).toBe(false);
    expect(validateDistractionLimits([1.5], 10).ok).toBe(false);
    expect(validateDistractionLimits([5], 1441).ok).toBe(false);
    expect(validateDistractionLimits([0], 10).ok).toBe(false);
  });
});

describe('personal message and idle timeout validation', () => {
  it('validates personal message up to 120 characters', () => {
    expect(validatePersonalMessage('  Stay focused on your exam!  ')).toEqual({
      ok: true,
      message: 'Stay focused on your exam!',
    });
    expect(validatePersonalMessage('a'.repeat(120)).ok).toBe(true);
    expect(validatePersonalMessage('a'.repeat(121)).ok).toBe(false);
  });

  it('validates idle timeout between 1 and 10 minutes with default 1', () => {
    expect(DEFAULT_IDLE_TIMEOUT_MINUTES).toBe(1);
    expect(validateIdleTimeoutMinutes(1)).toEqual({ ok: true, minutes: 1 });
    expect(validateIdleTimeoutMinutes(10)).toEqual({ ok: true, minutes: 10 });
    expect(validateIdleTimeoutMinutes(0).ok).toBe(false);
    expect(validateIdleTimeoutMinutes(11).ok).toBe(false);
    expect(validateIdleTimeoutMinutes(2.5).ok).toBe(false);
  });
});
