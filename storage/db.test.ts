import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';

describe('Dexie history storage', () => {
  beforeEach(async () => {
    await db.segments.clear();
    await db.sessions.clear();
    await db.events.clear();
  });

  it('stores and retrieves segments, sessions, and events', async () => {
    await db.sessions.put({
      id: 'sess-1',
      goal: 'Ship phase A',
      plannedMinutes: 25,
      start: 1000,
      end: 2000,
      completed: true,
    });

    await db.segments.bulkPut([
      {
        id: 'seg-1',
        sessionId: 'sess-1',
        domain: 'github.com',
        start: 1000,
        end: 1500,
        category: 'goal',
      },
      {
        id: 'seg-2',
        sessionId: 'sess-1',
        domain: 'youtube.com',
        start: 1500,
        end: 2000,
        category: 'distraction',
      },
    ]);

    await db.events.put({
      id: 'evt-1',
      sessionId: 'sess-1',
      type: 'reminder',
      time: 1800,
    });

    const sessions = await db.sessions.toArray();
    const segments = await db.segments.where('sessionId').equals('sess-1').toArray();
    const events = await db.events.where('sessionId').equals('sess-1').toArray();

    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.completed).toBe(true);
    expect(segments).toHaveLength(2);
    expect(events).toHaveLength(1);
  });
});
