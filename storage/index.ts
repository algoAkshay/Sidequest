import {
  DEFAULT_ALLOWANCE_MINUTES,
  MAX_DURATION_MINUTES,
  MIN_ALLOWANCE_MINUTES,
} from '@/core/duration';
import {
  type DayLeisureSlice,
  type LeisureUsage,
  applyBreakUsage,
  normalizeLeisureUsage,
} from '@/core/leisure';
import type { ActiveSession } from '@/core/session';
import type { OpenSegment } from '@/core/tracking';
import { DEFAULT_SETTINGS, STORAGE_KEYS, type Settings } from './types';

function sanitizeSettings(raw: unknown): Settings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SETTINGS, blockedSites: [] };
  }

  const record = raw as Partial<Settings>;
  const blockedSites = Array.isArray(record.blockedSites)
    ? record.blockedSites.filter((site): site is string => typeof site === 'string')
    : [];

  const allowance =
    typeof record.dailyAllowanceMinutes === 'number' &&
    Number.isInteger(record.dailyAllowanceMinutes) &&
    record.dailyAllowanceMinutes >= MIN_ALLOWANCE_MINUTES &&
    record.dailyAllowanceMinutes <= MAX_DURATION_MINUTES
      ? record.dailyAllowanceMinutes
      : DEFAULT_ALLOWANCE_MINUTES;

  return {
    blockedSites: [...blockedSites],
    dailyAllowanceMinutes: allowance,
  };
}

/**
 * Reads extension settings from chrome.storage.local with safe defaults.
 */
export async function getSettings(): Promise<Settings> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  return sanitizeSettings(result[STORAGE_KEYS.SETTINGS]);
}

/**
 * Saves extension settings to chrome.storage.local.
 */
export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({
    [STORAGE_KEYS.SETTINGS]: sanitizeSettings(settings),
  });
}

/**
 * Reads the current active focus session, or null if none is active.
 */
export async function getActiveSession(): Promise<ActiveSession | null> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.ACTIVE_SESSION);
  const raw = result[STORAGE_KEYS.ACTIVE_SESSION];
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  return raw as ActiveSession;
}

/**
 * Persists the active focus session to chrome.storage.local.
 */
export async function saveActiveSession(session: ActiveSession): Promise<void> {
  await chrome.storage.local.set({
    [STORAGE_KEYS.ACTIVE_SESSION]: session,
  });
}

/**
 * Removes the active focus session from chrome.storage.local.
 */
export async function clearActiveSession(): Promise<void> {
  await chrome.storage.local.remove(STORAGE_KEYS.ACTIVE_SESSION);
}

/**
 * Reads the currently persisted open tracking segment, or null if none is open.
 */
export async function getOpenSegment(): Promise<OpenSegment | null> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.OPEN_SEGMENT);
  const raw = result[STORAGE_KEYS.OPEN_SEGMENT];
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  return raw as OpenSegment;
}

/**
 * Persists the currently open tracking segment to chrome.storage.local.
 */
export async function saveOpenSegment(segment: OpenSegment): Promise<void> {
  await chrome.storage.local.set({
    [STORAGE_KEYS.OPEN_SEGMENT]: segment,
  });
}

/**
 * Removes the persisted open tracking segment from chrome.storage.local.
 */
export async function clearOpenSegment(): Promise<void> {
  await chrome.storage.local.remove(STORAGE_KEYS.OPEN_SEGMENT);
}

/**
 * Reads used leisure time for today's local date (YYYY-MM-DD).
 * Automatically treats any saved date other than today as 0 used ms.
 */
export async function getLeisureUsage(nowMs = Date.now()): Promise<LeisureUsage> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.LEISURE_USAGE);
  const raw = result[STORAGE_KEYS.LEISURE_USAGE] as LeisureUsage | undefined;
  return normalizeLeisureUsage(raw, nowMs);
}

/**
 * Persists a leisure usage record to chrome.storage.local.
 */
export async function saveLeisureUsage(usage: LeisureUsage): Promise<void> {
  await chrome.storage.local.set({
    [STORAGE_KEYS.LEISURE_USAGE]: usage,
  });
}

/**
 * Records a leisure break interval, splitting across local midnight if needed.
 * Any saved usage from an earlier date is treated as 0 before adding today's slice.
 */
export async function recordLeisureBreak(
  breakStartMs: number,
  breakEndMs: number,
): Promise<{ slices: DayLeisureSlice[]; updatedUsage: LeisureUsage }> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.LEISURE_USAGE);
  const raw = result[STORAGE_KEYS.LEISURE_USAGE] as LeisureUsage | undefined;
  const applied = applyBreakUsage(raw, breakStartMs, breakEndMs);
  await saveLeisureUsage(applied.updatedUsage);
  return applied;
}

/**
 * Subscribes to changes on Digital Discipline keys in chrome.storage.local.
 */
export function subscribeToStorageChanges(onChange: () => void): () => void {
  const watchedKeys = new Set<string>(Object.values(STORAGE_KEYS));

  const listener = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
    if (areaName !== 'local') {
      return;
    }

    if (Object.keys(changes).some((key) => watchedKeys.has(key))) {
      onChange();
    }
  };

  chrome.storage.onChanged.addListener(listener);
  return () => {
    chrome.storage.onChanged.removeListener(listener);
  };
}
