import { MAX_DURATION_MINUTES, MIN_SESSION_MINUTES } from './duration';

export type SessionStatus = 'running' | 'paused';

export interface ActiveSession {
  id: string;
  goalId?: string;
  goal: string;
  plannedMinutes: number;
  start: number;
  endTime: number | null;
  pausedAt: number | null;
  remainingMsOnPause: number | null;
  status: SessionStatus;
}

export interface FinishedSession {
  id: string;
  goalId?: string;
  goal: string;
  plannedMinutes: number;
  start: number;
  end: number;
  completed: boolean;
  earlyEndReason?: string;
}

export type GoalValidationResult = { ok: true; goal: string } | { ok: false; error: string };

/**
 * Validates that a typed reason is provided when ending a blocked session early.
 */
export function validateEarlyEndReason(
  rawReason: string,
): { ok: true; reason: string } | { ok: false; error: string } {
  const reason = rawReason.trim();
  if (!reason) {
    return {
      ok: false,
      error: 'Enter a reason before ending a session early after a block.',
    };
  }
  return { ok: true, reason };
}

/**
 * Trims and validates that a session goal is non-empty.
 */
export function validateGoal(rawGoal: string): GoalValidationResult {
  const goal = rawGoal.trim();
  if (!goal) {
    return { ok: false, error: 'Enter a goal before starting your focus session.' };
  }
  return { ok: true, goal };
}

/**
 * Creates a new running focus session anchored at the given timestamp.
 */
export function createSession(params: {
  id: string;
  goalId?: string;
  goal: string;
  plannedMinutes: number;
  now: number;
}): ActiveSession {
  const goalResult = validateGoal(params.goal);
  if (!goalResult.ok) {
    throw new Error(goalResult.error);
  }

  if (
    !Number.isInteger(params.plannedMinutes) ||
    params.plannedMinutes < MIN_SESSION_MINUTES ||
    params.plannedMinutes > MAX_DURATION_MINUTES
  ) {
    throw new Error(
      `Session length must be between ${MIN_SESSION_MINUTES} and ${MAX_DURATION_MINUTES} minutes.`,
    );
  }

  const durationMs = params.plannedMinutes * 60_000;

  return {
    id: params.id,
    ...(params.goalId ? { goalId: params.goalId } : {}),
    goal: goalResult.goal,
    plannedMinutes: params.plannedMinutes,
    start: params.now,
    endTime: params.now + durationMs,
    pausedAt: null,
    remainingMsOnPause: null,
    status: 'running',
  };
}

/**
 * Computes remaining milliseconds from timestamps when running, or returns the frozen time when paused.
 */
export function getRemainingMs(session: ActiveSession, now: number): number {
  if (session.status === 'paused') {
    return Math.max(0, session.remainingMsOnPause ?? 0);
  }

  if (session.endTime === null) {
    return 0;
  }

  return Math.max(0, session.endTime - now);
}

/**
 * Returns true if a running session has reached or passed its scheduled end timestamp.
 */
export function isSessionExpired(session: ActiveSession, now: number): boolean {
  return session.status === 'running' && session.endTime !== null && now >= session.endTime;
}

/**
 * Freezes remaining session time at the current timestamp.
 */
export function pauseSession(session: ActiveSession, now: number): ActiveSession {
  if (session.status === 'paused') {
    return session;
  }

  const remainingMs = getRemainingMs(session, now);

  return {
    ...session,
    status: 'paused',
    pausedAt: now,
    remainingMsOnPause: remainingMs,
    endTime: null,
  };
}

/**
 * Resumes a paused session by setting a new end timestamp from now + frozen remaining time.
 */
export function resumeSession(session: ActiveSession, now: number): ActiveSession {
  if (session.status === 'running') {
    return session;
  }

  const remainingMs = Math.max(0, session.remainingMsOnPause ?? 0);

  return {
    ...session,
    status: 'running',
    endTime: now + remainingMs,
    pausedAt: null,
    remainingMsOnPause: null,
  };
}

/**
 * Converts an active session into a finished record ready for storage in later steps.
 */
export function finishSession(
  session: ActiveSession,
  now: number,
  completedOverride?: boolean,
  earlyEndReason?: string,
): FinishedSession {
  const completed = completedOverride ?? isSessionExpired(session, now);
  const end = completed && session.endTime !== null ? Math.min(now, session.endTime) : now;
  const trimmedReason = !completed ? earlyEndReason?.trim() : undefined;

  return {
    id: session.id,
    ...(session.goalId ? { goalId: session.goalId } : {}),
    goal: session.goal,
    plannedMinutes: session.plannedMinutes,
    start: session.start,
    end: Math.max(session.start, end),
    completed,
    ...(trimmedReason ? { earlyEndReason: trimmedReason } : {}),
  };
}
