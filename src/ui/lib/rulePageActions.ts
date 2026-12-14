import { findMatchingBlockedDomain } from '@/core/domain';
import { getRemainingAllowanceMs } from '@/core/leisure';
import {
  type ReturnTarget,
  formatWebsiteDisplayName,
  isValidSafeTarget,
  resolveReturnTarget,
} from '@/core/navigation';
import type { ActiveSession } from '@/core/session';
import type { DistractionLimits } from '@/core/settingsRules';
import { extractTrackedDomain } from '@/core/tracking';
import {
  clearLastSafeTargetIfTab,
  clearTabDecision,
  clearTabReturnEntry,
  getActiveSession,
  getLastSafeTarget,
  getLeisureUsage,
  getSettings,
  getTabReturnEntry,
  getTabSafeTarget,
  setTabDecision,
  setTabReturnEntry,
} from '@/storage';
import { db } from '@/storage/db';
import { hasHostPermissionForDomain } from '@/storage/permissions';
import { startDesignatedBreak } from '@/storage/sessionLifecycle';
import type { TabReturnEntry } from '@/storage/types';

export interface RulePageContext {
  tabId: number | null;
  entry: TabReturnEntry | null;
  returnTarget: ReturnTarget | null;
  session: ActiveSession | null;
  remainingAllowanceMs: number;
  personalMessage: string;
  distractionLimits: DistractionLimits;
  hasToastHostPermission: boolean;
}

export interface TakeUserBackResult {
  returned: boolean;
  fallbackMessage?: string;
}

async function resolveEffectiveReturnTarget(
  tabId: number | null,
  entry: TabReturnEntry | null,
  blockedSites: readonly string[],
): Promise<ReturnTarget | null> {
  let target: ReturnTarget | null = entry?.returnTarget ?? null;

  if (!target && entry?.safeUrl && tabId !== null) {
    const domain = extractTrackedDomain(entry.safeUrl);
    if (domain) {
      target = {
        kind: 'same_tab',
        tabId,
        url: entry.safeUrl,
        domain,
        label: formatWebsiteDisplayName(domain),
      };
    }
  }

  if (
    target &&
    !isValidSafeTarget(
      {
        tabId: target.tabId,
        url: target.url,
        domain: target.domain,
        updatedAt: 0,
      },
      blockedSites,
    )
  ) {
    target = null;
  }

  if (!target && chrome.storage?.session) {
    const [sameTabSafe, lastSafeTarget] = await Promise.all([
      tabId !== null ? getTabSafeTarget(tabId) : Promise.resolve(null),
      getLastSafeTarget(),
    ]);
    target = resolveReturnTarget({
      currentTabId: tabId ?? -1,
      sameTabSafe,
      lastSafeTarget,
      blockedSites,
    });
  }

  if (!target) {
    return null;
  }

  if (target.kind === 'other_tab' && chrome.tabs?.get) {
    try {
      const otherTab = await chrome.tabs.get(target.tabId);
      if (otherTab.url) {
        const promptPrefix = chrome.runtime.getURL('/prompt.html');
        const blockPrefix = chrome.runtime.getURL('/block.html');
        const otherDomain = extractTrackedDomain(otherTab.url);
        const isRulePage =
          otherTab.url.startsWith(promptPrefix) || otherTab.url.startsWith(blockPrefix);
        const isBlocked =
          otherDomain !== null && findMatchingBlockedDomain(otherDomain, blockedSites) !== null;
        if (isRulePage || isBlocked) {
          await clearLastSafeTargetIfTab(target.tabId);
          return null;
        }
      }
    } catch {
      await clearLastSafeTargetIfTab(target.tabId);
      return null;
    }
  }

  return target;
}

export async function loadRulePageContext(): Promise<RulePageContext> {
  const params = new URLSearchParams(window.location.search);
  const rawTabId = params.get('tabId');
  const parsedParamId = rawTabId ? Number(rawTabId) : null;
  const paramTabId =
    parsedParamId !== null && Number.isInteger(parsedParamId) ? parsedParamId : null;

  let currentTabId: number | null = null;
  if (chrome.tabs?.getCurrent) {
    try {
      const currentTab = await chrome.tabs.getCurrent();
      currentTabId = currentTab?.id ?? null;
    } catch {
      currentTabId = null;
    }
  }

  const tabId = currentTabId ?? paramTabId;

  const now = Date.now();
  const [session, settings, usage, directEntry] = await Promise.all([
    getActiveSession(),
    getSettings(),
    getLeisureUsage(now),
    tabId !== null ? getTabReturnEntry(tabId) : Promise.resolve(null),
  ]);

  let entry = directEntry;
  if (!entry && currentTabId !== null && paramTabId !== null && paramTabId !== currentTabId) {
    const fallbackEntry = await getTabReturnEntry(paramTabId);
    if (fallbackEntry) {
      const migratedTarget =
        fallbackEntry.returnTarget?.kind === 'same_tab'
          ? { ...fallbackEntry.returnTarget, tabId: currentTabId }
          : (fallbackEntry.returnTarget ?? null);
      entry = { ...fallbackEntry, returnTarget: migratedTarget };
      await setTabReturnEntry(currentTabId, entry);
    }
  }

  const returnTarget = await resolveEffectiveReturnTarget(tabId, entry, settings.blockedSites);
  const remainingAllowanceMs = getRemainingAllowanceMs(settings.dailyAllowanceMinutes, usage, now);
  const hasToastHostPermission = entry?.blockedDomain
    ? await hasHostPermissionForDomain(entry.blockedDomain)
    : false;

  return {
    tabId,
    entry,
    returnTarget,
    session,
    remainingAllowanceMs,
    personalMessage: settings.personalMessage,
    distractionLimits: settings.distractionLimits,
    hasToastHostPermission,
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
): Promise<TakeUserBackResult> {
  const settings = await getSettings();
  const target = await resolveEffectiveReturnTarget(tabId, entry, settings.blockedSites);

  if (tabId !== null) {
    await clearTabDecision(tabId);
    await clearTabReturnEntry(tabId);
  }

  if (!target) {
    return {
      returned: false,
      fallbackMessage:
        'No previous study tab or page was found. Please switch back to your study tab manually.',
    };
  }

  if (target.kind === 'same_tab') {
    await navigateTab(tabId, target.url);
    return { returned: true };
  }

  let safeTab: chrome.tabs.Tab;
  try {
    safeTab = await chrome.tabs.get(target.tabId);
  } catch {
    await clearLastSafeTargetIfTab(target.tabId);
    return {
      returned: false,
      fallbackMessage:
        'Your previous study tab was closed. Please switch back to your study tab manually.',
    };
  }

  const targetWindowId = safeTab.windowId ?? target.windowId;
  if (targetWindowId !== undefined && chrome.windows?.update) {
    await chrome.windows.update(targetWindowId, { focused: true });
  }

  await chrome.tabs.update(target.tabId, { active: true });
  return { returned: true };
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
