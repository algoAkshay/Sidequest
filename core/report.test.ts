import { describe, expect, it } from 'vitest';
import { buildDailyReport } from './report';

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
  });
});
