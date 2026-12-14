import { formatLocalDate } from './leisure';
import type { ReportEvent } from './report';
import type { FinishedSession } from './session';
import type { SegmentRecord } from './tracking';

export const XP_PER_GOAL_MINUTE = 1;
export const XP_PER_COMPLETED_SESSION = 20;
export const MIN_BONUS_SESSION_MINUTES = 25;
export const XP_PENALTY_PER_BLOCK = 10;
export const XP_PER_LEVEL = 500;

/**
 * Returns true only when a session completed and was planned for at least 25 minutes.
 */
export function qualifiesForCompletionBonus(
  session: Pick<FinishedSession, 'completed' | 'plannedMinutes'>,
): boolean {
  return session.completed && session.plannedMinutes >= MIN_BONUS_SESSION_MINUTES;
}

/**
 * Computes net XP delta for a single finished session:
 * 1 XP per goal minute, +20 if completed (>= 25 min), -10 per block event.
 */
export function calculateSessionXpDelta(params: {
  session: FinishedSession;
  segments: readonly SegmentRecord[];
  events: readonly ReportEvent[];
}): number {
  const goalMs = params.segments
    .filter((seg) => seg.sessionId === params.session.id && seg.category === 'goal')
    .reduce((sum, seg) => sum + Math.max(0, seg.end - seg.start), 0);

  const goalMinutes = Math.floor(goalMs / 60_000);
  const completionBonus = qualifiesForCompletionBonus(params.session)
    ? XP_PER_COMPLETED_SESSION
    : 0;
  const blockCount = params.events.filter(
    (evt) => evt.sessionId === params.session.id && evt.type === 'block',
  ).length;

  return goalMinutes * XP_PER_GOAL_MINUTE + completionBonus - blockCount * XP_PENALTY_PER_BLOCK;
}

/**
 * Applies a session XP delta, ensuring total XP never drops below 0.
 */
export function applyXpDelta(currentXp: number, delta: number): number {
  return Math.max(0, currentXp + delta);
}

/**
 * Computes level (1-based, every 500 XP) and progress within the current level.
 */
export function getLevelProgress(xp: number): {
  level: number;
  xpIntoLevel: number;
  xpPerLevel: number;
} {
  const safeXp = Math.max(0, Math.floor(xp));
  return {
    level: Math.floor(safeXp / XP_PER_LEVEL) + 1,
    xpIntoLevel: safeXp % XP_PER_LEVEL,
    xpPerLevel: XP_PER_LEVEL,
  };
}

function shiftLocalDate(dateStr: string, deltaDays: number): string {
  const parts = dateStr.split('-').map(Number);
  const d = new Date(parts[0]!, (parts[1] ?? 1) - 1, (parts[2] ?? 1) + deltaDays, 12, 0, 0, 0);
  return formatLocalDate(d.getTime());
}

/**
 * Counts consecutive local days with at least one completed session,
 * ending today (or yesterday if today has no completed session yet).
 */
export function calculateStreak(sessions: readonly FinishedSession[], todayDate: string): number {
  const completedDates = new Set(
    sessions.filter((s) => qualifiesForCompletionBonus(s)).map((s) => formatLocalDate(s.end)),
  );

  let cursor = completedDates.has(todayDate) ? todayDate : shiftLocalDate(todayDate, -1);

  if (!completedDates.has(cursor)) {
    return 0;
  }

  let streak = 0;
  while (completedDates.has(cursor)) {
    streak += 1;
    cursor = shiftLocalDate(cursor, -1);
  }

  return streak;
}

/**
 * Returns a concise, supportive encouragement message based on progress.
 */
export function getEncouragementMessage(params: {
  streak: number;
  todayCompletedSessions: number;
  todayBlocks: number;
}): string {
  if (params.streak >= 7) {
    return `${params.streak}-day focus streak. Steady daily habits are paying off.`;
  }
  if (params.streak >= 3) {
    return `${params.streak} days in a row with a completed session. Keep the momentum going.`;
  }
  if (params.todayCompletedSessions > 0 && params.todayBlocks === 0) {
    return 'Clean focus today with zero blocks. Nice self-control.';
  }
  if (params.todayCompletedSessions > 0) {
    return 'Session finished. Every completed block of focus builds the habit.';
  }
  return 'Start with one short, clear goal today.';
}
