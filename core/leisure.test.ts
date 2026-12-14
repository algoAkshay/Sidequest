import { describe, expect, it } from 'vitest';
import {
  applyBreakUsage,
  formatLocalDate,
  getRemainingAllowanceMs,
  getUsedLeisureMs,
  normalizeLeisureUsage,
  splitDurationByLocalMidnight,
} from './leisure';

function localTime(
  year: number,
  month1Based: number,
  day: number,
  hour: number,
  minute: number,
  second = 0,
): number {
  return new Date(year, month1Based - 1, day, hour, minute, second, 0).getTime();
}

describe('leisure usage date reset', () => {
  it('treats saved used time as 0 when the saved date is not today', () => {
    const yesterdayUsage = {
      date: '2026-12-13',
      usedMs: 25 * 60_000,
    };
    const todayMorning = localTime(2026, 12, 14, 9, 0);

    expect(formatLocalDate(todayMorning)).toBe('2026-12-14');
    expect(getUsedLeisureMs(yesterdayUsage, todayMorning)).toBe(0);
    expect(normalizeLeisureUsage(yesterdayUsage, todayMorning)).toEqual({
      date: '2026-12-14',
      usedMs: 0,
    });
    expect(getRemainingAllowanceMs(30, yesterdayUsage, todayMorning)).toBe(30 * 60_000);
  });

  it('keeps saved used time when the saved date is today', () => {
    const todayUsage = {
      date: '2026-12-14',
      usedMs: 12 * 60_000,
    };
    const laterToday = localTime(2026, 12, 14, 21, 30);

    expect(getUsedLeisureMs(todayUsage, laterToday)).toBe(12 * 60_000);
    expect(getRemainingAllowanceMs(30, todayUsage, laterToday)).toBe(18 * 60_000);
  });

  it('resets prior day usage to 0 when updating on a new day without a midnight alarm', () => {
    const twoDaysAgoUsage = {
      date: '2026-12-12',
      usedMs: 30 * 60_000,
    };
    const breakStart = localTime(2026, 12, 14, 14, 0);
    const breakEnd = localTime(2026, 12, 14, 14, 10);

    const { slices, updatedUsage } = applyBreakUsage(twoDaysAgoUsage, breakStart, breakEnd);
    expect(slices).toEqual([{ date: '2026-12-14', durationMs: 10 * 60_000 }]);
    expect(updatedUsage).toEqual({
      date: '2026-12-14',
      usedMs: 10 * 60_000,
    });
  });
});

describe('midnight splitting for breaks', () => {
  it('splits a break crossing local midnight between the two days', () => {
    const day1Usage = {
      date: '2026-12-14',
      usedMs: 15 * 60_000,
    };
    const breakStart = localTime(2026, 12, 14, 23, 50);
    const breakEnd = localTime(2026, 12, 15, 0, 10);

    const slices = splitDurationByLocalMidnight(breakStart, breakEnd);
    expect(slices).toEqual([
      { date: '2026-12-14', durationMs: 10 * 60_000 },
      { date: '2026-12-15', durationMs: 10 * 60_000 },
    ]);

    const applied = applyBreakUsage(day1Usage, breakStart, breakEnd);
    expect(applied.slices).toEqual([
      { date: '2026-12-14', durationMs: 10 * 60_000 },
      { date: '2026-12-15', durationMs: 10 * 60_000 },
    ]);
    // Only the 10 minutes after midnight count toward 2026-12-15
    expect(applied.updatedUsage).toEqual({
      date: '2026-12-15',
      usedMs: 10 * 60_000,
    });
  });
});
