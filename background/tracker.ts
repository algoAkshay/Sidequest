import {
  HEARTBEAT_INTERVAL_MINUTES,
  IDLE_DETECTION_SECONDS,
  type IdleState,
  type SegmentCategory,
  type TrackingSnapshot,
  extractTrackedDomain,
  reconcileTracking,
  recoverStaleOpenSegment,
} from '@/core/tracking';
import { clearOpenSegment, getActiveSession, getOpenSegment, saveOpenSegment } from '@/storage';
import { db } from '@/storage/db';
import { HEARTBEAT_ALARM } from '@/storage/types';

let trackingQueue: Promise<void> = Promise.resolve();

function enqueueTrackingTask(task: () => Promise<void>): Promise<void> {
  const run = trackingQueue.then(task, task);
  trackingQueue = run.catch(() => undefined);
  return run;
}

async function queryIdleState(): Promise<IdleState> {
  return chrome.idle.queryState(IDLE_DETECTION_SECONDS);
}

async function captureTrackingSnapshot(): Promise<TrackingSnapshot> {
  const activeSession = await getActiveSession();
  const sessionRunning = Boolean(activeSession && activeSession.status === 'running');

  if (!sessionRunning || !activeSession) {
    return {
      sessionRunning: false,
      sessionId: null,
      windowFocused: false,
      tabActive: false,
      incognito: false,
      audible: false,
      idleState: 'active',
      domain: null,
    };
  }

  let focusedWindow: chrome.windows.Window | null = null;
  try {
    focusedWindow = await chrome.windows.getLastFocused({ populate: false });
  } catch {
    focusedWindow = null;
  }

  const windowFocused = Boolean(
    focusedWindow && focusedWindow.focused && focusedWindow.state !== 'minimized',
  );

  if (!windowFocused || focusedWindow?.id === undefined) {
    return {
      sessionRunning: true,
      sessionId: activeSession.id,
      windowFocused: false,
      tabActive: false,
      incognito: false,
      audible: false,
      idleState: 'active',
      domain: null,
    };
  }

  const [activeTab] = await chrome.tabs.query({
    active: true,
    windowId: focusedWindow.id,
  });

  if (!activeTab) {
    return {
      sessionRunning: true,
      sessionId: activeSession.id,
      windowFocused: true,
      tabActive: false,
      incognito: Boolean(focusedWindow.incognito),
      audible: false,
      idleState: 'active',
      domain: null,
    };
  }

  const idleState = await queryIdleState();
  const incognito = Boolean(focusedWindow.incognito || activeTab.incognito);
  const rawUrl = activeTab.pendingUrl || activeTab.url;

  return {
    sessionRunning: true,
    sessionId: activeSession.id,
    windowFocused: true,
    tabActive: Boolean(activeTab.active),
    incognito,
    audible: Boolean(activeTab.audible),
    idleState,
    domain: incognito ? null : extractTrackedDomain(rawUrl),
  };
}

async function ensureHeartbeatAlarm(hasOpenSegment: boolean): Promise<void> {
  if (!hasOpenSegment) {
    await chrome.alarms.clear(HEARTBEAT_ALARM);
    return;
  }

  const existing = await chrome.alarms.get(HEARTBEAT_ALARM);
  if (!existing) {
    await chrome.alarms.create(HEARTBEAT_ALARM, {
      periodInMinutes: HEARTBEAT_INTERVAL_MINUTES,
    });
  }
}

/**
 * Closes any stale open segment left over from a browser restart or sleep gap.
 */
export function recoverStaleTracking(isBrowserStartup: boolean): Promise<void> {
  return enqueueTrackingTask(async () => {
    const open = await getOpenSegment();
    if (!open) {
      return;
    }

    const now = Date.now();
    const { recoveredOpen, closedSegments } = recoverStaleOpenSegment(open, now, {
      forceStale: isBrowserStartup,
      idFactory: () => crypto.randomUUID(),
    });

    if (closedSegments.length > 0) {
      await db.segments.bulkPut(closedSegments);
    }

    if (recoveredOpen) {
      await saveOpenSegment(recoveredOpen);
    } else {
      await clearOpenSegment();
    }
  });
}

/**
 * Synchronizes the persisted open segment with the current active tab, window focus, and idle state.
 */
export function syncTracking(
  categoryResolver?: (domain: string) => Promise<SegmentCategory>,
): Promise<void> {
  return enqueueTrackingTask(async () => {
    const now = Date.now();
    const open = await getOpenSegment();
    const snapshot = await captureTrackingSnapshot();
    const category: SegmentCategory =
      snapshot.domain && categoryResolver ? await categoryResolver(snapshot.domain) : 'goal';

    const { nextOpen, closedSegments } = reconcileTracking(open, snapshot, category, now, () =>
      crypto.randomUUID(),
    );

    if (closedSegments.length > 0) {
      await db.segments.bulkPut(closedSegments);
    }

    if (nextOpen) {
      await saveOpenSegment(nextOpen);
    } else {
      await clearOpenSegment();
    }

    await ensureHeartbeatAlarm(nextOpen !== null);
  });
}
