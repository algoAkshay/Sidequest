import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleBreakEndedOnActiveTab } from '@/background/rulesEngine';
import { db } from './db';
import {
  getActiveSession,
  getGoals,
  getLeisureUsage,
  getSettings,
  getStoredMotivation,
  getTabDecision,
  saveGoals,
  saveSettings,
  setTabDecision,
} from './index';
import {
  deleteAllData,
  endBreak,
  endSession,
  startDesignatedBreak,
  startNewSession,
} from './sessionLifecycle';

function createChromeMock() {
  const localStore: Record<string, unknown> = {};
  const sessionStore: Record<string, unknown> = {};
  const alarms = new Map<string, chrome.alarms.Alarm>();

  const makeArea = (store: Record<string, unknown>) => ({
    get: vi.fn(async (keys?: string | string[] | null) => {
      if (!keys) return { ...store };
      const list = Array.isArray(keys) ? keys : [keys];
      const out: Record<string, unknown> = {};
      for (const k of list) {
        if (k in store) out[k] = store[k];
      }
      return out;
    }),
    set: vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(store, items);
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) delete store[k];
    }),
    clear: vi.fn(async () => {
      for (const k of Object.keys(store)) delete store[k];
    }),
  });

  const chromeMock = {
    storage: {
      local: makeArea(localStore),
      session: makeArea(sessionStore),
      onChanged: {
        addListener: vi.fn(),
        removeListener: vi.fn(),
      },
    },
    alarms: {
      create: vi.fn(async (name: string, info: { when?: number; periodInMinutes?: number }) => {
        alarms.set(name, {
          name,
          scheduledTime: info.when ?? Date.now(),
          periodInMinutes: info.periodInMinutes,
        });
      }),
      get: vi.fn(async (name: string) => alarms.get(name)),
      clear: vi.fn(async (name: string) => alarms.delete(name)),
      clearAll: vi.fn(async () => {
        alarms.clear();
        return true;
      }),
    },
    windows: {
      getLastFocused: vi.fn(async () => ({
        id: 1,
        focused: true,
        state: 'normal',
        incognito: false,
      })),
    },
    tabs: {
      query: vi.fn(async () => [
        {
          id: 42,
          active: true,
          incognito: false,
          url: 'https://www.youtube.com/watch?v=1',
        },
      ]),
      update: vi.fn(async () => ({})),
    },
    runtime: {
      getURL: vi.fn((path: string) => `chrome-extension://test-ext-id${path}`),
    },
  };

  return { chromeMock, localStore, sessionStore, alarms };
}

describe('Section 10 storage and lifecycle integration', () => {
  let env: ReturnType<typeof createChromeMock>;

  beforeEach(async () => {
    env = createChromeMock();
    vi.stubGlobal('chrome', env.chromeMock);
    await db.segments.clear();
    await db.sessions.clear();
    await db.events.clear();
  });

  it('awards XP once per session and saves finished record', async () => {
    const t0 = new Date(2026, 11, 14, 10, 0, 0).getTime();
    const session = await startNewSession('Write integration tests', 25, t0);

    await db.segments.put({
      id: 'seg-1',
      sessionId: session.id,
      domain: 'github.com',
      start: t0,
      end: t0 + 25 * 60_000,
      category: 'goal',
    });

    const finished = await endSession({ completed: true, now: t0 + 25 * 60_000 });
    expect(finished?.completed).toBe(true);
    expect(await getActiveSession()).toBeNull();
    expect((await getStoredMotivation()).xp).toBe(45); // 25 goal min + 20 completion bonus

    // Calling endSession again does not award XP twice
    const secondCall = await endSession({ completed: true, now: t0 + 26 * 60_000 });
    expect(secondCall).toBeNull();
    expect((await getStoredMotivation()).xp).toBe(45);
  });

  it('asks again when break ends with allowance remaining, or starts distraction clock when empty', async () => {
    const t0 = new Date(2026, 11, 14, 14, 0, 0).getTime();
    await saveSettings({ blockedSites: ['youtube.com'], dailyAllowanceMinutes: 10 });
    const session = await startNewSession('Read docs', 60, t0);

    // Take 5m break out of 10m allowance, then end after 4m -> 6m allowance left -> asks again
    await startDesignatedBreak(5, t0);
    await setTabDecision(42, {
      blockedDomain: 'youtube.com',
      decision: 'goal',
      sessionId: session.id,
    });

    const firstBreakEnd = await endBreak({ now: t0 + 4 * 60_000 });
    expect(firstBreakEnd.allowanceExhausted).toBe(false);
    const postFirst = await handleBreakEndedOnActiveTab(t0 + 4 * 60_000);
    expect(postFirst).toEqual({ allowanceExhausted: false, startedDistractionClock: false });
    expect(await getTabDecision(42)).toBeNull(); // Cleared so prompt asks again

    // Take remaining 6m break and let it run out -> allowance exhausted -> distraction clock starts
    await startDesignatedBreak(10, t0 + 5 * 60_000);
    const secondBreakEnd = await endBreak({ now: t0 + 11 * 60_000 });
    expect(secondBreakEnd.allowanceExhausted).toBe(true);
    const postSecond = await handleBreakEndedOnActiveTab(t0 + 11 * 60_000);
    expect(postSecond).toEqual({ allowanceExhausted: true, startedDistractionClock: true });
    expect(await getTabDecision(42)).toEqual({
      blockedDomain: 'youtube.com',
      decision: 'distraction',
      sessionId: session.id,
    });
  });

  it('deletes all data from chrome.storage, Dexie, and alarms', async () => {
    const t0 = new Date(2026, 11, 14, 16, 0, 0).getTime();
    await saveSettings({ blockedSites: ['youtube.com'], dailyAllowanceMinutes: 45 });
    await saveGoals([{ id: 'g-reset', name: 'Deep focus', createdAt: t0 }]);
    const session = await startNewSession('Deep focus', 25, t0, 'g-reset');
    expect(session.goalId).toBe('g-reset');
    await db.segments.put({
      id: 'seg-reset',
      sessionId: session.id,
      domain: 'github.com',
      start: t0,
      end: t0 + 60_000,
      category: 'goal',
    });
    await db.events.put({
      id: 'evt-reset',
      sessionId: session.id,
      type: 'reminder',
      time: t0 + 60_000,
    });

    expect(env.alarms.size).toBeGreaterThan(0);

    await deleteAllData();

    expect(Object.keys(env.localStore)).toHaveLength(0);
    expect(Object.keys(env.sessionStore)).toHaveLength(0);
    expect(env.alarms.size).toBe(0);
    expect(await db.segments.count()).toBe(0);
    expect(await db.sessions.count()).toBe(0);
    expect(await db.events.count()).toBe(0);
    expect(await getGoals()).toEqual([]);
    expect(await getSettings()).toEqual({ blockedSites: [], dailyAllowanceMinutes: 30 });
    expect((await getLeisureUsage(t0)).usedMs).toBe(0);
  });
});
