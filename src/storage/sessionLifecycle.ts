import { getRemainingAllowanceMs } from '@/core/leisure';
import { applyXpDelta, calculateSessionXpDelta } from '@/core/motivation';
import {
  type ActiveBreak,
  createDesignatedBreak,
  createInitialRuleState,
  getChargedBreakEndMs,
} from '@/core/rules';
import {
  type ActiveSession,
  type FinishedSession,
  createSession,
  finishSession,
  isSessionExpired,
  pauseSession,
  resumeSession,
  validateEarlyEndReason,
} from '@/core/session';
import { STALE_HEARTBEAT_THRESHOLD_MS, closeOpenSegment } from '@/core/tracking';
import { db } from './db';
import {
  clearActiveBreak,
  clearActiveSession,
  clearActiveWarningNotice,
  clearAllTabDecisions,
  clearAllTabReturnEntries,
  clearOpenSegment,
  clearSessionRuleState,
  getActiveBreak,
  getActiveSession,
  getAllTabReturnEntries,
  getLeisureUsage,
  getOpenSegment,
  getSessionRuleState,
  getSettings,
  getStoredMotivation,
  recordLeisureBreak,
  saveActiveBreak,
  saveActiveSession,
  saveSessionRuleState,
  saveStoredMotivation,
} from './index';
import {
  BREAK_END_ALARM,
  DISTRACTION_THRESHOLD_ALARM,
  HEARTBEAT_ALARM,
  SESSION_END_ALARM,
} from './types';

async function scheduleSessionAlarm(endTimeMs: number): Promise<void> {
  await chrome.alarms.clear(SESSION_END_ALARM);
  await chrome.alarms.create(SESSION_END_ALARM, { when: endTimeMs });
}

async function clearSessionAlarm(): Promise<void> {
  await chrome.alarms.clear(SESSION_END_ALARM);
}

async function closeAndPersistOpenSegment(endAtMs: number, now: number): Promise<void> {
  const open = await getOpenSegment();
  if (!open) {
    return;
  }

  const effectiveEnd =
    now - open.lastHeartbeat > STALE_HEARTBEAT_THRESHOLD_MS
      ? Math.max(open.start, open.lastHeartbeat)
      : Math.max(open.start, endAtMs);

  const closed = closeOpenSegment(open, effectiveEnd, () => crypto.randomUUID());
  if (closed.length > 0) {
    await db.segments.bulkPut(closed);
  }
  await clearOpenSegment();
}

async function restorePromptAndBlockTabs(): Promise<void> {
  if (!chrome.tabs?.query || !chrome.runtime?.getURL) {
    return;
  }

  const promptPrefix = chrome.runtime.getURL('/prompt.html');
  const blockPrefix = chrome.runtime.getURL('/block.html');
  const entries = await getAllTabReturnEntries();
  const tabs = await chrome.tabs.query({});

  for (const tab of tabs) {
    if (tab.id === undefined || !tab.url) {
      continue;
    }

    if (tab.url.startsWith(promptPrefix) || tab.url.startsWith(blockPrefix)) {
      const entry = entries[String(tab.id)];
      if (entry?.returnUrl) {
        await chrome.tabs.update(tab.id, { url: entry.returnUrl });
      }
    }
  }

  await clearAllTabReturnEntries();
  await clearAllTabDecisions();
}

/**
 * Starts a designated break for the active session, clamped to the remaining daily allowance.
 */
export async function startDesignatedBreak(
  requestedMinutes: number,
  now = Date.now(),
): Promise<ActiveBreak | null> {
  const activeSession = await getActiveSession();
  if (!activeSession || activeSession.status !== 'running') {
    return null;
  }

  const [settings, usage] = await Promise.all([getSettings(), getLeisureUsage(now)]);
  const created = createDesignatedBreak({
    id: crypto.randomUUID(),
    sessionId: activeSession.id,
    requestedMinutes,
    allowanceMinutes: settings.dailyAllowanceMinutes,
    usage,
    now,
  });

  if (!created) {
    return null;
  }

  await saveActiveBreak(created);
  await chrome.alarms.clear(BREAK_END_ALARM);
  await chrome.alarms.create(BREAK_END_ALARM, { when: created.endTime });
  await db.events.put({
    id: crypto.randomUUID(),
    sessionId: activeSession.id,
    type: 'break',
    time: now,
  });

  return created;
}

/**
 * Ends the active designated break, charges only elapsed time, and clears break state/alarm.
 */
export async function endBreak(options?: { now?: number }): Promise<{
  endedBreak: ActiveBreak | null;
  allowanceExhausted: boolean;
}> {
  const now = options?.now ?? Date.now();
  const activeBreak = await getActiveBreak();

  if (!activeBreak) {
    await chrome.alarms.clear(BREAK_END_ALARM);
    const [settings, usage] = await Promise.all([getSettings(), getLeisureUsage(now)]);
    const remaining = getRemainingAllowanceMs(settings.dailyAllowanceMinutes, usage, now);
    return { endedBreak: null, allowanceExhausted: remaining <= 0 };
  }

  const chargedEnd = getChargedBreakEndMs(activeBreak, now);
  const { updatedUsage } = await recordLeisureBreak(activeBreak.start, chargedEnd);
  await clearActiveBreak();
  await chrome.alarms.clear(BREAK_END_ALARM);

  const settings = await getSettings();
  const remaining = getRemainingAllowanceMs(settings.dailyAllowanceMinutes, updatedUsage, now);

  return {
    endedBreak: activeBreak,
    allowanceExhausted: remaining <= 0,
  };
}

/**
 * Ends the active session, ends any active break, closes any open segment,
 * clears storage/alarms, saves the session, and restores tabs on prompt/block pages.
 */
export async function endSession(options?: {
  completed?: boolean;
  now?: number;
  earlyEndReason?: string;
}): Promise<FinishedSession | null> {
  const session = await getActiveSession();
  if (!session) {
    await clearSessionAlarm();
    await chrome.alarms.clear(HEARTBEAT_ALARM);
    await chrome.alarms.clear(BREAK_END_ALARM);
    await chrome.alarms.clear(DISTRACTION_THRESHOLD_ALARM);
    return null;
  }

  const now = options?.now ?? Date.now();
  const ruleState = await getSessionRuleState();
  const isCompleted = options?.completed ?? isSessionExpired(session, now);

  let validatedReason: string | undefined;
  if (!isCompleted && ruleState?.sessionId === session.id && ruleState.blocked) {
    const check = validateEarlyEndReason(options?.earlyEndReason ?? '');
    if (!check.ok) {
      throw new Error(check.error);
    }
    validatedReason = check.reason;
  }

  const finished = finishSession(session, now, options?.completed, validatedReason);

  await endBreak({ now: finished.end });
  await closeAndPersistOpenSegment(finished.end, now);
  await db.sessions.put(finished);

  const motivation = await getStoredMotivation();
  if (!motivation.awardedSessionIds.includes(finished.id)) {
    const [sessionSegments, sessionEvents] = await Promise.all([
      db.segments.where('sessionId').equals(finished.id).toArray(),
      db.events.where('sessionId').equals(finished.id).toArray(),
    ]);
    const delta = calculateSessionXpDelta({
      session: finished,
      segments: sessionSegments,
      events: sessionEvents,
    });
    await saveStoredMotivation({
      xp: applyXpDelta(motivation.xp, delta),
      awardedSessionIds: [...motivation.awardedSessionIds, finished.id],
    });
  }

  await clearActiveSession();
  await clearSessionRuleState();
  await clearActiveWarningNotice();
  await clearSessionAlarm();
  await chrome.alarms.clear(HEARTBEAT_ALARM);
  await chrome.alarms.clear(BREAK_END_ALARM);
  await chrome.alarms.clear(DISTRACTION_THRESHOLD_ALARM);

  await restorePromptAndBlockTabs();

  return finished;
}

/**
 * Clears all extension data across chrome.storage, Dexie, and alarms.
 */
export async function deleteAllData(): Promise<void> {
  await chrome.alarms.clearAll();
  await chrome.storage.local.clear();
  await chrome.storage.session.clear();
  await Promise.all([db.segments.clear(), db.sessions.clear(), db.events.clear()]);
}

/**
 * Checks whether the stored session has expired (or needs its alarm restored) on startup.
 */
export async function checkExpiredSession(now = Date.now()): Promise<FinishedSession | null> {
  const session = await getActiveSession();
  if (!session) {
    return null;
  }

  if (isSessionExpired(session, now)) {
    return endSession({ completed: true, now });
  }

  if (session.status === 'running' && session.endTime !== null) {
    const existingAlarm = await chrome.alarms.get(SESSION_END_ALARM);
    if (!existingAlarm) {
      await scheduleSessionAlarm(session.endTime);
    }
  } else if (session.status === 'paused') {
    await clearSessionAlarm();
  }

  return null;
}

/**
 * Starts a new focus session, persists it, initializes rule state, and schedules completion alarm.
 */
export async function startNewSession(
  goal: string,
  plannedMinutes: number,
  now = Date.now(),
  goalId?: string,
): Promise<ActiveSession> {
  await checkExpiredSession(now);

  const session = createSession({
    id: crypto.randomUUID(),
    ...(goalId ? { goalId } : {}),
    goal,
    plannedMinutes,
    now,
  });

  await saveActiveSession(session);
  await saveSessionRuleState(createInitialRuleState(session.id));
  if (session.endTime !== null) {
    await scheduleSessionAlarm(session.endTime);
  }

  return session;
}

/**
 * Pauses the running session, freezes countdown and goal time, ends any active break,
 * and keeps counting distraction time, prompts, and blocks.
 */
export async function pauseActiveSession(now = Date.now()): Promise<{
  session: ActiveSession | null;
  finished: FinishedSession | null;
}> {
  const session = await getActiveSession();
  if (!session) {
    return { session: null, finished: null };
  }

  if (isSessionExpired(session, now)) {
    const finished = await endSession({ completed: true, now });
    return { session: null, finished };
  }

  await endBreak({ now });
  const open = await getOpenSegment();
  if (open && open.category !== 'distraction') {
    await closeAndPersistOpenSegment(now, now);
  }

  const paused = pauseSession(session, now);
  await saveActiveSession(paused);
  await clearSessionAlarm();
  await chrome.alarms.clear(BREAK_END_ALARM);

  return { session: paused, finished: null };
}

/**
 * Resumes a paused session and re-creates the completion alarm for the remaining time.
 */
export async function resumeActiveSession(now = Date.now()): Promise<ActiveSession | null> {
  const session = await getActiveSession();
  if (!session) {
    return null;
  }

  const resumed = resumeSession(session, now);
  await saveActiveSession(resumed);

  if (resumed.endTime !== null) {
    await scheduleSessionAlarm(resumed.endTime);
  }

  return resumed;
}
