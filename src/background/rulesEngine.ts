import { findMatchingBlockedDomain } from '@/core/domain';
import { getRemainingAllowanceMs } from '@/core/leisure';
import {
  type ReturnTarget,
  type SafeTarget,
  extractSafeNavigationUrl,
  isValidSafeTarget,
  resolveReturnTarget,
} from '@/core/navigation';
import {
  DEFAULT_DISTRACTION_THRESHOLDS_MS,
  type DistractionScheduleMs,
  type DistractionThresholdsMs,
  createInitialRuleState,
  evaluateDistractionThresholds,
  isBreakExpired,
} from '@/core/rules';
import { type OpenSegment, type SegmentCategory, extractTrackedDomain } from '@/core/tracking';
import {
  clearActiveWarningNotice,
  clearLastSafeTarget,
  clearTabDecision,
  clearTabReturnEntry,
  clearTabSafeTarget,
  getActiveBreak,
  getActiveSession,
  getLastSafeTarget,
  getLeisureUsage,
  getSessionRuleState,
  getSettings,
  getTabDecision,
  getTabSafeTarget,
  hasAcceptedConsent,
  saveSessionRuleState,
  setActiveWarningNotice,
  setLastSafeTarget,
  setTabDecision,
  setTabReturnEntry,
  setTabSafeTarget,
} from '@/storage';
import { db } from '@/storage/db';
import { endBreak } from '@/storage/sessionLifecycle';
import { DISTRACTION_THRESHOLD_ALARM } from '@/storage/types';
import {
  type ActiveDistractingTabTarget,
  buildDistractionWarningToastCopy,
  injectWarningToastInTab,
} from './toastInjector';

async function getNotificationPermissionLevel(): Promise<'granted' | 'denied' | 'unknown'> {
  if (!chrome.notifications?.getPermissionLevel) {
    return 'unknown';
  }
  return new Promise((resolve) => {
    try {
      chrome.notifications.getPermissionLevel((level) => {
        resolve(level === 'denied' ? 'denied' : 'granted');
      });
    } catch {
      resolve('unknown');
    }
  });
}

type NotificationCreateOpts = chrome.notifications.NotificationOptions<true>;

async function notifyUser(
  idPrefix: string,
  title: string,
  message: string,
  options?: { requireInteraction?: boolean },
): Promise<boolean> {
  if (!chrome.notifications?.create) {
    return false;
  }

  const permission = await getNotificationPermissionLevel();
  const baseOptions: NotificationCreateOpts = {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('/icon/128.png'),
    title,
    message,
    priority: 2,
    silent: false,
  };

  const fullOptions: NotificationCreateOpts = options?.requireInteraction
    ? { ...baseOptions, requireInteraction: true }
    : baseOptions;

  const tryCreate = async (opts: NotificationCreateOpts) => {
    const maybePromise = chrome.notifications.create(`${idPrefix}-${Date.now()}`, opts) as unknown;
    if (maybePromise && typeof (maybePromise as Promise<unknown>).then === 'function') {
      await maybePromise;
    }
    if (chrome.runtime?.lastError) {
      throw new Error(chrome.runtime.lastError.message ?? 'Notification creation failed.');
    }
  };

  try {
    await tryCreate(fullOptions);
    return permission !== 'denied';
  } catch {
    if (options?.requireInteraction) {
      try {
        await tryCreate(baseOptions);
        return permission !== 'denied';
      } catch {
        return false;
      }
    }
    return false;
  }
}

export async function setWarningBadge(warnMins: number, blockMins: number): Promise<void> {
  try {
    if (chrome.action?.setBadgeBackgroundColor) {
      await chrome.action.setBadgeBackgroundColor({ color: '#D97706' });
    }
    if (chrome.action?.setBadgeText) {
      await chrome.action.setBadgeText({ text: `${warnMins}m` });
    }
    if (chrome.action?.setTitle) {
      await chrome.action.setTitle({
        title: `Sidequest warning: ${warnMins} min on distracting sites (block at ${blockMins} min)`,
      });
    }
  } catch {
    // Ignore badge update failures in minimal environments
  }
}

export async function clearWarningBadge(): Promise<void> {
  try {
    if (chrome.action?.setBadgeText) {
      await chrome.action.setBadgeText({ text: '' });
    }
    if (chrome.action?.setTitle) {
      await chrome.action.setTitle({ title: 'Sidequest: stay on your main quest' });
    }
  } catch {
    // Ignore badge cleanup failures in minimal environments
  }
}

async function getOrInitRuleState(sessionId: string) {
  const existing = await getSessionRuleState();
  if (existing && existing.sessionId === sessionId) {
    return existing;
  }
  const initial = createInitialRuleState(sessionId);
  await saveSessionRuleState(initial);
  return initial;
}

async function buildVerifiedReturnTarget(
  tabId: number,
  blockedSites: readonly string[],
): Promise<ReturnTarget | null> {
  const [storedSameTabSafe, storedLastSafe] = await Promise.all([
    getTabSafeTarget(tabId),
    getLastSafeTarget(),
  ]);

  let sameTabSafe = storedSameTabSafe;
  if (sameTabSafe && !isValidSafeTarget(sameTabSafe, blockedSites)) {
    await clearTabSafeTarget(tabId);
    sameTabSafe = null;
  }

  let validLastSafe = storedLastSafe;
  if (validLastSafe && !isValidSafeTarget(validLastSafe, blockedSites)) {
    await clearLastSafeTarget();
    validLastSafe = null;
  }

  if (validLastSafe && validLastSafe.tabId !== tabId && chrome.tabs?.get) {
    try {
      const otherTab = await chrome.tabs.get(validLastSafe.tabId);
      if (otherTab.url) {
        const promptPrefix = chrome.runtime.getURL('/prompt.html');
        const blockPrefix = chrome.runtime.getURL('/block.html');
        const isRulePage =
          otherTab.url.startsWith(promptPrefix) || otherTab.url.startsWith(blockPrefix);
        const otherDomain = extractTrackedDomain(otherTab.url);
        const otherIsBlocked =
          otherDomain !== null && findMatchingBlockedDomain(otherDomain, blockedSites) !== null;
        if (isRulePage || otherIsBlocked) {
          await clearLastSafeTarget();
          validLastSafe = null;
        }
      }
    } catch {
      await clearLastSafeTarget();
      validLastSafe = null;
    }
  }

  return resolveReturnTarget({
    currentTabId: tabId,
    sameTabSafe,
    lastSafeTarget: validLastSafe,
    blockedSites,
  });
}

async function redirectTabToRulePage(params: {
  tabId: number;
  rawUrl: string;
  domain: string;
  blockedDomain: string;
  blockedSites: readonly string[];
  sessionId: string;
  targetPrefix: string;
}): Promise<void> {
  const returnTarget = await buildVerifiedReturnTarget(params.tabId, params.blockedSites);
  await setTabReturnEntry(params.tabId, {
    returnUrl: params.rawUrl,
    domain: params.domain,
    blockedDomain: params.blockedDomain,
    safeUrl: returnTarget?.url ?? null,
    returnTarget,
    sessionId: params.sessionId,
  });
  await clearTabDecision(params.tabId);
  await chrome.tabs.update(params.tabId, {
    url: `${params.targetPrefix}?tabId=${params.tabId}`,
  });
}

/**
 * Checks whether the current active tab in the focused window should be prompted or blocked,
 * and returns the segment category ('goal' | 'leisure' | 'distraction') for tracking.
 */
export async function resolveTabCategoryAndEnforce(now = Date.now()): Promise<{
  category: SegmentCategory;
  redirectedToRulePage: boolean;
  activeDistractingTab: ActiveDistractingTabTarget | null;
}> {
  if (!(await hasAcceptedConsent())) {
    await chrome.alarms.clear(DISTRACTION_THRESHOLD_ALARM);
    return { category: 'goal', redirectedToRulePage: false, activeDistractingTab: null };
  }

  const activeSession = await getActiveSession();
  if (!activeSession) {
    await chrome.alarms.clear(DISTRACTION_THRESHOLD_ALARM);
    await clearActiveWarningNotice();
    await clearWarningBadge();
    return { category: 'goal', redirectedToRulePage: false, activeDistractingTab: null };
  }

  let activeBreak = await getActiveBreak();
  if (activeBreak && isBreakExpired(activeBreak, now)) {
    await endBreak({ now });
    const breakResult = await handleBreakEndedOnActiveTab(now);
    activeBreak = null;
    if (breakResult.allowanceExhausted && breakResult.startedDistractionClock) {
      await notifyUser(
        'dd-allowance-out',
        'Daily break allowance used up',
        'Your break ended and today’s leisure allowance is empty. Distraction clock started.',
      );
    }
  }

  let focusedWindow: chrome.windows.Window | null = null;
  try {
    focusedWindow = await chrome.windows.getLastFocused({ populate: false });
  } catch {
    focusedWindow = null;
  }

  if (
    !focusedWindow ||
    !focusedWindow.focused ||
    focusedWindow.state === 'minimized' ||
    focusedWindow.id === undefined
  ) {
    return { category: 'goal', redirectedToRulePage: false, activeDistractingTab: null };
  }

  const [tab] = await chrome.tabs.query({ active: true, windowId: focusedWindow.id });
  if (!tab || tab.id === undefined) {
    return { category: 'goal', redirectedToRulePage: false, activeDistractingTab: null };
  }

  const rawUrl = tab.pendingUrl || tab.url;
  if (!rawUrl) {
    return { category: 'goal', redirectedToRulePage: false, activeDistractingTab: null };
  }

  const promptPrefix = chrome.runtime.getURL('/prompt.html');
  const blockPrefix = chrome.runtime.getURL('/block.html');
  if (rawUrl.startsWith(promptPrefix) || rawUrl.startsWith(blockPrefix)) {
    return { category: 'goal', redirectedToRulePage: false, activeDistractingTab: null };
  }

  const domain = extractTrackedDomain(rawUrl);
  if (!domain) {
    return { category: 'goal', redirectedToRulePage: false, activeDistractingTab: null };
  }

  const settings = await getSettings();
  const blockedDomain = findMatchingBlockedDomain(domain, settings.blockedSites);

  if (!blockedDomain) {
    const safeTarget: SafeTarget = {
      tabId: tab.id,
      ...(focusedWindow.id !== undefined ? { windowId: focusedWindow.id } : {}),
      url: rawUrl,
      domain,
      updatedAt: now,
    };
    await setTabSafeTarget(safeTarget);
    if (!tab.incognito && !focusedWindow.incognito) {
      await setLastSafeTarget(safeTarget);
    }
    await clearTabDecision(tab.id);
    await clearTabReturnEntry(tab.id);
    await clearWarningBadge();
    return { category: 'goal', redirectedToRulePage: false, activeDistractingTab: null };
  }

  // Capture the prior legitimate URL if the tab is mid-navigation (tab.pendingUrl -> blocked)
  if (
    tab.pendingUrl &&
    tab.url &&
    tab.url !== tab.pendingUrl &&
    !tab.url.startsWith(promptPrefix) &&
    !tab.url.startsWith(blockPrefix)
  ) {
    const priorSafe = extractSafeNavigationUrl(tab.url, settings.blockedSites);
    if (priorSafe) {
      const priorTarget: SafeTarget = {
        tabId: tab.id,
        ...(focusedWindow.id !== undefined ? { windowId: focusedWindow.id } : {}),
        url: priorSafe.url,
        domain: priorSafe.domain,
        updatedAt: now,
      };
      await setTabSafeTarget(priorTarget);
      if (!tab.incognito && !focusedWindow.incognito) {
        await setLastSafeTarget(priorTarget);
      }
    }
  }

  if (activeBreak && now < activeBreak.endTime) {
    return { category: 'leisure', redirectedToRulePage: false, activeDistractingTab: null };
  }

  const ruleState = await getOrInitRuleState(activeSession.id);
  const decision = await getTabDecision(tab.id);

  if (
    decision &&
    decision.sessionId === activeSession.id &&
    decision.blockedDomain === blockedDomain
  ) {
    if (decision.decision === 'goal') {
      return { category: 'goal', redirectedToRulePage: false, activeDistractingTab: null };
    }

    if (!ruleState.blocked) {
      return {
        category: 'distraction',
        redirectedToRulePage: false,
        activeDistractingTab: {
          tabId: tab.id,
          url: rawUrl,
          domain,
          blockedDomain,
        },
      };
    }

    // Blocked state reached while tab was on a distraction decision -> redirect to block page
    await redirectTabToRulePage({
      tabId: tab.id,
      rawUrl,
      domain,
      blockedDomain,
      blockedSites: settings.blockedSites,
      sessionId: activeSession.id,
      targetPrefix: blockPrefix,
    });
    return { category: 'goal', redirectedToRulePage: true, activeDistractingTab: null };
  }

  const isIncognito = Boolean(tab.incognito || focusedWindow.incognito);

  // No valid decision for this tab + listed site -> in Incognito block directly without a prompt
  // (no incognito history is saved); in normal windows open prompt or block page.
  await redirectTabToRulePage({
    tabId: tab.id,
    rawUrl,
    domain,
    blockedDomain,
    blockedSites: settings.blockedSites,
    sessionId: activeSession.id,
    targetPrefix: ruleState.blocked || isIncognito ? blockPrefix : promptPrefix,
  });

  return { category: 'goal', redirectedToRulePage: true, activeDistractingTab: null };
}

/**
 * Evaluates total distraction time in the current session, fires 5/10/15m notifications/events,
 * schedules the next threshold alarm, and returns true if a new block was just triggered.
 */
export async function syncDistractionClock(
  sessionId: string,
  openSegment: OpenSegment | null,
  now = Date.now(),
  thresholds: DistractionThresholdsMs | DistractionScheduleMs = DEFAULT_DISTRACTION_THRESHOLDS_MS,
  activeDistractingTab: ActiveDistractingTabTarget | null = null,
): Promise<{ triggeredBlock: boolean }> {
  const ruleState = await getOrInitRuleState(sessionId);

  const closedDistraction = await db.segments
    .where('sessionId')
    .equals(sessionId)
    .filter((segment) => segment.category === 'distraction')
    .toArray();

  const closedMs = closedDistraction.reduce(
    (total, segment) => total + Math.max(0, segment.end - segment.start),
    0,
  );
  const isCountingDistractionNow =
    openSegment !== null &&
    openSegment.sessionId === sessionId &&
    openSegment.category === 'distraction';
  const openMs = isCountingDistractionNow ? Math.max(0, now - openSegment.start) : 0;

  const evalResult = evaluateDistractionThresholds(ruleState, closedMs + openMs, thresholds);

  const prevSent = ruleState.sentWarningsMs ?? [];
  const nextSent = evalResult.nextState.sentWarningsMs ?? [];
  const sentChanged =
    prevSent.length !== nextSent.length || prevSent.some((val, idx) => val !== nextSent[idx]);

  if (
    sentChanged ||
    evalResult.nextState.reminder1Sent !== ruleState.reminder1Sent ||
    evalResult.nextState.reminder2Sent !== ruleState.reminder2Sent ||
    evalResult.nextState.blocked !== ruleState.blocked
  ) {
    await saveSessionRuleState(evalResult.nextState);
  }

  const blockMs = thresholds.blockMs;
  const blockMins = Math.round(blockMs / 60_000);

  if (evalResult.triggeredWarningMs !== null) {
    const warnMins = Math.round(evalResult.triggeredWarningMs / 60_000);
    const orderedWarnings =
      'warningMs' in thresholds
        ? [...thresholds.warningMs].sort((a, b) => a - b)
        : [thresholds.reminder1Ms, thresholds.reminder2Ms].sort((a, b) => a - b);
    const warningIndex = Math.max(0, orderedWarnings.indexOf(evalResult.triggeredWarningMs));
    const copy = buildDistractionWarningToastCopy({
      warningMinutes: warnMins,
      blockMinutes: blockMins,
      warningIndex,
      domain: activeDistractingTab?.domain,
    });

    await db.events.put({
      id: crypto.randomUUID(),
      sessionId,
      type: 'reminder',
      time: now,
    });

    const toastInjected = await injectWarningToastInTab(activeDistractingTab, {
      toastId: `sq-warn-${sessionId}-${warnMins}`,
      title: copy.title,
      message: copy.message,
      badgeText: copy.badgeText,
      durationMs: 7000,
    });

    const systemNotified = toastInjected
      ? false
      : await notifyUser(`dd-reminder-${warnMins}`, copy.title, copy.message, {
          requireInteraction: true,
        });

    await setWarningBadge(warnMins, blockMins);
    await setActiveWarningNotice({
      sessionId,
      warningMinutes: warnMins,
      blockMinutes: blockMins,
      triggeredAt: now,
      notificationDelivered: toastInjected || systemNotified,
    });
  }

  if (evalResult.triggerBlock) {
    await clearActiveWarningNotice();
    await clearWarningBadge();
    await db.events.put({
      id: crypto.randomUUID(),
      sessionId,
      type: 'block',
      time: now,
    });
    await notifyUser(
      'dd-block',
      'Distracting sites blocked',
      `You reached ${blockMins} minutes of distraction in this session.`,
      { requireInteraction: true },
    );
  }

  if (isCountingDistractionNow && !evalResult.triggerBlock && evalResult.msUntilNextThreshold) {
    const desiredWhen = now + evalResult.msUntilNextThreshold;
    const existingAlarm = await chrome.alarms.get(DISTRACTION_THRESHOLD_ALARM);
    if (!existingAlarm || Math.abs(existingAlarm.scheduledTime - desiredWhen) > 1500) {
      await chrome.alarms.clear(DISTRACTION_THRESHOLD_ALARM);
      await chrome.alarms.create(DISTRACTION_THRESHOLD_ALARM, {
        when: desiredWhen,
      });
    }
  } else {
    await chrome.alarms.clear(DISTRACTION_THRESHOLD_ALARM);
  }

  return { triggeredBlock: evalResult.triggerBlock };
}

/**
 * Handles post-break transition when a break ends while a session is still running.
 * Asks again on listed sites if allowance remains, or starts the distraction clock if empty.
 */
export async function handleBreakEndedOnActiveTab(now = Date.now()): Promise<{
  allowanceExhausted: boolean;
  startedDistractionClock: boolean;
}> {
  const activeSession = await getActiveSession();
  const [settings, usage] = await Promise.all([getSettings(), getLeisureUsage(now)]);
  const remainingAllowanceMs = getRemainingAllowanceMs(settings.dailyAllowanceMinutes, usage, now);
  const allowanceExhausted = remainingAllowanceMs <= 0;

  if (!activeSession || activeSession.status !== 'running') {
    return { allowanceExhausted, startedDistractionClock: false };
  }

  let focusedWindow: chrome.windows.Window | null = null;
  try {
    focusedWindow = await chrome.windows.getLastFocused({ populate: false });
  } catch {
    focusedWindow = null;
  }

  if (
    !focusedWindow ||
    !focusedWindow.focused ||
    focusedWindow.state === 'minimized' ||
    focusedWindow.id === undefined
  ) {
    return { allowanceExhausted, startedDistractionClock: false };
  }

  const [tab] = await chrome.tabs.query({ active: true, windowId: focusedWindow.id });
  if (!tab || tab.id === undefined) {
    return { allowanceExhausted, startedDistractionClock: false };
  }

  const rawUrl = tab.pendingUrl || tab.url;
  const domain = extractTrackedDomain(rawUrl);
  if (!domain) {
    return { allowanceExhausted, startedDistractionClock: false };
  }

  const blockedDomain = findMatchingBlockedDomain(domain, settings.blockedSites);
  if (!blockedDomain) {
    return { allowanceExhausted, startedDistractionClock: false };
  }

  await clearTabDecision(tab.id);

  if (allowanceExhausted) {
    await setTabDecision(tab.id, {
      blockedDomain,
      decision: 'distraction',
      sessionId: activeSession.id,
    });
    return { allowanceExhausted: true, startedDistractionClock: true };
  }

  return { allowanceExhausted: false, startedDistractionClock: false };
}
