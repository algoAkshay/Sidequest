export const MAX_DURATION_MINUTES = 24 * 60; // 1440 minutes (24 hours)
export const MIN_SESSION_MINUTES = 1;
export const DEFAULT_SESSION_MINUTES = 25;
export const MIN_ALLOWANCE_MINUTES = 0;
export const DEFAULT_ALLOWANCE_MINUTES = 30;

export interface HoursAndMinutes {
  hours: number;
  minutes: number;
}

export type DurationParseResult = { ok: true; totalMinutes: number } | { ok: false; error: string };

export interface DurationBounds {
  minMinutes: number;
  maxMinutes: number;
  label: string;
}

/**
 * Splits a total minute count into whole hours and remaining minutes.
 */
export function minutesToHoursAndMinutes(totalMinutes: number): HoursAndMinutes {
  const safe = Math.max(0, Math.floor(totalMinutes));
  return {
    hours: Math.floor(safe / 60),
    minutes: safe % 60,
  };
}

function parseNonNegativeIntField(raw: number | string): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || !Number.isInteger(raw) || raw < 0) {
      return null;
    }
    return raw;
  }

  const trimmed = raw.trim();
  if (trimmed === '') {
    return 0;
  }

  if (!/^\d+$/.test(trimmed)) {
    return null;
  }

  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return null;
  }

  return parsed;
}

/**
 * Parses separate hours and minutes inputs into total minutes within the given bounds.
 */
export function parseHoursAndMinutes(
  hoursInput: number | string,
  minutesInput: number | string,
  bounds: DurationBounds,
): DurationParseResult {
  const hours = parseNonNegativeIntField(hoursInput);
  const minutes = parseNonNegativeIntField(minutesInput);

  if (hours === null || minutes === null) {
    return {
      ok: false,
      error: `${bounds.label} must use whole, non-negative numbers for hours and minutes.`,
    };
  }

  const totalMinutes = hours * 60 + minutes;

  if (totalMinutes < bounds.minMinutes) {
    return {
      ok: false,
      error: `${bounds.label} must be at least ${bounds.minMinutes} minute${bounds.minMinutes === 1 ? '' : 's'}.`,
    };
  }

  if (totalMinutes > bounds.maxMinutes) {
    const maxHours = Math.floor(bounds.maxMinutes / 60);
    return {
      ok: false,
      error: `${bounds.label} cannot exceed ${maxHours} hours (${bounds.maxMinutes} minutes).`,
    };
  }

  return { ok: true, totalMinutes };
}

/**
 * Formats a remaining duration in milliseconds as HH:MM:SS.
 * Rounds partial seconds up so 00:00:00 appears only when remaining time reaches 0.
 */
export function formatDurationHMS(remainingMs: number): string {
  const totalSeconds = Math.ceil(Math.max(0, remainingMs) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return [
    String(hours).padStart(2, '0'),
    String(minutes).padStart(2, '0'),
    String(seconds).padStart(2, '0'),
  ].join(':');
}
