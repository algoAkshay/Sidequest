import { resolveTabCategoryAndEnforce, syncDistractionClock } from '@/background/rulesEngine';
import { getEffectiveDistractionScheduleMs } from '@/core/rules';
import {
  HEARTBEAT_INTERVAL_MINUTES,
  type IdleState,
  type TrackingSnapshot,
  closeOpenSegment,
  extractTrackedDomain,
  reconcileTracking,
  recoverStaleOpenSegment,
} from '@/core/tracking';
import {
  clearOpenSegment,
  getActiveSession,
  getOpenSegment,
  getSettings,
  hasAcceptedConsent,
  saveOpenSegment,
} from '@/storage';
import { db } from '@/storage/db';
import { HEARTBEAT_ALARM } from '@/storage/types';

let trackingQueue: Promise<void> = Promise.resolve();

function enqueueTrackingTask(task: () => Promise<void>): Promise<void> {
  const run = trackingQueue.then(task, task);
  trackingQueue = run.catch(() => undefined);
  return run;
}

async function queryIdleState(idleTimeoutMinutes: number): Promise<IdleState> {
  return chrome.idle.queryState(idleTimeoutMinutes * 60);
}

async function captureTrackingSnapshot(): Promise<TrackingSnapshot> {
  const activeSession = await getActiveSession();
  if (!activeSession) {
    return {
      sessionRunning: false,
      sessionPaused: false,
      sessionId: null,
      windowFocused: false,
      tabActive: false,
      incognito: false,
      audible: false,
      idleState: 'active',
      domain: null,
    };
  }

  const sessionRunning = activeSession.status === 'running';
  const sessionPaused = activeSession.status === 'paused';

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
      sessionRunning,
      sessionPaused,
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
      sessionRunning,
      sessionPaused,
      sessionId: activeSession.id,
      windowFocused: true,
      tabActive: false,
      incognito: Boolean(focusedWindow.incognito),
      audible: false,
      idleState: 'active',
      domain: null,
    };
  }

  const settings = await getSettings();
  const idleState = await queryIdleState(settings.idleTimeoutMinutes);
  const incognito = Boolean(focusedWindow.incognito || activeTab.incognito);
  const rawUrl = activeTab.pendingUrl || activeTab.url;

  return {
    sessionRunning,
    sessionPaused,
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
 * Enforces prompt/block rules, updates the open tracking segment, and evaluates distraction limits.
 */
export function syncTracking(): Promise<void> {
  return enqueueTrackingTask(async () => {
    if (!(await hasAcceptedConsent())) {
      await clearOpenSegment();
      await ensureHeartbeatAlarm(false);
      return;
    }

    const now = Date.now();
    const { category, redirectedToRulePage, activeDistractingTab } =
      await resolveTabCategoryAndEnforce(now);
    const open = await getOpenSegment();
    const snapshot = await captureTrackingSnapshot();

    const effectiveSnapshot: TrackingSnapshot = redirectedToRulePage
      ? { ...snapshot, domain: null }
      : snapshot;

    const { nextOpen, closedSegments } = reconcileTracking(
      open,
      effectiveSnapshot,
      category,
      now,
      () => crypto.randomUUID(),
    );

    if (closedSegments.length > 0) {
      await db.segments.bulkPut(closedSegments);
    }

    let finalOpen = nextOpen;
    if (finalOpen) {
      await saveOpenSegment(finalOpen);
    } else {
      await clearOpenSegment();
    }

    const activeSession = await getActiveSession();
    if (activeSession) {
      const settings = await getSettings();
      const thresholds = getEffectiveDistractionScheduleMs(
        settings.distractionLimits,
        import.meta.env.VITE_DEV_FAST_THRESHOLDS === 'true',
      );
      const { triggeredBlock } = await syncDistractionClock(
        activeSession.id,
        finalOpen,
        now,
        thresholds,
        activeDistractingTab,
      );
      if (triggeredBlock) {
        if (finalOpen && finalOpen.category === 'distraction') {
          const blockedClose = closeOpenSegment(finalOpen, now, () => crypto.randomUUID());
          if (blockedClose.length > 0) {
            await db.segments.bulkPut(blockedClose);
          }
          await clearOpenSegment();
          finalOpen = null;
        }
        await resolveTabCategoryAndEnforce(now);
      }
    }

    await ensureHeartbeatAlarm(finalOpen !== null);
  });
}
