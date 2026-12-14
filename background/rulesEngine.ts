import { findMatchingBlockedDomain } from '@/core/domain';
import { getRemainingAllowanceMs } from '@/core/leisure';
import { type ReturnTarget, type SafeTarget, resolveReturnTarget } from '@/core/navigation';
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
  clearLastSafeTarget,
  clearTabDecision,
  clearTabReturnEntry,
  getActiveBreak,
  getActiveSession,
  getLastSafeTarget,
  getLeisureUsage,
  getSessionRuleState,
  getSettings,
  getTabDecision,
  getTabSafeTarget,
  saveSessionRuleState,
  setLastSafeTarget,
  setTabDecision,
  setTabReturnEntry,
  setTabSafeTarget,
} from '@/storage';
import { db } from '@/storage/db';
import { endBreak } from '@/storage/sessionLifecycle';
import { DISTRACTION_THRESHOLD_ALARM } from '@/storage/types';

function notifyUser(idPrefix: string, title: string, message: string): void {
  if (!chrome.notifications?.create) {
    return;
  }

  chrome.notifications.create(`${idPrefix}-${Date.now()}`, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('/icon/128.png'),
    title,
    message,
  });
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

async function buildVerifiedReturnTarget(tabId: number): Promise<ReturnTarget | null> {
  const [sameTabSafe, storedLastSafe] = await Promise.all([
    getTabSafeTarget(tabId),
    getLastSafeTarget(),
  ]);

  let validLastSafe = storedLastSafe;
  if (validLastSafe && validLastSafe.tabId !== tabId && chrome.tabs?.get) {
    try {
      await chrome.tabs.get(validLastSafe.tabId);
    } catch {
      await clearLastSafeTarget();
      validLastSafe = null;
    }
  }

  return resolveReturnTarget({
    currentTabId: tabId,
    sameTabSafe,
    lastSafeTarget: validLastSafe,
  });
}

async function redirectTabToRulePage(params: {
  tabId: number;
  rawUrl: string;
  domain: string;
  blockedDomain: string;
  sessionId: string;
  targetPrefix: string;
}): Promise<void> {
  const returnTarget = await buildVerifiedReturnTarget(params.tabId);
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
export async function resolveTabCategoryAndEnforce(
  now = Date.now(),
): Promise<{ category: SegmentCategory; redirectedToRulePage: boolean }> {
  const activeSession = await getActiveSession();
  if (!activeSession) {
    await chrome.alarms.clear(DISTRACTION_THRESHOLD_ALARM);
    return { category: 'goal', redirectedToRulePage: false };
  }

  let activeBreak = await getActiveBreak();
  if (activeBreak && isBreakExpired(activeBreak, now)) {
    await endBreak({ now });
    const breakResult = await handleBreakEndedOnActiveTab(now);
    activeBreak = null;
    if (breakResult.allowanceExhausted && breakResult.startedDistractionClock) {
      notifyUser(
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
    return { category: 'goal', redirectedToRulePage: false };
  }

  const [tab] = await chrome.tabs.query({ active: true, windowId: focusedWindow.id });
  if (!tab || tab.id === undefined) {
    return { category: 'goal', redirectedToRulePage: false };
  }

  const rawUrl = tab.pendingUrl || tab.url;
  if (!rawUrl) {
    return { category: 'goal', redirectedToRulePage: false };
  }

  const promptPrefix = chrome.runtime.getURL('/prompt.html');
  const blockPrefix = chrome.runtime.getURL('/block.html');
  if (rawUrl.startsWith(promptPrefix) || rawUrl.startsWith(blockPrefix)) {
    return { category: 'goal', redirectedToRulePage: false };
  }

  const domain = extractTrackedDomain(rawUrl);
  if (!domain) {
    return { category: 'goal', redirectedToRulePage: false };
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
    await setLastSafeTarget(safeTarget);
    await clearTabDecision(tab.id);
    await clearTabReturnEntry(tab.id);
    return { category: 'goal', redirectedToRulePage: false };
  }

  if (activeBreak && now < activeBreak.endTime) {
    return { category: 'leisure', redirectedToRulePage: false };
  }

  const ruleState = await getOrInitRuleState(activeSession.id);
  const decision = await getTabDecision(tab.id);

  if (
    decision &&
    decision.sessionId === activeSession.id &&
    decision.blockedDomain === blockedDomain
  ) {
    if (decision.decision === 'goal') {
      return { category: 'goal', redirectedToRulePage: false };
    }

    if (!ruleState.blocked) {
      return { category: 'distraction', redirectedToRulePage: false };
    }

    // Blocked state reached while tab was on a distraction decision -> redirect to block page
    await redirectTabToRulePage({
      tabId: tab.id,
      rawUrl,
      domain,
      blockedDomain,
      sessionId: activeSession.id,
      targetPrefix: blockPrefix,
    });
    return { category: 'goal', redirectedToRulePage: true };
  }

  // No valid decision for this tab + listed site -> open prompt or block page
  await redirectTabToRulePage({
    tabId: tab.id,
    rawUrl,
    domain,
    blockedDomain,
    sessionId: activeSession.id,
    targetPrefix: ruleState.blocked ? blockPrefix : promptPrefix,
  });

  return { category: 'goal', redirectedToRulePage: true };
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
    await db.events.put({
      id: crypto.randomUUID(),
      sessionId,
      type: 'reminder',
      time: now,
    });
    notifyUser(
      `dd-reminder-${warnMins}`,
      `${warnMins} minutes on distracting sites`,
      `Reminder: listed sites will be blocked at ${blockMins} minutes.`,
    );
  }

  if (evalResult.triggerBlock) {
    await db.events.put({
      id: crypto.randomUUID(),
      sessionId,
      type: 'block',
      time: now,
    });
    notifyUser(
      'dd-block',
      'Distracting sites blocked',
      `You reached ${blockMins} minutes of distraction in this session.`,
    );
  }

  if (isCountingDistractionNow && !evalResult.triggerBlock && evalResult.msUntilNextThreshold) {
    await chrome.alarms.clear(DISTRACTION_THRESHOLD_ALARM);
    await chrome.alarms.create(DISTRACTION_THRESHOLD_ALARM, {
      when: now + evalResult.msUntilNextThreshold,
    });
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
