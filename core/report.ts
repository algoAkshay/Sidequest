import { isDomainBlocked } from './domain';
import { formatLocalDate } from './leisure';
import type { FinishedSession } from './session';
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

export interface DailyReportSummary {
  date: string;
  goalMs: number;
  forMyGoalMs: number;
  leisureMs: number;
  distractionMs: number;
  topDistractingSites: SiteDistractionTotal[];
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
}): DailyReportSummary {
  let goalMs = 0;
  let forMyGoalMs = 0;
  let leisureMs = 0;
  let distractionMs = 0;

  const distractionBySite = new Map<string, number>();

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
    } else if (segment.category === 'leisure') {
      leisureMs += duration;
    } else if (segment.category === 'distraction') {
      distractionMs += duration;
      distractionBySite.set(
        segment.domain,
        (distractionBySite.get(segment.domain) ?? 0) + duration,
      );
    }
  }

  const topDistractingSites: SiteDistractionTotal[] = Array.from(distractionBySite.entries())
    .map(([domain, durationMs]) => ({ domain, durationMs }))
    .sort((a, b) => b.durationMs - a.durationMs || a.domain.localeCompare(b.domain));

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

  const daySessions = params.sessions.filter(
    (session) => formatLocalDate(session.start) === params.date,
  );
  const completedSessionsCount = daySessions.filter((session) => session.completed).length;
  const goalsWorkedOn = Array.from(new Set(daySessions.map((session) => session.goal)));

  return {
    date: params.date,
    goalMs,
    forMyGoalMs,
    leisureMs,
    distractionMs,
    topDistractingSites,
    remindersCount,
    blocksCount,
    breaksCount,
    overridesCount,
    completedSessionsCount,
    totalSessionsCount: daySessions.length,
    goalsWorkedOn,
  };
}
