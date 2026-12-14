import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveTabCategoryAndEnforce, syncDistractionClock } from '@/background/rulesEngine';
import { syncTracking } from '@/background/tracker';
import { formatBackButtonLabel } from '@/core/navigation';
import { getEffectiveDistractionScheduleMs } from '@/core/rules';
import { allowSiteWithDecision, loadRulePageContext, takeUserBack } from '@/ui/lib/rulePageActions';
import { db } from './db';
import {
  clearTabSafeTarget,
  getOpenSegment,
  getTabReturnEntry,
  saveSettings,
  setLastSafeTarget,
  setTabSafeTarget,
} from './index';
import { startNewSession } from './sessionLifecycle';
import { DEFAULT_SETTINGS } from './types';

function createNavigationChromeMock() {
  const localStore: Record<string, unknown> = {};
  const sessionStore: Record<string, unknown> = {};
  const alarms = new Map<string, chrome.alarms.Alarm>();
  const tabsById = new Map<number, chrome.tabs.Tab>();
  let activeWindow: chrome.windows.Window = {
    id: 1,
    focused: true,
    state: 'normal',
    incognito: false,
    alwaysOnTop: false,
    type: 'normal',
  };
  let activeTabId = 10;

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
      create: vi.fn(async (name: string, info: { when?: number }) => {
        alarms.set(name, { name, scheduledTime: info.when ?? Date.now() });
      }),
      get: vi.fn(async (name: string) => alarms.get(name)),
      clear: vi.fn(async (name: string) => alarms.delete(name)),
      clearAll: vi.fn(async () => {
        alarms.clear();
        return true;
      }),
    },
    windows: {
      getLastFocused: vi.fn(async () => activeWindow),
      update: vi.fn(async (windowId: number, updateInfo: { focused?: boolean }) => ({
        ...activeWindow,
        id: windowId,
        focused: updateInfo.focused ?? true,
      })),
    },
    tabs: {
      query: vi.fn(async () => {
        const tab = tabsById.get(activeTabId);
        return tab ? [tab] : [];
      }),
      get: vi.fn(async (tabId: number) => {
        const tab = tabsById.get(tabId);
        if (!tab) {
          throw new Error(`No tab with id ${tabId}`);
        }
        return tab;
      }),
      update: vi.fn(async (tabId: number, updateInfo: { url?: string; active?: boolean }) => {
        const existing = tabsById.get(tabId);
        const next: chrome.tabs.Tab = {
          id: tabId,
          index: existing?.index ?? 0,
          windowId: existing?.windowId ?? activeWindow.id ?? 1,
          highlighted: false,
          active: updateInfo.active ?? existing?.active ?? true,
          pinned: false,
          incognito: false,
          selected: false,
          discarded: false,
          autoDiscardable: true,
          groupId: -1,
          url: updateInfo.url ?? existing?.url,
        };
        tabsById.set(tabId, next);
        return next;
      }),
    },
    runtime: {
      getURL: vi.fn((path: string) => `chrome-extension://test-ext-id${path}`),
    },
    notifications: {
      create: vi.fn(),
      getPermissionLevel: vi.fn((cb: (level: string) => void) => cb('granted')),
    },
    action: {
      setBadgeText: vi.fn(async () => undefined),
      setBadgeBackgroundColor: vi.fn(async () => undefined),
      setTitle: vi.fn(async () => undefined),
    },
    idle: {
      queryState: vi.fn(async () => 'active' as chrome.idle.IdleState),
    },
  };

  const setActiveTab = (tab: Partial<chrome.tabs.Tab> & { id: number; url: string }) => {
    const windowId = tab.windowId ?? 1;
    activeWindow = { ...activeWindow, id: windowId };
    activeTabId = tab.id;
    tabsById.set(tab.id, {
      index: 0,
      highlighted: false,
      active: true,
      pinned: false,
      incognito: false,
      selected: false,
      discarded: false,
      autoDiscardable: true,
      groupId: -1,
      windowId,
      ...tab,
    });
  };

  return {
    chromeMock,
    localStore,
    sessionStore,
    alarms,
    tabsById,
    setActiveTab,
  };
}

describe('Return to my goal navigation flows', () => {
  let env: ReturnType<typeof createNavigationChromeMock>;

  beforeEach(async () => {
    env = createNavigationChromeMock();
    vi.stubGlobal('chrome', env.chromeMock);
    await db.segments.clear();
    await db.sessions.clear();
    await db.events.clear();
    await saveSettings({ ...DEFAULT_SETTINGS, blockedSites: ['youtube.com'] });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('navigates back to the previous safe URL when blocked site replaces the same tab', async () => {
    const t0 = new Date(2026, 11, 14, 10, 0, 0).getTime();
    await startNewSession('Solve algorithms', 25, t0);

    // 1. User visits safe URL on Tab 10
    const safeUrl = 'https://leetcode.com/problems/two-sum/?envType=daily';
    env.setActiveTab({ id: 10, windowId: 1, url: safeUrl });
    await resolveTabCategoryAndEnforce(t0 + 1000);

    // 2. Blocked site replaces Tab 10
    env.setActiveTab({ id: 10, windowId: 1, url: 'https://www.youtube.com/watch?v=abc' });
    const enforced = await resolveTabCategoryAndEnforce(t0 + 2000);
    expect(enforced.redirectedToRulePage).toBe(true);

    const entry = await getTabReturnEntry(10);
    expect(entry?.returnTarget).toEqual({
      kind: 'same_tab',
      tabId: 10,
      url: safeUrl,
      domain: 'leetcode.com',
      label: 'LeetCode',
    });
    expect(formatBackButtonLabel(entry?.returnTarget ?? null)).toBe('Back to LeetCode');

    // Privacy check: exact safe URL must never be written to local storage or Dexie
    expect(JSON.stringify(env.localStore)).not.toContain('envType=daily');
    expect(await db.segments.count()).toBe(0);

    // 3. Clicking Return navigates Tab 10 back to the previous safe URL
    env.chromeMock.tabs.update.mockClear();
    const res = await takeUserBack(10, entry);
    expect(res).toEqual({ returned: true });
    expect(env.chromeMock.tabs.update).toHaveBeenCalledWith(10, { url: safeUrl });
  });

  it('activates previous safe tab and focuses its window when blocked site opens in a new tab', async () => {
    const t0 = new Date(2026, 11, 14, 11, 0, 0).getTime();
    await startNewSession('Solve algorithms', 25, t0);

    // 1. User visits LeetCode in Tab 10 (Window 3)
    const safeUrl = 'https://leetcode.com/problems/three-sum/';
    env.setActiveTab({ id: 10, windowId: 3, url: safeUrl });
    await resolveTabCategoryAndEnforce(t0 + 1000);

    // 2. User opens YouTube in a brand-new Tab 11 (Window 4)
    env.setActiveTab({ id: 11, windowId: 4, url: 'https://www.youtube.com/' });
    const enforced = await resolveTabCategoryAndEnforce(t0 + 2000);
    expect(enforced.redirectedToRulePage).toBe(true);

    const entry = await getTabReturnEntry(11);
    expect(entry?.returnTarget).toEqual({
      kind: 'other_tab',
      tabId: 10,
      windowId: 3,
      url: safeUrl,
      domain: 'leetcode.com',
      label: 'LeetCode',
    });
    expect(formatBackButtonLabel(entry?.returnTarget ?? null)).toBe('Back to LeetCode');

    // 3. Clicking Return focuses Window 3 and activates Tab 10 (does not overwrite Tab 11 with an arbitrary URL)
    env.chromeMock.tabs.update.mockClear();
    env.chromeMock.windows.update.mockClear();
    const res = await takeUserBack(11, entry);
    expect(res).toEqual({ returned: true });
    expect(env.chromeMock.windows.update).toHaveBeenCalledWith(3, { focused: true });
    expect(env.chromeMock.tabs.update).toHaveBeenCalledWith(10, { active: true });
  });

  it('shows a friendly fallback and never redirects when no previous safe tab or URL exists', async () => {
    const t0 = new Date(2026, 11, 14, 12, 0, 0).getTime();
    await startNewSession('Study', 25, t0);

    // User opens YouTube directly with no prior safe tab or URL
    env.setActiveTab({ id: 15, windowId: 1, url: 'https://www.youtube.com/' });
    await resolveTabCategoryAndEnforce(t0 + 1000);

    const entry = await getTabReturnEntry(15);
    expect(entry?.returnTarget).toBeNull();

    env.chromeMock.tabs.update.mockClear();
    const res = await takeUserBack(15, entry);
    expect(res.returned).toBe(false);
    expect(res.fallbackMessage).toContain('switch back to your study tab manually');
    expect(env.chromeMock.tabs.update).not.toHaveBeenCalled();

    // Also handles the case where an other_tab target was closed before Return was clicked
    env.setActiveTab({ id: 10, windowId: 1, url: 'https://leetcode.com/' });
    await resolveTabCategoryAndEnforce(t0 + 2000);
    env.setActiveTab({ id: 16, windowId: 1, url: 'https://www.youtube.com/' });
    await resolveTabCategoryAndEnforce(t0 + 3000);
    const entryWithOther = await getTabReturnEntry(16);
    expect(entryWithOther?.returnTarget?.kind).toBe('other_tab');

    env.tabsById.delete(10); // Previous safe tab closed
    env.chromeMock.tabs.update.mockClear();
    const closedRes = await takeUserBack(16, entryWithOther);
    expect(closedRes.returned).toBe(false);
    expect(closedRes.fallbackMessage).toContain('switch back to your study tab manually');
    expect(env.chromeMock.tabs.update).not.toHaveBeenCalled();
  });

  it('survives service worker restarts by persisting navigation state in chrome.storage.session', async () => {
    const t0 = new Date(2026, 11, 14, 13, 0, 0).getTime();
    await startNewSession('Algorithms', 25, t0);

    const safeUrl = 'https://leetcode.com/explore/';
    env.setActiveTab({ id: 10, windowId: 2, url: safeUrl });
    await resolveTabCategoryAndEnforce(t0 + 1000);

    env.setActiveTab({ id: 12, windowId: 2, url: 'https://www.youtube.com/' });
    await resolveTabCategoryAndEnforce(t0 + 2000);

    // Simulate a service worker restart: re-import modules with empty module cache while keeping chrome.storage.session
    vi.resetModules();
    const freshStorage = await import('./index');
    const freshActions = await import('@/ui/lib/rulePageActions');

    const persistedEntry = await freshStorage.getTabReturnEntry(12);
    expect(persistedEntry?.returnTarget).toEqual({
      kind: 'other_tab',
      tabId: 10,
      windowId: 2,
      url: safeUrl,
      domain: 'leetcode.com',
      label: 'LeetCode',
    });

    env.chromeMock.tabs.update.mockClear();
    env.chromeMock.windows.update.mockClear();
    const res = await freshActions.takeUserBack(12, persistedEntry);
    expect(res).toEqual({ returned: true });
    expect(env.chromeMock.windows.update).toHaveBeenCalledWith(2, { focused: true });
    expect(env.chromeMock.tabs.update).toHaveBeenCalledWith(10, { active: true });
  });

  it('captures LeetCode before pending Reddit navigation, delivers 1m/2m warnings and 3m block, and returns to LeetCode in same tab', async () => {
    let currentNow = new Date(2026, 11, 14, 14, 0, 0).getTime();
    const t0 = currentNow;
    vi.spyOn(Date, 'now').mockImplementation(() => currentNow);

    await saveSettings({
      ...DEFAULT_SETTINGS,
      blockedSites: ['reddit.com'],
      personalMessage: 'stay focused',
      distractionLimits: { preset: 'custom', warningMinutes: [1, 2], blockMinutes: 3 },
    });
    await startNewSession('dsa', 25, t0);

    // Suppose session just started while Tab 10 was on LeetCode and user immediately starts
    // navigating to Reddit (pendingUrl = reddit.com while tab.url = leetcode.com)
    const leetcodeUrl = 'https://leetcode.com/problems/two-sum/';
    const redditUrl = 'https://www.reddit.com/';
    env.setActiveTab({
      id: 10,
      windowId: 1,
      url: leetcodeUrl,
      pendingUrl: redditUrl,
    });

    await syncTracking();
    // Prompt page must remember LeetCode — never reddit.com
    const promptEntry = await getTabReturnEntry(10);
    expect(promptEntry?.returnTarget).toEqual({
      kind: 'same_tab',
      tabId: 10,
      url: leetcodeUrl,
      domain: 'leetcode.com',
      label: 'LeetCode',
    });

    // User clicks "Not planned" -> navigates to Reddit and starts distraction clock at t0 + 1s
    currentNow = t0 + 1000;
    await allowSiteWithDecision(10, promptEntry!, 'distraction');
    env.setActiveTab({ id: 10, windowId: 1, url: redditUrl, pendingUrl: undefined });
    await syncTracking();

    // Threshold alarm scheduled accurately for +60s (1m warning)
    expect(env.alarms.get('dd_distraction_threshold')?.scheduledTime).toBe(t0 + 61_000);

    // At +45s (16s before 1m warning), browsing within Reddit fires tabs.onUpdated -> syncTracking()
    // Alarm must NOT be cleared & pushed forward by +30s
    currentNow = t0 + 45_000;
    env.setActiveTab({
      id: 10,
      windowId: 1,
      url: 'https://www.reddit.com/r/developersIndia/',
    });
    const clearCallsBefore = env.chromeMock.alarms.clear.mock.calls.filter(
      (c) => c[0] === 'dd_distraction_threshold',
    ).length;
    await syncTracking();
    const clearCallsAfter = env.chromeMock.alarms.clear.mock.calls.filter(
      (c) => c[0] === 'dd_distraction_threshold',
    ).length;
    expect(clearCallsAfter).toBe(clearCallsBefore);
    expect(env.alarms.get('dd_distraction_threshold')?.scheduledTime).toBe(t0 + 61_000);

    // At 1m (t0 + 61_000): First warning fires visibly (notification + badge + reminder event)
    currentNow = t0 + 61_000;
    await syncTracking();
    expect(env.chromeMock.notifications.create).toHaveBeenCalledTimes(1);
    expect(env.chromeMock.notifications.create).toHaveBeenLastCalledWith(
      expect.stringContaining('dd-reminder-1'),
      expect.objectContaining({
        title: '1 minute on distracting sites',
        priority: 2,
        requireInteraction: true,
      }),
    );
    expect(env.chromeMock.action.setBadgeText).toHaveBeenLastCalledWith({ text: '1m' });
    expect(await db.events.where('type').equals('reminder').count()).toBe(1);
    expect(env.alarms.get('dd_distraction_threshold')?.scheduledTime).toBe(t0 + 121_000);

    // Simulate service worker restart between 1m and 2m -> must not lose return target or duplicate 1m warning
    vi.resetModules();
    const freshTracker = await import('@/background/tracker');
    const freshStorage = await import('./index');
    const freshActions = await import('@/ui/lib/rulePageActions');

    currentNow = t0 + 75_000;
    await freshTracker.syncTracking();
    expect(env.chromeMock.notifications.create).toHaveBeenCalledTimes(1);

    // At 2m (t0 + 121_000): Second warning fires
    currentNow = t0 + 121_000;
    await freshTracker.syncTracking();
    expect(env.chromeMock.notifications.create).toHaveBeenCalledTimes(2);
    expect(env.chromeMock.notifications.create).toHaveBeenLastCalledWith(
      expect.stringContaining('dd-reminder-2'),
      expect.objectContaining({
        title: '2 minutes on distracting sites',
        priority: 2,
        requireInteraction: true,
      }),
    );
    expect(env.chromeMock.action.setBadgeText).toHaveBeenLastCalledWith({ text: '2m' });
    expect(await db.events.where('type').equals('reminder').count()).toBe(2);
    expect(env.alarms.get('dd_distraction_threshold')?.scheduledTime).toBe(t0 + 181_000);

    // At 3m (t0 + 181_000): Block triggers and redirects Tab 10 to block.html
    currentNow = t0 + 181_000;
    await freshTracker.syncTracking();
    expect(await db.events.where('type').equals('block').count()).toBe(1);

    const blockEntry = await freshStorage.getTabReturnEntry(10);
    expect(blockEntry?.domain).toBe('reddit.com');
    expect(blockEntry?.returnTarget).toEqual({
      kind: 'same_tab',
      tabId: 10,
      url: leetcodeUrl,
      domain: 'leetcode.com',
      label: 'LeetCode',
    });
    expect(formatBackButtonLabel(blockEntry?.returnTarget ?? null)).toBe('Back to LeetCode');

    // Clicking Back to LeetCode actually navigates Tab 10 back to the LeetCode URL
    env.chromeMock.tabs.update.mockClear();
    const backResult = await freshActions.takeUserBack(10, blockEntry);
    expect(backResult).toEqual({ returned: true });
    expect(env.chromeMock.tabs.update).toHaveBeenCalledWith(10, { url: leetcodeUrl });
  });

  it('delivers 1m/2m warnings and 3m block when Reddit opens in a new tab and returns to LeetCode tab', async () => {
    let currentNow = new Date(2026, 11, 14, 15, 0, 0).getTime();
    const t0 = currentNow;
    vi.spyOn(Date, 'now').mockImplementation(() => currentNow);

    await saveSettings({
      ...DEFAULT_SETTINGS,
      blockedSites: ['reddit.com'],
      distractionLimits: { preset: 'custom', warningMinutes: [1, 2], blockMinutes: 3 },
    });
    await startNewSession('dsa', 25, t0);

    const leetcodeUrl = 'https://leetcode.com/problems/valid-parentheses/';
    env.setActiveTab({ id: 10, windowId: 3, url: leetcodeUrl });
    await syncTracking();

    // User opens Reddit in a brand-new Tab 11 (Window 4) -> chooses "Not planned"
    currentNow = t0 + 1000;
    env.setActiveTab({ id: 11, windowId: 4, url: 'https://www.reddit.com/' });
    await syncTracking();

    const promptEntry = await getTabReturnEntry(11);
    expect(promptEntry?.returnTarget?.kind).toBe('other_tab');
    await allowSiteWithDecision(11, promptEntry!, 'distraction');
    env.setActiveTab({ id: 11, windowId: 4, url: 'https://www.reddit.com/' });
    await syncTracking();

    currentNow = t0 + 61_000;
    await syncTracking();
    currentNow = t0 + 121_000;
    await syncTracking();
    expect(env.chromeMock.notifications.create).toHaveBeenCalledTimes(2);

    currentNow = t0 + 181_000;
    await syncTracking();

    const blockEntry = await getTabReturnEntry(11);
    expect(blockEntry?.returnTarget).toEqual({
      kind: 'other_tab',
      tabId: 10,
      windowId: 3,
      url: leetcodeUrl,
      domain: 'leetcode.com',
      label: 'LeetCode',
    });
    expect(formatBackButtonLabel(blockEntry?.returnTarget ?? null)).toBe('Back to LeetCode');

    env.chromeMock.tabs.update.mockClear();
    env.chromeMock.windows.update.mockClear();
    const res = await takeUserBack(11, blockEntry);
    expect(res).toEqual({ returned: true });
    expect(env.chromeMock.windows.update).toHaveBeenCalledWith(3, { focused: true });
    expect(env.chromeMock.tabs.update).toHaveBeenCalledWith(10, { active: true });
  });

  it('never returns a polluted blocked URL as Return target and falls back safely', async () => {
    const t0 = new Date(2026, 11, 14, 16, 0, 0).getTime();
    await saveSettings({ ...DEFAULT_SETTINGS, blockedSites: ['reddit.com'] });
    await startNewSession('dsa', 25, t0);

    // Simulate stale polluted safe target in chrome.storage.session pointing to reddit.com
    const pollutedTarget = {
      tabId: 10,
      windowId: 1,
      url: 'https://www.reddit.com/r/all/',
      domain: 'reddit.com',
      updatedAt: t0 - 5000,
    };
    await setTabSafeTarget(pollutedTarget);
    await setLastSafeTarget(pollutedTarget);

    env.setActiveTab({ id: 10, windowId: 1, url: 'https://www.reddit.com/' });
    await resolveTabCategoryAndEnforce(t0 + 1000);

    const entry = await getTabReturnEntry(10);
    expect(entry?.returnTarget).toBeNull();
    expect(formatBackButtonLabel(entry?.returnTarget ?? null)).toBe('Return to my goal');

    // loadRulePageContext must also guard against stale blocked entry targets
    vi.stubGlobal('window', { location: { search: '?tabId=10' } });
    const ctx = await loadRulePageContext();
    expect(ctx.returnTarget).toBeNull();

    env.chromeMock.tabs.update.mockClear();
    const backRes = await takeUserBack(10, entry);
    expect(backRes.returned).toBe(false);
    expect(backRes.fallbackMessage).toContain('switch back to your study tab manually');
    expect(env.chromeMock.tabs.update).not.toHaveBeenCalled();

    // saveSettings scrubs newly blocked sites out of saved safe targets
    const safeBefore = {
      tabId: 10,
      windowId: 1,
      url: 'https://leetcode.com/problems/two-sum/',
      domain: 'leetcode.com',
      updatedAt: t0,
    };
    await setTabSafeTarget(safeBefore);
    await saveSettings({ ...DEFAULT_SETTINGS, blockedSites: ['reddit.com', 'leetcode.com'] });
    const checkOther = await getOpenSegment();
    expect(checkOther).toBeNull();
    await clearTabSafeTarget(10);
    const schedule = getEffectiveDistractionScheduleMs(
      { preset: 'custom', warningMinutes: [1, 2], blockMinutes: 3 },
      false,
    );
    expect(syncDistractionClock).toBeTypeOf('function');
    expect(schedule.blockMs).toBe(180_000);
  });
});
