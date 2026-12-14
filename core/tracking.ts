import { formatLocalDate, getNextLocalMidnight } from './leisure';

export type SegmentCategory = 'goal' | 'leisure' | 'distraction';

export type IdleState = 'active' | 'idle' | 'locked';

export interface SegmentRecord {
  id: string;
  sessionId: string;
  domain: string;
  start: number;
  end: number;
  category: SegmentCategory;
}

export interface OpenSegment {
  id: string;
  sessionId: string;
  domain: string;
  start: number;
  lastHeartbeat: number;
  category: SegmentCategory;
}

export interface TrackingSnapshot {
  sessionRunning: boolean;
  /** When paused, only distraction segments are counted; goal and leisure time freeze. */
  sessionPaused?: boolean;
  sessionId: string | null;
  windowFocused: boolean;
  tabActive: boolean;
  incognito: boolean;
  audible: boolean;
  idleState: IdleState;
  domain: string | null;
}

export const IDLE_DETECTION_SECONDS = 60;
export const HEARTBEAT_INTERVAL_MINUTES = 0.5;
export const STALE_HEARTBEAT_THRESHOLD_MS = 90_000;

/**
 * Extracts only the normalized hostname from an http/https URL.
 * Returns null for browser-internal, extension, file, or invalid URLs.
 */
export function extractTrackedDomain(rawUrl: string | undefined): string | null {
  if (!rawUrl) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  let hostname = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (hostname.startsWith('www.')) {
    hostname = hostname.slice(4);
  }

  return hostname || null;
}

/**
 * Determines whether browser activity should be counted for the given state snapshot.
 * While paused, only distraction time is counted; goal and leisure time stay frozen.
 */
export function shouldTrackSnapshot(
  snapshot: TrackingSnapshot,
  category: SegmentCategory = 'goal',
): boolean {
  const hasSession = snapshot.sessionRunning || Boolean(snapshot.sessionPaused);
  if (!hasSession || !snapshot.sessionId) {
    return false;
  }

  if (snapshot.sessionPaused && !snapshot.sessionRunning && category !== 'distraction') {
    return false;
  }

  if (!snapshot.windowFocused || !snapshot.tabActive || snapshot.incognito) {
    return false;
  }

  if (!snapshot.domain) {
    return false;
  }

  if (snapshot.idleState === 'locked') {
    return false;
  }

  if (snapshot.idleState === 'idle' && !snapshot.audible) {
    return false;
  }

  return true;
}

/**
 * Closes an open segment at endMs, splitting across local midnight boundaries if needed.
 */
export function closeOpenSegment(
  open: OpenSegment,
  endMs: number,
  idFactory: () => string,
): SegmentRecord[] {
  if (endMs <= open.start) {
    return [];
  }

  const closed: SegmentRecord[] = [];
  let cursor = open.start;
  let isFirst = true;

  while (cursor < endMs) {
    const nextMidnight = getNextLocalMidnight(cursor);
    const sliceEnd = Math.min(endMs, nextMidnight);

    closed.push({
      id: isFirst ? open.id : idFactory(),
      sessionId: open.sessionId,
      domain: open.domain,
      start: cursor,
      end: sliceEnd,
      category: open.category,
    });

    isFirst = false;
    cursor = sliceEnd;
  }

  return closed;
}

/**
 * Closes a stale open segment at its last recorded heartbeat after a restart or sleep gap.
 */
export function recoverStaleOpenSegment(
  open: OpenSegment,
  now: number,
  options: {
    forceStale: boolean;
    staleThresholdMs?: number;
    idFactory: () => string;
  },
): { recoveredOpen: OpenSegment | null; closedSegments: SegmentRecord[] } {
  const threshold = options.staleThresholdMs ?? STALE_HEARTBEAT_THRESHOLD_MS;
  const isStale = options.forceStale || now - open.lastHeartbeat > threshold;

  if (!isStale) {
    return {
      recoveredOpen: open,
      closedSegments: [],
    };
  }

  const endAt = Math.max(open.start, open.lastHeartbeat);
  return {
    recoveredOpen: null,
    closedSegments: closeOpenSegment(open, endAt, options.idFactory),
  };
}

/**
 * Reconciles the persisted open segment against the current browser snapshot at `now`.
 * Flushes prior-day slices across local midnight and updates the heartbeat when continuing.
 */
export function reconcileTracking(
  open: OpenSegment | null,
  snapshot: TrackingSnapshot,
  category: SegmentCategory,
  now: number,
  idFactory: () => string,
): { nextOpen: OpenSegment | null; closedSegments: SegmentRecord[] } {
  if (!shouldTrackSnapshot(snapshot, category)) {
    if (!open) {
      return { nextOpen: null, closedSegments: [] };
    }

    return {
      nextOpen: null,
      closedSegments: closeOpenSegment(open, now, idFactory),
    };
  }

  const sessionId = snapshot.sessionId!;
  const domain = snapshot.domain!;

  if (
    open &&
    open.sessionId === sessionId &&
    open.domain === domain &&
    open.category === category
  ) {
    if (formatLocalDate(open.start) === formatLocalDate(now)) {
      return {
        nextOpen: {
          ...open,
          lastHeartbeat: Math.max(open.lastHeartbeat, now),
        },
        closedSegments: [],
      };
    }

    // Crossed local midnight while continuing: flush previous day(s) up to today's midnight
    const closedAll = closeOpenSegment(open, now, idFactory);
    const todayDate = formatLocalDate(now);
    const todaySlice = closedAll.find((seg) => formatLocalDate(seg.start) === todayDate);
    const pastSlices = closedAll.filter((seg) => formatLocalDate(seg.start) !== todayDate);

    return {
      nextOpen: {
        id: todaySlice?.id ?? idFactory(),
        sessionId,
        domain,
        start: todaySlice?.start ?? now,
        lastHeartbeat: now,
        category,
      },
      closedSegments: pastSlices,
    };
  }

  const closedSegments = open ? closeOpenSegment(open, now, idFactory) : [];
  return {
    nextOpen: {
      id: idFactory(),
      sessionId,
      domain,
      start: now,
      lastHeartbeat: now,
      category,
    },
    closedSegments,
  };
}
