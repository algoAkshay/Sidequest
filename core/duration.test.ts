import { describe, expect, it } from 'vitest';
import {
  MAX_DURATION_MINUTES,
  MIN_ALLOWANCE_MINUTES,
  MIN_SESSION_MINUTES,
  formatDurationHMS,
  minutesToHoursAndMinutes,
  parseHoursAndMinutes,
} from './duration';

describe('parseHoursAndMinutes', () => {
  const sessionBounds = {
    minMinutes: MIN_SESSION_MINUTES,
    maxMinutes: MAX_DURATION_MINUTES,
    label: 'Session length',
  };

  const allowanceBounds = {
    minMinutes: MIN_ALLOWANCE_MINUTES,
    maxMinutes: MAX_DURATION_MINUTES,
    label: 'Daily allowance',
  };

  it('accepts 12-hour and 24-hour values', () => {
    expect(parseHoursAndMinutes(12, 0, sessionBounds)).toEqual({
      ok: true,
      totalMinutes: 720,
    });
    expect(parseHoursAndMinutes(24, 0, sessionBounds)).toEqual({
      ok: true,
      totalMinutes: 1440,
    });
    expect(parseHoursAndMinutes(12, 0, allowanceBounds)).toEqual({
      ok: true,
      totalMinutes: 720,
    });
    expect(parseHoursAndMinutes(24, 0, allowanceBounds)).toEqual({
      ok: true,
      totalMinutes: 1440,
    });
  });

  it('rejects anything over 24 hours (1440 minutes)', () => {
    expect(parseHoursAndMinutes(24, 1, sessionBounds).ok).toBe(false);
    expect(parseHoursAndMinutes(25, 0, sessionBounds).ok).toBe(false);
    expect(parseHoursAndMinutes(0, 1441, sessionBounds).ok).toBe(false);
    expect(parseHoursAndMinutes(24, 1, allowanceBounds).ok).toBe(false);
    expect(parseHoursAndMinutes(25, 0, allowanceBounds).ok).toBe(false);
  });

  it('enforces minimum limits for session length (1m) and allowance (0m)', () => {
    expect(parseHoursAndMinutes(0, 0, sessionBounds).ok).toBe(false);
    expect(parseHoursAndMinutes(0, 1, sessionBounds)).toEqual({
      ok: true,
      totalMinutes: 1,
    });
    expect(parseHoursAndMinutes(0, 0, allowanceBounds)).toEqual({
      ok: true,
      totalMinutes: 0,
    });
  });

  it('rejects negative, decimal, and non-numeric inputs', () => {
    expect(parseHoursAndMinutes(-1, 30, sessionBounds).ok).toBe(false);
    expect(parseHoursAndMinutes(1, -5, sessionBounds).ok).toBe(false);
    expect(parseHoursAndMinutes(1.5, 0, sessionBounds).ok).toBe(false);
    expect(parseHoursAndMinutes('abc', '10', sessionBounds).ok).toBe(false);
  });
});

describe('minutesToHoursAndMinutes', () => {
  it('splits minutes into hours and minutes', () => {
    expect(minutesToHoursAndMinutes(25)).toEqual({ hours: 0, minutes: 25 });
    expect(minutesToHoursAndMinutes(720)).toEqual({ hours: 12, minutes: 0 });
    expect(minutesToHoursAndMinutes(1440)).toEqual({ hours: 24, minutes: 0 });
  });
});

describe('formatDurationHMS', () => {
  it('formats milliseconds as HH:MM:SS', () => {
    expect(formatDurationHMS(0)).toBe('00:00:00');
    expect(formatDurationHMS(500)).toBe('00:00:01');
    expect(formatDurationHMS(25 * 60_000)).toBe('00:25:00');
    expect(formatDurationHMS(12 * 60 * 60_000)).toBe('12:00:00');
    expect(formatDurationHMS(24 * 60 * 60_000)).toBe('24:00:00');
  });
});
