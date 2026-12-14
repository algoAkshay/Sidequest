import { describe, expect, it } from 'vitest';
import { buildDailyReport, buildWeeklyTrends } from './report';

function localTime(hour: number, minute = 0): number {
  return new Date(2026, 11, 14, hour, minute, 0, 0).getTime();
}

describe('buildDailyReport', () => {
  it('sums goal, for-my-goal, leisure, distraction, top sites, and event counts from stored data', () => {
    const report = buildDailyReport({
      date: '2026-12-14',
      blockedSites: ['youtube.com', 'reddit.com'],
      segments: [
        {
          id: 's1',
          sessionId: 'sess-1',
          domain: 'github.com',
          start: localTime(9, 0),
          end: localTime(9, 20),
          category: 'goal',
        },
        {
          id: 's2',
          sessionId: 'sess-1',
          domain: 'm.youtube.com',
          start: localTime(9, 20),
          end: localTime(9, 25),
          category: 'goal',
        },
        {
          id: 's3',
          sessionId: 'sess-1',
          domain: 'youtube.com',
          start: localTime(9, 25),
          end: localTime(9, 35),
          category: 'leisure',
        },
        {
          id: 's4',
          sessionId: 'sess-1',
          domain: 'reddit.com',
          start: localTime(9, 35),
          end: localTime(9, 45),
          category: 'distraction',
        },
        {
          id: 's5',
          sessionId: 'sess-1',
          domain: 'youtube.com',
          start: localTime(9, 45),
          end: localTime(9, 50),
          category: 'distraction',
        },
        // Previous day segment should be excluded
        {
          id: 's-old',
          sessionId: 'sess-old',
          domain: 'reddit.com',
          start: new Date(2026, 11, 13, 15, 0, 0, 0).getTime(),
          end: new Date(2026, 11, 13, 15, 30, 0, 0).getTime(),
          category: 'distraction',
        },
      ],
      sessions: [
        {
          id: 'sess-1',
          goal: 'Finish report logic',
          plannedMinutes: 50,
          start: localTime(9, 0),
          end: localTime(9, 50),
          completed: true,
        },
      ],
      events: [
        { id: 'e1', sessionId: 'sess-1', type: 'break', time: localTime(9, 25) },
        { id: 'e2', sessionId: 'sess-1', type: 'reminder', time: localTime(9, 40) },
        { id: 'e3', sessionId: 'sess-1', type: 'reminder', time: localTime(9, 45) },
        { id: 'e4', sessionId: 'sess-1', type: 'block', time: localTime(9, 50) },
      ],
    });

    expect(report.goalMs).toBe(25 * 60_000);
    expect(report.forMyGoalMs).toBe(5 * 60_000);
    expect(report.leisureMs).toBe(10 * 60_000);
    expect(report.distractionMs).toBe(15 * 60_000);
    expect(report.topDistractingSites).toEqual([
      { domain: 'reddit.com', durationMs: 10 * 60_000 },
      { domain: 'youtube.com', durationMs: 5 * 60_000 },
    ]);
    expect(report.breaksCount).toBe(1);
    expect(report.remindersCount).toBe(2);
    expect(report.blocksCount).toBe(1);
    expect(report.completedSessionsCount).toBe(1);
    expect(report.goalsWorkedOn).toEqual(['Finish report logic']);
    expect(report.earlyEndedReasons).toEqual([]);
    expect(report.goalBreakdown).toEqual([
      {
        key: 'legacy::Finish report logic',
        goal: 'Finish report logic',
        goalMs: 25 * 60_000,
        distractionMs: 15 * 60_000,
        sessionsCount: 1,
      },
    ]);
  });

  it('tracks goal and distraction time per goal and preserves historical goal names', () => {
    const report = buildDailyReport({
      date: '2026-12-14',
      blockedSites: ['youtube.com'],
      sessions: [
        {
          id: 'sess-a',
          goalId: 'g-1',
          goal: 'Math (old name)',
          plannedMinutes: 25,
          start: localTime(10, 0),
          end: localTime(10, 25),
          completed: true,
        },
        {
          id: 'sess-b',
          goalId: 'g-1',
          goal: 'Calculus (renamed)',
          plannedMinutes: 25,
          start: localTime(11, 0),
          end: localTime(11, 25),
          completed: false,
          earlyEndReason: 'Had to attend meeting',
        },
      ],
      segments: [
        {
          id: 'seg-a1',
          sessionId: 'sess-a',
          domain: 'khanacademy.org',
          start: localTime(10, 0),
          end: localTime(10, 20),
          category: 'goal',
        },
        {
          id: 'seg-a2',
          sessionId: 'sess-a',
          domain: 'youtube.com',
          start: localTime(10, 20),
          end: localTime(10, 25),
          category: 'distraction',
        },
        {
          id: 'seg-b1',
          sessionId: 'sess-b',
          domain: 'mit.edu',
          start: localTime(11, 0),
          end: localTime(11, 25),
          category: 'goal',
        },
      ],
      events: [],
    });

    expect(report.goalBreakdown).toEqual([
      {
        key: 'g-1::Calculus (renamed)',
        goalId: 'g-1',
        goal: 'Calculus (renamed)',
        goalMs: 25 * 60_000,
        distractionMs: 0,
        sessionsCount: 1,
      },
      {
        key: 'g-1::Math (old name)',
        goalId: 'g-1',
        goal: 'Math (old name)',
        goalMs: 20 * 60_000,
        distractionMs: 5 * 60_000,
        sessionsCount: 1,
      },
    ]);
    expect(report.earlyEndedReasons).toEqual([
      {
        sessionId: 'sess-b',
        goal: 'Calculus (renamed)',
        reason: 'Had to attend meeting',
        endedAt: localTime(11, 25),
      },
    ]);
  });
});

describe('buildWeeklyTrends', () => {
  it('returns the last 7 local days with zeroes for days without data', () => {
    const day = (d: number, hour: number, min = 0) =>
      new Date(2026, 11, d, hour, min, 0, 0).getTime();

    const trends = buildWeeklyTrends({
      endDate: '2026-12-14',
      segments: [
        // Outside 7-day window (2026-12-07) -> ignored
        {
          id: 'old',
          sessionId: 's0',
          domain: 'github.com',
          start: day(7, 10, 0),
          end: day(7, 10, 30),
          category: 'goal',
        },
        // 2026-12-08 (first day in window)
        {
          id: 'd8',
          sessionId: 's1',
          domain: 'github.com',
          start: day(8, 10, 0),
          end: day(8, 10, 20),
          category: 'goal',
        },
        // 2026-12-12
        {
          id: 'd12-l',
          sessionId: 's2',
          domain: 'youtube.com',
          start: day(12, 15, 0),
          end: day(12, 15, 10),
          category: 'leisure',
        },
        // 2026-12-14
        {
          id: 'd14-g',
          sessionId: 's3',
          domain: 'docs.rs',
          start: day(14, 9, 0),
          end: day(14, 9, 25),
          category: 'goal',
        },
        {
          id: 'd14-d',
          sessionId: 's3',
          domain: 'reddit.com',
          start: day(14, 9, 25),
          end: day(14, 9, 30),
          category: 'distraction',
        },
      ],
    });

    expect(trends).toEqual([
      { date: '2026-12-08', goalMs: 20 * 60_000, leisureMs: 0, distractionMs: 0 },
      { date: '2026-12-09', goalMs: 0, leisureMs: 0, distractionMs: 0 },
      { date: '2026-12-10', goalMs: 0, leisureMs: 0, distractionMs: 0 },
      { date: '2026-12-11', goalMs: 0, leisureMs: 0, distractionMs: 0 },
      { date: '2026-12-12', goalMs: 0, leisureMs: 10 * 60_000, distractionMs: 0 },
      { date: '2026-12-13', goalMs: 0, leisureMs: 0, distractionMs: 0 },
      { date: '2026-12-14', goalMs: 25 * 60_000, leisureMs: 0, distractionMs: 5 * 60_000 },
    ]);
  });
});
