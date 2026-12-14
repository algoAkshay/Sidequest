import { describe, expect, it } from 'vitest';
import {
  type ScheduleItem,
  doSchedulesOverlap,
  findActiveOccurrence,
  formatMinutesAsTime,
  getNextOccurrenceStart,
  getOccurrenceKey,
  parseTimeString,
  validateScheduleCandidate,
} from './schedules';

function localTime(year: number, month1: number, day: number, hour: number, minute = 0): number {
  return new Date(year, month1 - 1, day, hour, minute, 0, 0).getTime();
}

const makeSchedule = (overrides: Partial<ScheduleItem>): ScheduleItem => ({
  id: 'sch-1',
  days: [1], // Monday
  startMinutes: 9 * 60,
  lengthMinutes: 60,
  goalId: 'g-1',
  goalName: 'Deep Work',
  enabled: true,
  ...overrides,
});

describe('time parsing and formatting', () => {
  it('parses and formats 24h times', () => {
    expect(parseTimeString('09:30')).toBe(570);
    expect(parseTimeString('23:45')).toBe(1425);
    expect(parseTimeString('24:00')).toBeNull();
    expect(formatMinutesAsTime(570)).toBe('09:30');
    expect(formatMinutesAsTime(1425)).toBe('23:45');
  });
});

describe('overlap detection including midnight and week wrap', () => {
  it('rejects overlapping schedules and allows adjacent schedules', () => {
    const existing = makeSchedule({ id: 'a', days: [1], startMinutes: 9 * 60, lengthMinutes: 60 });

    // Overlaps 09:30-10:30
    expect(
      doSchedulesOverlap(existing, { days: [1], startMinutes: 9 * 60 + 30, lengthMinutes: 60 }),
    ).toBe(true);

    // Back-to-back 10:00-11:00 does NOT overlap
    expect(
      doSchedulesOverlap(existing, { days: [1], startMinutes: 10 * 60, lengthMinutes: 60 }),
    ).toBe(false);
  });

  it('detects overlaps across midnight and across Sunday->Monday week wrap', () => {
    // Monday 23:00 for 120 minutes -> ends Tuesday 01:00
    const mondayNight = makeSchedule({
      id: 'mon-night',
      days: [1],
      startMinutes: 23 * 60,
      lengthMinutes: 120,
    });

    // Tuesday 00:30 for 60 minutes overlaps Monday 23:00-01:00
    const tuesdayOverlap = validateScheduleCandidate(
      {
        days: [2],
        startMinutes: 30,
        lengthMinutes: 60,
        goalId: 'g-2',
        goalName: 'Conflict',
        enabled: true,
      },
      [mondayNight],
    );
    expect(tuesdayOverlap.ok).toBe(false);

    // Saturday (6) 23:30 for 90 minutes -> ends Sunday (0) 01:00
    const saturdayNight = makeSchedule({
      id: 'sat-night',
      days: [6],
      startMinutes: 23 * 60 + 30,
      lengthMinutes: 90,
    });
    expect(
      doSchedulesOverlap(saturdayNight, { days: [0], startMinutes: 45, lengthMinutes: 30 }),
    ).toBe(true);
    expect(
      doSchedulesOverlap(saturdayNight, { days: [0], startMinutes: 60, lengthMinutes: 30 }),
    ).toBe(false);
  });

  it('rejects enabling an off schedule if it overlaps an enabled schedule', () => {
    const active = makeSchedule({ id: 'a', days: [1], startMinutes: 9 * 60, lengthMinutes: 60 });
    const disabled = makeSchedule({
      id: 'b',
      days: [1],
      startMinutes: 9 * 60 + 30,
      lengthMinutes: 60,
      enabled: false,
    });

    // Enabling b conflicts with a
    const enableAttempt = validateScheduleCandidate({ ...disabled, enabled: true }, [
      active,
      disabled,
    ]);
    expect(enableAttempt.ok).toBe(false);
  });
});

describe('active occurrence, cross-midnight window, remaining time, and dedupe', () => {
  it('starts for remaining time if within window, skips if past, and never fires twice', () => {
    // 2026-12-14 is a Monday (day 1)
    const schedule = makeSchedule({
      id: 's-1',
      days: [1],
      startMinutes: 23 * 60, // 23:00
      lengthMinutes: 120, // ends Tue 01:00
    });

    // Tuesday 2026-12-15 00:30 -> 30 minutes left in Monday's cross-midnight window
    const tue0030 = localTime(2026, 12, 15, 0, 30);
    const active = findActiveOccurrence(schedule, tue0030, new Set());
    expect(active).not.toBeNull();
    expect(active?.remainingMinutes).toBe(30);

    // Same occurrence key is NOT triggered again (e.g. even if ended early at 00:35)
    const key = getOccurrenceKey('s-1', active!.occurrenceStartMs);
    expect(
      findActiveOccurrence(schedule, localTime(2026, 12, 15, 0, 35), new Set([key])),
    ).toBeNull();

    // Past window at Tuesday 01:00 -> skipped
    expect(findActiveOccurrence(schedule, localTime(2026, 12, 15, 1, 0), new Set())).toBeNull();
  });

  it('computes the next scheduled start timestamp', () => {
    // 2026-12-14 is Monday (day 1) at 19:00; schedule is Mon/Wed at 09:00 -> next is Wed 2026-12-16 09:00
    const schedule = makeSchedule({ days: [1, 3], startMinutes: 9 * 60, lengthMinutes: 45 });
    const next = getNextOccurrenceStart(schedule, localTime(2026, 12, 14, 19, 0));
    expect(next).toBe(localTime(2026, 12, 16, 9, 0));
  });
});
