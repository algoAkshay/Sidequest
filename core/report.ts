import { isDomainBlocked } from './domain';
import { formatLocalDate } from './leisure';
import type { ActiveSession, FinishedSession } from './session';
import type { SegmentRecord } from './tracking';

export interface ReportEvent {
  id: string;
  sessionId: string;
  type: 'reminder' | 'block' | 'break' | 'override';
  time: number;
}

export interface SiteDistractionTotal {
  domain: string;
  durationMs: number;
}

export interface GoalBreakdownItem {
  key: string;
  goalId?: string;
  goal: string;
  goalMs: number;
  distractionMs: number;
  sessionsCount: number;
}

export interface DailyTrendPoint {
  date: string;
  goalMs: number;
  leisureMs: number;
  distractionMs: number;
}

export interface EarlyEndReasonItem {
  sessionId: string;
  goal: string;
  reason: string;
  endedAt: number;
}

export interface DailyReportSummary {
  date: string;
  goalMs: number;
  forMyGoalMs: number;
  leisureMs: number;
  distractionMs: number;
  topDistractingSites: SiteDistractionTotal[];
  goalBreakdown: GoalBreakdownItem[];
  earlyEndedReasons: EarlyEndReasonItem[];
  remindersCount: number;
  blocksCount: number;
  breaksCount: number;
  overridesCount: number;
  completedSessionsCount: number;
  totalSessionsCount: number;
  goalsWorkedOn: string[];
}

/**
 * Computes daily report totals strictly from stored segments, sessions, and events for a local date.
 */
export function buildDailyReport(params: {
  date: string;
  segments: readonly SegmentRecord[];
  sessions: readonly FinishedSession[];
  events: readonly ReportEvent[];
  blockedSites: readonly string[];
  activeSession?: ActiveSession | null;
}): DailyReportSummary {
  let goalMs = 0;
  let forMyGoalMs = 0;
  let leisureMs = 0;
  let distractionMs = 0;

  const distractionBySite = new Map<string, number>();

  const sessionMetaById = new Map<string, { goalId?: string; goal: string }>();
  for (const session of params.sessions) {
    sessionMetaById.set(session.id, { goalId: session.goalId, goal: session.goal });
  }
  if (params.activeSession) {
    sessionMetaById.set(params.activeSession.id, {
      goalId: params.activeSession.goalId,
      goal: params.activeSession.goal,
    });
  }

  const goalAgg = new Map<
    string,
    {
      goalId?: string;
      goal: string;
      goalMs: number;
      distractionMs: number;
      sessionIds: Set<string>;
    }
  >();

  const ensureGoalBucket = (sessionId: string) => {
    const meta = sessionMetaById.get(sessionId);
    const goal = meta?.goal ?? 'Unknown goal';
    const goalId = meta?.goalId;
    const key = `${goalId ?? 'legacy'}::${goal}`;

    let bucket = goalAgg.get(key);
    if (!bucket) {
      bucket = {
        ...(goalId ? { goalId } : {}),
        goal,
        goalMs: 0,
        distractionMs: 0,
        sessionIds: new Set<string>(),
      };
      goalAgg.set(key, bucket);
    }
    bucket.sessionIds.add(sessionId);
    return bucket;
  };

  const daySessions = params.sessions.filter(
    (session) => formatLocalDate(session.start) === params.date,
  );
  for (const session of daySessions) {
    ensureGoalBucket(session.id);
  }

  for (const segment of params.segments) {
    if (formatLocalDate(segment.start) !== params.date) {
      continue;
    }

    const duration = Math.max(0, segment.end - segment.start);
    if (duration === 0) {
      continue;
    }

    if (segment.category === 'goal') {
      goalMs += duration;
      if (isDomainBlocked(segment.domain, params.blockedSites)) {
        forMyGoalMs += duration;
      }
      ensureGoalBucket(segment.sessionId).goalMs += duration;
    } else if (segment.category === 'leisure') {
      leisureMs += duration;
    } else if (segment.category === 'distraction') {
      distractionMs += duration;
      distractionBySite.set(
        segment.domain,
        (distractionBySite.get(segment.domain) ?? 0) + duration,
      );
      ensureGoalBucket(segment.sessionId).distractionMs += duration;
    }
  }

  const topDistractingSites: SiteDistractionTotal[] = Array.from(distractionBySite.entries())
    .map(([domain, durationMs]) => ({ domain, durationMs }))
    .sort((a, b) => b.durationMs - a.durationMs || a.domain.localeCompare(b.domain));

  const goalBreakdown: GoalBreakdownItem[] = Array.from(goalAgg.entries())
    .map(([key, bucket]) => ({
      key,
      ...(bucket.goalId ? { goalId: bucket.goalId } : {}),
      goal: bucket.goal,
      goalMs: bucket.goalMs,
      distractionMs: bucket.distractionMs,
      sessionsCount: bucket.sessionIds.size,
    }))
    .sort(
      (a, b) =>
        b.goalMs - a.goalMs || b.distractionMs - a.distractionMs || a.goal.localeCompare(b.goal),
    );

  let remindersCount = 0;
  let blocksCount = 0;
  let breaksCount = 0;
  let overridesCount = 0;

  for (const event of params.events) {
    if (formatLocalDate(event.time) !== params.date) {
      continue;
    }

    if (event.type === 'reminder') remindersCount += 1;
    else if (event.type === 'block') blocksCount += 1;
    else if (event.type === 'break') breaksCount += 1;
    else if (event.type === 'override') overridesCount += 1;
  }

  const completedSessionsCount = daySessions.filter((session) => session.completed).length;
  const goalsWorkedOn = Array.from(new Set(daySessions.map((session) => session.goal)));
  const earlyEndedReasons: EarlyEndReasonItem[] = daySessions
    .filter((session) => !session.completed && Boolean(session.earlyEndReason?.trim()))
    .map((session) => ({
      sessionId: session.id,
      goal: session.goal,
      reason: session.earlyEndReason!.trim(),
      endedAt: session.end,
    }));

  return {
    date: params.date,
    goalMs,
    forMyGoalMs,
    leisureMs,
    distractionMs,
    topDistractingSites,
    goalBreakdown,
    earlyEndedReasons,
    remindersCount,
    blocksCount,
    breaksCount,
    overridesCount,
    completedSessionsCount,
    totalSessionsCount: daySessions.length,
    goalsWorkedOn,
  };
}

function shiftLocalDate(dateStr: string, deltaDays: number): string {
  const parts = dateStr.split('-').map(Number);
  const d = new Date(parts[0]!, (parts[1] ?? 1) - 1, (parts[2] ?? 1) + deltaDays, 12, 0, 0, 0);
  return formatLocalDate(d.getTime());
}

/**
 * Aggregates goal, leisure, and distraction browser time for the last N local days (default 7),
 * filling days without data as zero.
 */
export function buildWeeklyTrends(params: {
  endDate: string;
  segments: readonly SegmentRecord[];
  days?: number;
}): DailyTrendPoint[] {
  const count = Math.max(1, params.days ?? 7);
  const points: DailyTrendPoint[] = [];
  const byDate = new Map<string, DailyTrendPoint>();

  for (let offset = -(count - 1); offset <= 0; offset += 1) {
    const date = shiftLocalDate(params.endDate, offset);
    const point: DailyTrendPoint = {
      date,
      goalMs: 0,
      leisureMs: 0,
      distractionMs: 0,
    };
    points.push(point);
    byDate.set(date, point);
  }

  for (const segment of params.segments) {
    const date = formatLocalDate(segment.start);
    const target = byDate.get(date);
    if (!target) {
      continue;
    }

    const duration = Math.max(0, segment.end - segment.start);
    if (duration === 0) {
      continue;
    }

    if (segment.category === 'goal') {
      target.goalMs += duration;
    } else if (segment.category === 'leisure') {
      target.leisureMs += duration;
    } else if (segment.category === 'distraction') {
      target.distractionMs += duration;
    }
  }

  return points;
}
