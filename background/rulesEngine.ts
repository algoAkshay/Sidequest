import { findMatchingBlockedDomain } from '@/core/domain';
import { getRemainingAllowanceMs } from '@/core/leisure';
import {
  DEFAULT_DISTRACTION_THRESHOLDS_MS,
  type DistractionThresholdsMs,
  createInitialRuleState,
  evaluateDistractionThresholds,
  isBreakExpired,
} from '@/core/rules';
import { type OpenSegment, type SegmentCategory, extractTrackedDomain } from '@/core/tracking';
import {
  clearTabDecision,
  clearTabReturnEntry,
  getActiveBreak,
  getActiveSession,
  getLeisureUsage,
  getSessionRuleState,
  getSettings,
  getTabDecision,
  getTabSafeUrl,
  saveSessionRuleState,
  setTabDecision,
  setTabReturnEntry,
  setTabSafeUrl,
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

/**
 * Checks whether the current active tab in the focused window should be prompted or blocked,
 * and returns the segment category ('goal' | 'leisure' | 'distraction') for tracking.
 */
export async function resolveTabCategoryAndEnforce(
  now = Date.now(),
): Promise<{ category: SegmentCategory; redirectedToRulePage: boolean }> {
  const activeSession = await getActiveSession();
  if (!activeSession || activeSession.status !== 'running') {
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
    focusedWindow.incognito ||
    focusedWindow.id === undefined
  ) {
    return { category: 'goal', redirectedToRulePage: false };
  }

  const [tab] = await chrome.tabs.query({ active: true, windowId: focusedWindow.id });
  if (!tab || tab.id === undefined || tab.incognito) {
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
    await setTabSafeUrl(tab.id, rawUrl);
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
    const safeUrl = await getTabSafeUrl(tab.id);
    await setTabReturnEntry(tab.id, {
      returnUrl: rawUrl,
      domain,
      blockedDomain,
      safeUrl,
      sessionId: activeSession.id,
    });
    await clearTabDecision(tab.id);
    await chrome.tabs.update(tab.id, {
      url: `${blockPrefix}?tabId=${tab.id}`,
    });
    return { category: 'goal', redirectedToRulePage: true };
  }

  // No valid decision for this tab + listed site -> open prompt or block page
  await clearTabDecision(tab.id);
  const safeUrl = await getTabSafeUrl(tab.id);
  await setTabReturnEntry(tab.id, {
    returnUrl: rawUrl,
    domain,
    blockedDomain,
    safeUrl,
    sessionId: activeSession.id,
  });

  const targetPage = ruleState.blocked ? blockPrefix : promptPrefix;
  await chrome.tabs.update(tab.id, {
    url: `${targetPage}?tabId=${tab.id}`,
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
  thresholds: DistractionThresholdsMs = DEFAULT_DISTRACTION_THRESHOLDS_MS,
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

  if (
    evalResult.nextState.reminder1Sent !== ruleState.reminder1Sent ||
    evalResult.nextState.reminder2Sent !== ruleState.reminder2Sent ||
    evalResult.nextState.blocked !== ruleState.blocked
  ) {
    await saveSessionRuleState(evalResult.nextState);
  }

  const r1Mins = Math.round(thresholds.reminder1Ms / 60_000);
  const r2Mins = Math.round(thresholds.reminder2Ms / 60_000);
  const blockMins = Math.round(thresholds.blockMs / 60_000);

  if (evalResult.triggerReminder1) {
    await db.events.put({
      id: crypto.randomUUID(),
      sessionId,
      type: 'reminder',
      time: now,
    });
    notifyUser(
      'dd-reminder-1',
      `${r1Mins} minutes on distracting sites`,
      'First reminder: check in with your focus goal.',
    );
  }

  if (evalResult.triggerReminder2) {
    await db.events.put({
      id: crypto.randomUUID(),
      sessionId,
      type: 'reminder',
      time: now,
    });
    notifyUser(
      'dd-reminder-2',
      `${r2Mins} minutes on distracting sites`,
      `Second reminder: listed sites will be blocked at ${blockMins} minutes.`,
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
    focusedWindow.incognito ||
    focusedWindow.id === undefined
  ) {
    return { allowanceExhausted, startedDistractionClock: false };
  }

  const [tab] = await chrome.tabs.query({ active: true, windowId: focusedWindow.id });
  if (!tab || tab.id === undefined || tab.incognito) {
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
