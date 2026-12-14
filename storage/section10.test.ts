import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  handleBreakEndedOnActiveTab,
  resolveTabCategoryAndEnforce,
} from '@/background/rulesEngine';
import {
  checkAndRunDueSchedules,
  handleScheduleAlarm,
  syncScheduleAlarms,
} from '@/background/scheduler';
import { syncTracking } from '@/background/tracker';
import { db } from './db';
import {
  acceptConsent,
  getActiveSession,
  getGoals,
  getLeisureUsage,
  getOpenSegment,
  getSchedules,
  getSettings,
  getStoredMotivation,
  getTabDecision,
  saveGoals,
  saveOpenSegment,
  saveSchedules,
  saveSessionRuleState,
  saveSettings,
  setTabDecision,
} from './index';
import {
  deleteAllData,
  endBreak,
  endSession,
  pauseActiveSession,
  startDesignatedBreak,
  startNewSession,
} from './sessionLifecycle';
import { DEFAULT_SETTINGS } from './types';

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
      getAll: vi.fn(async () => Array.from(alarms.values())),
      clear: vi.fn(async (name: string) => alarms.delete(name)),
      clearAll: vi.fn(async () => {
        alarms.clear();
        return true;
      }),
    },
    notifications: {
      create: vi.fn(),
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
    await acceptConsent();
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
    await saveSettings({
      ...DEFAULT_SETTINGS,
      blockedSites: ['youtube.com'],
      dailyAllowanceMinutes: 10,
    });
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
    await saveSettings({
      ...DEFAULT_SETTINGS,
      blockedSites: ['youtube.com'],
      dailyAllowanceMinutes: 45,
    });
    await saveGoals([{ id: 'g-reset', name: 'Deep focus', createdAt: t0 }]);
    await saveSchedules([
      {
        id: 'sch-reset',
        days: [1],
        startMinutes: 9 * 60,
        lengthMinutes: 30,
        goalId: 'g-reset',
        goalName: 'Deep focus',
        enabled: true,
      },
    ]);
    await syncScheduleAlarms(t0);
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
    expect(await getSchedules()).toEqual([]);
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
    expect((await getLeisureUsage(t0)).usedMs).toBe(0);
  });

  it('runs schedule alarms, skips when a session is active/paused, and never repeats an occurrence', async () => {
    // 2026-12-14 is Monday (day 1)
    const beforeStart = new Date(2026, 11, 14, 8, 55, 0).getTime();
    const atStart = new Date(2026, 11, 14, 9, 0, 0).getTime();

    await saveSchedules([
      {
        id: 'sch-morning',
        days: [1],
        startMinutes: 9 * 60,
        lengthMinutes: 45,
        goalId: 'g-1',
        goalName: 'Morning Study',
        enabled: true,
      },
    ]);

    await syncScheduleAlarms(beforeStart);
    expect(env.alarms.get('dd_schedule_sch-morning')?.scheduledTime).toBe(atStart);

    // Alarm fires -> starts session + notifies
    await handleScheduleAlarm('dd_schedule_sch-morning', atStart);
    const active = await getActiveSession();
    expect(active?.goal).toBe('Morning Study');
    expect(active?.goalId).toBe('g-1');
    expect(active?.plannedMinutes).toBe(45);
    expect(env.chromeMock.notifications.create).toHaveBeenCalledTimes(1);

    // User ends scheduled session early at 09:05 -> re-checking at 09:10 must NOT start it again
    await endSession({ completed: false, now: atStart + 5 * 60_000 });
    await checkAndRunDueSchedules(atStart + 10 * 60_000);
    expect(await getActiveSession()).toBeNull();
  });

  it('skips and notifies when another session is paused, and handles cross-midnight late start', async () => {
    // Schedule: Mon (1) 23:00 for 120m -> ends Tue (2) 01:00
    await saveSchedules([
      {
        id: 'sch-night',
        days: [1],
        startMinutes: 23 * 60,
        lengthMinutes: 120,
        goalId: 'g-night',
        goalName: 'Late Reading',
        enabled: true,
      },
    ]);

    const tue0015 = new Date(2026, 11, 15, 0, 15, 0).getTime();
    // Paused manual session exists -> skip and notify, never replace
    await startNewSession('Manual Task', 25, tue0015 - 60_000);
    await pauseActiveSession(tue0015 - 10_000);

    await checkAndRunDueSchedules(tue0015);
    const stillManual = await getActiveSession();
    expect(stillManual?.goal).toBe('Manual Task');
    expect(stillManual?.status).toBe('paused');
    expect(env.chromeMock.notifications.create).toHaveBeenCalledTimes(1);

    // Clean slate at Tue 00:20 (40m remaining until 01:00) -> starts 40-minute session
    await endSession({ completed: false, now: tue0015 + 60_000 });
    env.localStore.dd_triggered_occurrences = [];
    const tue0020 = new Date(2026, 11, 15, 0, 20, 0).getTime();
    await checkAndRunDueSchedules(tue0020);
    const resumedNight = await getActiveSession();
    expect(resumedNight?.goal).toBe('Late Reading');
    expect(resumedNight?.plannedMinutes).toBe(40);
  });

  it('requires typed reason when ending early after a block and keeps prompts/distraction on pause & incognito', async () => {
    const t0 = new Date(2026, 11, 14, 15, 0, 0).getTime();
    await saveSettings({
      ...DEFAULT_SETTINGS,
      blockedSites: ['youtube.com'],
      dailyAllowanceMinutes: 30,
    });
    const session = await startNewSession('Focus task', 25, t0);

    // Distraction open segment remains open when paused (only goal/leisure close)
    await saveOpenSegment({
      id: 'seg-dist',
      sessionId: session.id,
      domain: 'youtube.com',
      start: t0,
      lastHeartbeat: t0,
      category: 'distraction',
    });
    await pauseActiveSession(t0 + 60_000);
    expect(await getOpenSegment()).not.toBeNull();

    // While paused and even in an incognito tab, prompt enforcement still runs
    env.chromeMock.windows.getLastFocused.mockResolvedValueOnce({
      id: 2,
      focused: true,
      state: 'normal',
      incognito: true,
    });
    env.chromeMock.tabs.query.mockResolvedValueOnce([
      {
        id: 77,
        active: true,
        incognito: true,
        url: 'https://www.youtube.com/watch?v=incog',
      },
    ]);
    const enforced = await resolveTabCategoryAndEnforce(t0 + 70_000);
    expect(enforced.redirectedToRulePage).toBe(true);
    expect(env.chromeMock.tabs.update).toHaveBeenCalledWith(77, {
      url: 'chrome-extension://test-ext-id/block.html?tabId=77',
    });

    // After a block, ending early without a reason throws; with reason succeeds and saves reason
    await saveSessionRuleState({
      sessionId: session.id,
      reminder1Sent: true,
      reminder2Sent: true,
      blocked: true,
    });

    await expect(endSession({ completed: false, now: t0 + 120_000 })).rejects.toThrow();

    const finished = await endSession({
      completed: false,
      now: t0 + 120_000,
      earlyEndReason: 'Urgent call',
    });
    expect(finished?.earlyEndReason).toBe('Urgent call');
    const saved = await db.sessions.get(session.id);
    expect(saved?.earlyEndReason).toBe('Urgent call');
  });

  it('keeps legacy settings working with default distraction limits, personal message, and idle timeout', async () => {
    env.localStore.dd_settings = {
      blockedSites: ['reddit.com'],
      dailyAllowanceMinutes: 45,
    };

    expect(await getSettings()).toEqual({
      blockedSites: ['reddit.com'],
      dailyAllowanceMinutes: 45,
      distractionLimits: {
        preset: 'normal',
        warningMinutes: [5, 10],
        blockMinutes: 15,
      },
      personalMessage: '',
      idleTimeoutMinutes: 1,
    });
  });

  it('blocks tracking, prompts, blocking, and schedules before first-run consent is accepted', async () => {
    delete env.localStore.dd_consent;
    const t0 = new Date(2026, 11, 14, 9, 0, 0).getTime();

    await saveSettings({ ...DEFAULT_SETTINGS, blockedSites: ['youtube.com'] });
    await saveSchedules([
      {
        id: 'sch-consent',
        days: [1],
        startMinutes: 9 * 60,
        lengthMinutes: 30,
        goalId: 'g-1',
        goalName: 'Morning Study',
        enabled: true,
      },
    ]);

    await syncScheduleAlarms(t0 - 60_000);
    expect(env.alarms.size).toBe(0);

    await checkAndRunDueSchedules(t0);
    expect(await getActiveSession()).toBeNull();

    // Even if an active session exists in storage, background tracking and rules do not run
    await startNewSession('Test', 25, t0);
    const enforced = await resolveTabCategoryAndEnforce(t0 + 1000);
    expect(enforced.redirectedToRulePage).toBe(false);
    expect(env.chromeMock.tabs.update).not.toHaveBeenCalled();

    await syncTracking();
    expect(await getOpenSegment()).toBeNull();
  });
});
