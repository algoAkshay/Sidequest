import {
  type ActiveSession,
  type FinishedSession,
  createSession,
  finishSession,
  isSessionExpired,
  pauseSession,
  resumeSession,
} from '@/core/session';
import { STALE_HEARTBEAT_THRESHOLD_MS, closeOpenSegment } from '@/core/tracking';
import { db } from './db';
import {
  clearActiveSession,
  clearOpenSegment,
  getActiveSession,
  getOpenSegment,
  saveActiveSession,
} from './index';
import { HEARTBEAT_ALARM, SESSION_END_ALARM } from './types';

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

/**
 * Ends the active session, closes any open segment, clears storage/alarms, and saves the session.
 */
export async function endSession(options?: {
  completed?: boolean;
  now?: number;
}): Promise<FinishedSession | null> {
  const session = await getActiveSession();
  if (!session) {
    await clearSessionAlarm();
    await chrome.alarms.clear(HEARTBEAT_ALARM);
    return null;
  }

  const now = options?.now ?? Date.now();
  const finished = finishSession(session, now, options?.completed);

  await closeAndPersistOpenSegment(finished.end, now);
  await db.sessions.put(finished);
  await clearActiveSession();
  await clearSessionAlarm();
  await chrome.alarms.clear(HEARTBEAT_ALARM);

  return finished;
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
 * Starts a new focus session, persists it, and schedules its completion alarm.
 */
export async function startNewSession(
  goal: string,
  plannedMinutes: number,
  now = Date.now(),
): Promise<ActiveSession> {
  await checkExpiredSession(now);

  const session = createSession({
    id: crypto.randomUUID(),
    goal,
    plannedMinutes,
    now,
  });

  await saveActiveSession(session);
  if (session.endTime !== null) {
    await scheduleSessionAlarm(session.endTime);
  }

  return session;
}

/**
 * Pauses the running session, freezes remaining time, closes the open segment, and clears alarms.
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

  await closeAndPersistOpenSegment(now, now);

  const paused = pauseSession(session, now);
  await saveActiveSession(paused);
  await clearSessionAlarm();
  await chrome.alarms.clear(HEARTBEAT_ALARM);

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
