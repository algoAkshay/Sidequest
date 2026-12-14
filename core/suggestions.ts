import { formatLocalDate } from './leisure';
import type { FinishedSession } from './session';
import type { SegmentRecord } from './tracking';

export interface Suggestion {
  id: 'peak-time' | 'top-site' | 'shorter-sessions';
  title: string;
  message: string;
}

const MIN_DAYS_FOR_SUGGESTIONS = 3;

function formatHourWindow(bucketIndex: number): string {
  const startHour = bucketIndex * 2;
  const endHour = (startHour + 2) % 24;
  return `${String(startHour).padStart(2, '0')}:00–${String(endHour).padStart(2, '0')}:00`;
}

/**
 * Generates up to two actionable suggestions from history once at least 3 days of data exist.
 */
export function generateSuggestions(params: {
  segments: readonly SegmentRecord[];
  sessions: readonly FinishedSession[];
}): Suggestion[] {
  const distinctDates = new Set<string>();
  for (const seg of params.segments) {
    distinctDates.add(formatLocalDate(seg.start));
  }
  for (const sess of params.sessions) {
    distinctDates.add(formatLocalDate(sess.start));
  }

  if (distinctDates.size < MIN_DAYS_FOR_SUGGESTIONS) {
    return [];
  }

  const suggestions: Suggestion[] = [];

  const distractionSegments = params.segments.filter((seg) => seg.category === 'distraction');
  const totalDistractionMs = distractionSegments.reduce(
    (sum, seg) => sum + Math.max(0, seg.end - seg.start),
    0,
  );

  // Rule 1: One site is over half of distraction
  if (totalDistractionMs >= 60_000) {
    const bySite = new Map<string, number>();
    for (const seg of distractionSegments) {
      bySite.set(seg.domain, (bySite.get(seg.domain) ?? 0) + Math.max(0, seg.end - seg.start));
    }

    let topDomain = '';
    let topMs = 0;
    for (const [domain, ms] of bySite.entries()) {
      if (ms > topMs) {
        topDomain = domain;
        topMs = ms;
      }
    }

    if (topDomain && topMs / totalDistractionMs > 0.5) {
      suggestions.push({
        id: 'top-site',
        title: `Limit ${topDomain} upfront`,
        message: `${topDomain} accounts for over half of your distraction time. Consider keeping it out of your focus sessions from the start.`,
      });
    }
  }

  // Rule 2: Distraction bunches at one time of day
  if (totalDistractionMs >= 5 * 60_000) {
    const byBucket = new Map<number, number>();
    for (const seg of distractionSegments) {
      const hour = new Date(seg.start).getHours();
      const bucket = Math.floor(hour / 2);
      byBucket.set(bucket, (byBucket.get(bucket) ?? 0) + Math.max(0, seg.end - seg.start));
    }

    let peakBucket = -1;
    let peakMs = 0;
    for (const [bucket, ms] of byBucket.entries()) {
      if (ms > peakMs) {
        peakBucket = bucket;
        peakMs = ms;
      }
    }

    if (peakBucket >= 0 && peakMs / totalDistractionMs >= 0.4) {
      suggestions.push({
        id: 'peak-time',
        title: 'Plan a break around peak distraction',
        message: `Most of your distraction bunches around ${formatHourWindow(peakBucket)}. Plan a designated break then.`,
      });
    }
  }

  // Rule 3: Sessions are often abandoned
  if (params.sessions.length >= 3) {
    const abandoned = params.sessions.filter((session) => !session.completed).length;
    if (abandoned / params.sessions.length >= 0.4) {
      suggestions.push({
        id: 'shorter-sessions',
        title: 'Try a shorter session',
        message:
          'Many of your recent sessions ended early. Try a shorter session length to build momentum.',
      });
    }
  }

  return suggestions.slice(0, 2);
}

export function countRecordedDays(params: {
  segments: readonly SegmentRecord[];
  sessions: readonly FinishedSession[];
}): number {
  const distinctDates = new Set<string>();
  for (const seg of params.segments) {
    distinctDates.add(formatLocalDate(seg.start));
  }
  for (const sess of params.sessions) {
    distinctDates.add(formatLocalDate(sess.start));
  }
  return distinctDates.size;
}
