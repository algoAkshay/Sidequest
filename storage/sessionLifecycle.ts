import {
  type ActiveSession,
  type FinishedSession,
  createSession,
  finishSession,
  isSessionExpired,
  pauseSession,
  resumeSession,
} from '@/core/session';
import { clearActiveSession, getActiveSession, saveActiveSession } from './index';
import { SESSION_END_ALARM } from './types';

async function scheduleSessionAlarm(endTimeMs: number): Promise<void> {
  await chrome.alarms.clear(SESSION_END_ALARM);
  await chrome.alarms.create(SESSION_END_ALARM, { when: endTimeMs });
}

async function clearSessionAlarm(): Promise<void> {
  await chrome.alarms.clear(SESSION_END_ALARM);
}

/**
 * Ends the active session, clears storage and alarm state, and produces the finished record.
 */
export async function endSession(options?: {
  completed?: boolean;
  now?: number;
}): Promise<FinishedSession | null> {
  const session = await getActiveSession();
  if (!session) {
    await clearSessionAlarm();
    return null;
  }

  const now = options?.now ?? Date.now();
  const finished = finishSession(session, now, options?.completed);

  await clearActiveSession();
  await clearSessionAlarm();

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
 * Pauses the running session, freezes remaining time, and clears the completion alarm.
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

  const paused = pauseSession(session, now);
  await saveActiveSession(paused);
  await clearSessionAlarm();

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
