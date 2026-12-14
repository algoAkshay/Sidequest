import { describe, expect, it } from 'vitest';
import { generateSuggestions } from './suggestions';

function dayTime(day: number, hour: number, minute = 0): number {
  return new Date(2026, 11, day, hour, minute, 0, 0).getTime();
}

describe('generateSuggestions', () => {
  it('returns no suggestions with fewer than 3 days of data', () => {
    const suggestions = generateSuggestions({
      segments: [
        {
          id: '1',
          sessionId: 's1',
          domain: 'youtube.com',
          start: dayTime(12, 14, 0),
          end: dayTime(12, 14, 20),
          category: 'distraction',
        },
        {
          id: '2',
          sessionId: 's2',
          domain: 'youtube.com',
          start: dayTime(13, 14, 0),
          end: dayTime(13, 14, 20),
          category: 'distraction',
        },
      ],
      sessions: [
        {
          id: 's1',
          goal: 'A',
          plannedMinutes: 25,
          start: dayTime(12, 14),
          end: dayTime(12, 14, 10),
          completed: false,
        },
        {
          id: 's2',
          goal: 'B',
          plannedMinutes: 25,
          start: dayTime(13, 14),
          end: dayTime(13, 14, 10),
          completed: false,
        },
      ],
    });

    expect(suggestions).toEqual([]);
  });

  it('returns up to two matching suggestions after 3 days of data', () => {
    const suggestions = generateSuggestions({
      segments: [
        {
          id: '1',
          sessionId: 's1',
          domain: 'youtube.com',
          start: dayTime(12, 15, 0),
          end: dayTime(12, 15, 10),
          category: 'distraction',
        },
        {
          id: '2',
          sessionId: 's2',
          domain: 'youtube.com',
          start: dayTime(13, 15, 0),
          end: dayTime(13, 15, 10),
          category: 'distraction',
        },
        {
          id: '3',
          sessionId: 's3',
          domain: 'reddit.com',
          start: dayTime(14, 15, 0),
          end: dayTime(14, 15, 5),
          category: 'distraction',
        },
      ],
      sessions: [
        {
          id: 's1',
          goal: 'A',
          plannedMinutes: 60,
          start: dayTime(12, 15),
          end: dayTime(12, 15, 20),
          completed: false,
        },
        {
          id: 's2',
          goal: 'B',
          plannedMinutes: 60,
          start: dayTime(13, 15),
          end: dayTime(13, 15, 20),
          completed: false,
        },
        {
          id: 's3',
          goal: 'C',
          plannedMinutes: 60,
          start: dayTime(14, 15),
          end: dayTime(14, 16, 15),
          completed: true,
        },
      ],
    });

    expect(suggestions.length).toBe(2);
    expect(suggestions.map((s) => s.id)).toEqual(['top-site', 'peak-time']);
  });

  it('suggests shorter sessions when abandonment rate is high', () => {
    const suggestions = generateSuggestions({
      segments: [],
      sessions: [
        {
          id: 's1',
          goal: 'A',
          plannedMinutes: 60,
          start: dayTime(12, 9),
          end: dayTime(12, 9, 10),
          completed: false,
        },
        {
          id: 's2',
          goal: 'B',
          plannedMinutes: 60,
          start: dayTime(13, 9),
          end: dayTime(13, 9, 15),
          completed: false,
        },
        {
          id: 's3',
          goal: 'C',
          plannedMinutes: 60,
          start: dayTime(14, 9),
          end: dayTime(14, 10),
          completed: true,
        },
      ],
    });

    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]?.id).toBe('shorter-sessions');
  });
});
