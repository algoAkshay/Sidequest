import { describe, expect, it } from 'vitest';
import {
  applyXpDelta,
  calculateSessionXpDelta,
  calculateStreak,
  getEncouragementMessage,
  getLevelProgress,
} from './motivation';

describe('XP and level rules', () => {
  it('awards 1 XP per goal minute, +20 per completed session, -10 per block', () => {
    const delta = calculateSessionXpDelta({
      session: {
        id: 's1',
        goal: 'Study',
        plannedMinutes: 25,
        start: 0,
        end: 25 * 60_000,
        completed: true,
      },
      segments: [
        {
          id: 'seg-1',
          sessionId: 's1',
          domain: 'docs.rs',
          start: 0,
          end: 20 * 60_000,
          category: 'goal',
        },
        {
          id: 'seg-2',
          sessionId: 's1',
          domain: 'youtube.com',
          start: 20 * 60_000,
          end: 25 * 60_000,
          category: 'distraction',
        },
      ],
      events: [{ id: 'e1', sessionId: 's1', type: 'block', time: 24 * 60_000 }],
    });

    // 20 goal minutes + 20 completed - 10 block = 30 XP
    expect(delta).toBe(30);
    expect(applyXpDelta(480, delta)).toBe(510);
    expect(getLevelProgress(510)).toEqual({
      level: 2,
      xpIntoLevel: 10,
      xpPerLevel: 500,
    });
  });

  it('withholds +20 XP bonus and streak credit for completed sessions under 25 minutes', () => {
    const shortDelta = calculateSessionXpDelta({
      session: {
        id: 'short',
        goal: 'Quick review',
        plannedMinutes: 15,
        start: 0,
        end: 15 * 60_000,
        completed: true,
      },
      segments: [
        {
          id: 'seg-short',
          sessionId: 'short',
          domain: 'docs.rs',
          start: 0,
          end: 15 * 60_000,
          category: 'goal',
        },
      ],
      events: [],
    });

    // 15 goal minutes only, no +20 completion bonus
    expect(shortDelta).toBe(15);

    const dayEnd = (day: number) => new Date(2026, 11, day, 18, 0, 0, 0).getTime();
    expect(
      calculateStreak(
        [
          {
            id: 's1',
            goal: 'Short',
            plannedMinutes: 24,
            start: dayEnd(14) - 1000,
            end: dayEnd(14),
            completed: true,
          },
        ],
        '2026-12-14',
      ),
    ).toBe(0);
  });

  it('never drops XP below 0', () => {
    expect(applyXpDelta(5, -20)).toBe(0);
    expect(getLevelProgress(0)).toEqual({
      level: 1,
      xpIntoLevel: 0,
      xpPerLevel: 500,
    });
  });
});

describe('streak and encouragement', () => {
  it('counts consecutive days with at least one completed session', () => {
    const dayEnd = (day: number) => new Date(2026, 11, day, 18, 0, 0, 0).getTime();

    const sessions = [
      {
        id: '1',
        goal: 'A',
        plannedMinutes: 25,
        start: dayEnd(12) - 1000,
        end: dayEnd(12),
        completed: true,
      },
      {
        id: '2',
        goal: 'B',
        plannedMinutes: 25,
        start: dayEnd(13) - 1000,
        end: dayEnd(13),
        completed: true,
      },
      {
        id: '3',
        goal: 'C',
        plannedMinutes: 25,
        start: dayEnd(14) - 1000,
        end: dayEnd(14),
        completed: true,
      },
    ];

    expect(calculateStreak(sessions, '2026-12-14')).toBe(3);
    // Yesterday streak remains active until today finishes or misses
    expect(calculateStreak(sessions.slice(0, 2), '2026-12-14')).toBe(2);
    // Gap breaks streak
    expect(calculateStreak([sessions[0]!], '2026-12-14')).toBe(0);

    expect(
      getEncouragementMessage({ streak: 3, todayCompletedSessions: 1, todayBlocks: 0 }),
    ).toContain('3 days');
  });
});
