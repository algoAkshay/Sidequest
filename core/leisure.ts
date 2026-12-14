export interface LeisureUsage {
  /** Local calendar date in YYYY-MM-DD format. */
  date: string;
  /** Milliseconds of leisure used on that date. */
  usedMs: number;
}

export interface DayLeisureSlice {
  date: string;
  durationMs: number;
}

/**
 * Formats a timestamp into the local calendar date YYYY-MM-DD.
 */
export function formatLocalDate(timestampMs: number): string {
  const date = new Date(timestampMs);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Returns the timestamp of the next local midnight (00:00:00.000) strictly after timestampMs.
 */
export function getNextLocalMidnight(timestampMs: number): number {
  const date = new Date(timestampMs);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, 0, 0, 0, 0).getTime();
}

/**
 * Normalizes saved leisure usage against the current local date.
 * If the saved date does not match today, used time resets to 0.
 */
export function normalizeLeisureUsage(
  usage: LeisureUsage | null | undefined,
  nowMs: number,
): LeisureUsage {
  const today = formatLocalDate(nowMs);
  if (!usage || usage.date !== today) {
    return { date: today, usedMs: 0 };
  }

  return {
    date: today,
    usedMs: Math.max(0, usage.usedMs),
  };
}

/**
 * Reads used leisure time in milliseconds for the current local date.
 */
export function getUsedLeisureMs(usage: LeisureUsage | null | undefined, nowMs: number): number {
  return normalizeLeisureUsage(usage, nowMs).usedMs;
}

/**
 * Computes remaining daily leisure allowance in milliseconds for the current local date.
 */
export function getRemainingAllowanceMs(
  allowanceMinutes: number,
  usage: LeisureUsage | null | undefined,
  nowMs: number,
): number {
  const allowanceMs = Math.max(0, allowanceMinutes) * 60_000;
  return Math.max(0, allowanceMs - getUsedLeisureMs(usage, nowMs));
}

/**
 * Splits a [startMs, endMs] duration across local midnight boundaries into per-date slices.
 */
export function splitDurationByLocalMidnight(startMs: number, endMs: number): DayLeisureSlice[] {
  if (endMs <= startMs) {
    return [];
  }

  const slices: DayLeisureSlice[] = [];
  let cursor = startMs;

  while (cursor < endMs) {
    const nextMidnight = getNextLocalMidnight(cursor);
    const sliceEnd = Math.min(endMs, nextMidnight);
    slices.push({
      date: formatLocalDate(cursor),
      durationMs: sliceEnd - cursor,
    });
    cursor = sliceEnd;
  }

  return slices;
}

/**
 * Applies a completed break interval [breakStartMs, breakEndMs] to the stored usage.
 * Splits across local midnight so only the post-midnight portion counts toward the new day.
 */
export function applyBreakUsage(
  currentUsage: LeisureUsage | null | undefined,
  breakStartMs: number,
  breakEndMs: number,
): { slices: DayLeisureSlice[]; updatedUsage: LeisureUsage } {
  const slices = splitDurationByLocalMidnight(breakStartMs, breakEndMs);
  const today = formatLocalDate(breakEndMs);
  const baseUsedToday = getUsedLeisureMs(currentUsage, breakEndMs);
  const addedToday = slices.find((slice) => slice.date === today)?.durationMs ?? 0;

  return {
    slices,
    updatedUsage: {
      date: today,
      usedMs: baseUsedToday + addedToday,
    },
  };
}
