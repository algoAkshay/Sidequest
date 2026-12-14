import { MAX_DURATION_MINUTES, MIN_SESSION_MINUTES } from './duration';

export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const DAY_LABELS: ReadonlyArray<{ day: DayOfWeek; short: string; full: string }> = [
  { day: 0, short: 'Sun', full: 'Sunday' },
  { day: 1, short: 'Mon', full: 'Monday' },
  { day: 2, short: 'Tue', full: 'Tuesday' },
  { day: 3, short: 'Wed', full: 'Wednesday' },
  { day: 4, short: 'Thu', full: 'Thursday' },
  { day: 5, short: 'Fri', full: 'Friday' },
  { day: 6, short: 'Sat', full: 'Saturday' },
];

export interface ScheduleItem {
  id: string;
  days: DayOfWeek[];
  /** Minutes from local midnight (0..1439). */
  startMinutes: number;
  /** Session duration in minutes (1..1440). */
  lengthMinutes: number;
  goalId: string;
  goalName: string;
  enabled: boolean;
}

export interface ScheduleOccurrence {
  schedule: ScheduleItem;
  occurrenceStartMs: number;
  occurrenceEndMs: number;
  occurrenceKey: string;
  remainingMinutes: number;
}

const MINUTES_PER_DAY = 1440;
const MINUTES_PER_WEEK = 7 * MINUTES_PER_DAY;

/**
 * Parses an "HH:MM" 24-hour time string into minutes from local midnight (0..1439).
 */
export function parseTimeString(rawTime: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(rawTime.trim());
  if (!match) {
    return null;
  }

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    return null;
  }

  return hours * 60 + minutes;
}

/**
 * Formats minutes from local midnight (0..1439) as "HH:MM".
 */
export function formatMinutesAsTime(startMinutes: number): string {
  const safe = ((Math.floor(startMinutes) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const hours = Math.floor(safe / 60);
  const minutes = safe % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/**
 * Builds a unique occurrence key for a schedule run starting at occurrenceStartMs.
 */
export function getOccurrenceKey(scheduleId: string, occurrenceStartMs: number): string {
  return `${scheduleId}@${occurrenceStartMs}`;
}

function getWeeklyIntervals(
  schedule: Pick<ScheduleItem, 'days' | 'startMinutes' | 'lengthMinutes'>,
): Array<{
  start: number;
  end: number;
}> {
  const intervals: Array<{ start: number; end: number }> = [];
  for (const day of schedule.days) {
    for (const weekOffset of [0, MINUTES_PER_WEEK]) {
      const start = weekOffset + day * MINUTES_PER_DAY + schedule.startMinutes;
      intervals.push({ start, end: start + schedule.lengthMinutes });
    }
  }
  return intervals;
}

/**
 * Returns true if two schedules have any overlapping weekly time windows (including across midnight/week wrap).
 */
export function doSchedulesOverlap(
  a: Pick<ScheduleItem, 'days' | 'startMinutes' | 'lengthMinutes'>,
  b: Pick<ScheduleItem, 'days' | 'startMinutes' | 'lengthMinutes'>,
): boolean {
  const intervalsA = getWeeklyIntervals(a);
  const intervalsB = getWeeklyIntervals(b);

  for (const ia of intervalsA) {
    for (const ib of intervalsB) {
      if (ia.start < ib.end && ib.start < ia.end) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Validates schedule fields and ensures it does not overlap any enabled schedule.
 */
export function validateScheduleCandidate(
  candidate: Omit<ScheduleItem, 'id'> & { id?: string },
  existing: readonly ScheduleItem[],
): { ok: true; schedule: Omit<ScheduleItem, 'id'> } | { ok: false; error: string } {
  const uniqueDays = Array.from(new Set(candidate.days))
    .filter((d): d is DayOfWeek => Number.isInteger(d) && d >= 0 && d <= 6)
    .sort((a, b) => a - b);

  if (uniqueDays.length === 0) {
    return { ok: false, error: 'Select at least one day of the week.' };
  }

  if (
    !Number.isInteger(candidate.startMinutes) ||
    candidate.startMinutes < 0 ||
    candidate.startMinutes >= MINUTES_PER_DAY
  ) {
    return { ok: false, error: 'Enter a valid start time.' };
  }

  if (
    !Number.isInteger(candidate.lengthMinutes) ||
    candidate.lengthMinutes < MIN_SESSION_MINUTES ||
    candidate.lengthMinutes > MAX_DURATION_MINUTES
  ) {
    return {
      ok: false,
      error: `Schedule length must be between ${MIN_SESSION_MINUTES} and ${MAX_DURATION_MINUTES} minutes.`,
    };
  }

  const goalName = candidate.goalName.trim();
  if (!goalName) {
    return { ok: false, error: 'Select or enter a goal for this schedule.' };
  }

  const normalized: Omit<ScheduleItem, 'id'> = {
    days: uniqueDays,
    startMinutes: candidate.startMinutes,
    lengthMinutes: candidate.lengthMinutes,
    goalId: candidate.goalId,
    goalName,
    enabled: candidate.enabled,
  };

  if (normalized.enabled) {
    const conflict = existing.find(
      (other) =>
        other.id !== candidate.id && other.enabled && doSchedulesOverlap(normalized, other),
    );
    if (conflict) {
      return {
        ok: false,
        error: `Overlaps with "${conflict.goalName}" (${formatMinutesAsTime(conflict.startMinutes)}).`,
      };
    }
  }

  return { ok: true, schedule: normalized };
}

function getLocalOccurrenceStart(baseDate: Date, dayOffset: number, startMinutes: number): number {
  const hours = Math.floor(startMinutes / 60);
  const minutes = startMinutes % 60;
  return new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate() + dayOffset,
    hours,
    minutes,
    0,
    0,
  ).getTime();
}

/**
 * Finds the active occurrence at `now` for a single enabled schedule, checking yesterday
 * as well as today so windows crossing local midnight are handled cleanly.
 */
export function findActiveOccurrence(
  schedule: ScheduleItem,
  now: number,
  triggeredKeys: ReadonlySet<string>,
): ScheduleOccurrence | null {
  if (!schedule.enabled) {
    return null;
  }

  const baseDate = new Date(now);

  // Check yesterday (-1) for cross-midnight windows, then today (0)
  for (const dayOffset of [-1, 0]) {
    const startDate = new Date(
      baseDate.getFullYear(),
      baseDate.getMonth(),
      baseDate.getDate() + dayOffset,
      12,
      0,
      0,
      0,
    );
    const dayOfWeek = startDate.getDay() as DayOfWeek;
    if (!schedule.days.includes(dayOfWeek)) {
      continue;
    }

    const occurrenceStartMs = getLocalOccurrenceStart(baseDate, dayOffset, schedule.startMinutes);
    const occurrenceEndMs = occurrenceStartMs + schedule.lengthMinutes * 60_000;

    if (now >= occurrenceStartMs && now < occurrenceEndMs) {
      const occurrenceKey = getOccurrenceKey(schedule.id, occurrenceStartMs);
      if (triggeredKeys.has(occurrenceKey)) {
        return null;
      }

      const remainingMs = occurrenceEndMs - now;
      const remainingMinutes = Math.min(
        schedule.lengthMinutes,
        Math.max(1, Math.ceil(remainingMs / 60_000)),
      );

      return {
        schedule,
        occurrenceStartMs,
        occurrenceEndMs,
        occurrenceKey,
        remainingMinutes,
      };
    }
  }

  return null;
}

/**
 * Finds the next future start timestamp strictly after `afterMs` for an enabled schedule.
 */
export function getNextOccurrenceStart(schedule: ScheduleItem, afterMs: number): number | null {
  if (!schedule.enabled || schedule.days.length === 0) {
    return null;
  }

  const baseDate = new Date(afterMs);

  for (let dayOffset = 0; dayOffset <= 7; dayOffset += 1) {
    const candidateDayDate = new Date(
      baseDate.getFullYear(),
      baseDate.getMonth(),
      baseDate.getDate() + dayOffset,
      12,
      0,
      0,
      0,
    );
    const dayOfWeek = candidateDayDate.getDay() as DayOfWeek;
    if (!schedule.days.includes(dayOfWeek)) {
      continue;
    }

    const occurrenceStartMs = getLocalOccurrenceStart(baseDate, dayOffset, schedule.startMinutes);
    if (occurrenceStartMs > afterMs) {
      return occurrenceStartMs;
    }
  }

  return null;
}
