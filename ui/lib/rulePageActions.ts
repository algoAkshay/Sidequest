import { getRemainingAllowanceMs } from '@/core/leisure';
import type { ActiveSession } from '@/core/session';
import type { DistractionLimits } from '@/core/settingsRules';
import {
  clearTabDecision,
  clearTabReturnEntry,
  getActiveSession,
  getLeisureUsage,
  getSettings,
  getTabReturnEntry,
  setTabDecision,
} from '@/storage';
import { db } from '@/storage/db';
import { startDesignatedBreak } from '@/storage/sessionLifecycle';
import type { TabReturnEntry } from '@/storage/types';

export interface RulePageContext {
  tabId: number | null;
  entry: TabReturnEntry | null;
  session: ActiveSession | null;
  remainingAllowanceMs: number;
  personalMessage: string;
  distractionLimits: DistractionLimits;
}

export async function loadRulePageContext(): Promise<RulePageContext> {
  const params = new URLSearchParams(window.location.search);
  const rawTabId = params.get('tabId');
  let tabId: number | null = rawTabId ? Number(rawTabId) : null;

  if (tabId === null || !Number.isInteger(tabId)) {
    const currentTab = await chrome.tabs.getCurrent();
    tabId = currentTab?.id ?? null;
  }

  const now = Date.now();
  const [session, settings, usage, entry] = await Promise.all([
    getActiveSession(),
    getSettings(),
    getLeisureUsage(now),
    tabId !== null ? getTabReturnEntry(tabId) : Promise.resolve(null),
  ]);

  const remainingAllowanceMs = getRemainingAllowanceMs(settings.dailyAllowanceMinutes, usage, now);

  return {
    tabId,
    entry,
    session,
    remainingAllowanceMs,
    personalMessage: settings.personalMessage,
    distractionLimits: settings.distractionLimits,
  };
}

export async function navigateTab(tabId: number | null, url: string): Promise<void> {
  if (tabId !== null) {
    await chrome.tabs.update(tabId, { url });
  } else {
    window.location.replace(url);
  }
}

export async function takeUserBack(
  tabId: number | null,
  entry: TabReturnEntry | null,
): Promise<void> {
  if (tabId !== null) {
    await clearTabDecision(tabId);
    await clearTabReturnEntry(tabId);
  }
  await navigateTab(tabId, entry?.safeUrl ?? 'chrome://newtab');
}

export async function allowSiteWithDecision(
  tabId: number | null,
  entry: TabReturnEntry,
  decision: 'goal' | 'distraction',
  options?: { logOverrideEvent?: boolean },
): Promise<void> {
  if (tabId !== null) {
    await setTabDecision(tabId, {
      blockedDomain: entry.blockedDomain,
      decision,
      sessionId: entry.sessionId,
    });
    await clearTabReturnEntry(tabId);
  }

  if (options?.logOverrideEvent) {
    await db.events.put({
      id: crypto.randomUUID(),
      sessionId: entry.sessionId,
      type: 'override',
      time: Date.now(),
    });
  }

  await navigateTab(tabId, entry.returnUrl);
}

export async function startBreakAndReturn(
  tabId: number | null,
  entry: TabReturnEntry,
  requestedMinutes: number,
): Promise<boolean> {
  const started = await startDesignatedBreak(requestedMinutes);
  if (!started) {
    return false;
  }

  if (tabId !== null) {
    await clearTabDecision(tabId);
    await clearTabReturnEntry(tabId);
  }

  await navigateTab(tabId, entry.returnUrl);
  return true;
}
