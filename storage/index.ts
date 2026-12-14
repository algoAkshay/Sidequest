import {
  DEFAULT_ALLOWANCE_MINUTES,
  MAX_DURATION_MINUTES,
  MIN_ALLOWANCE_MINUTES,
} from '@/core/duration';
import {
  type DayLeisureSlice,
  type LeisureUsage,
  applyBreakUsage,
  normalizeLeisureUsage,
} from '@/core/leisure';
import type { GoalItem } from '@/core/goals';
import { type SafeTarget, isValidSafeTarget } from '@/core/navigation';
import {
  DEFAULT_DISTRACTION_LIMITS,
  DEFAULT_IDLE_TIMEOUT_MINUTES,
  type DistractionLimits,
  type DistractionPresetId,
  validateDistractionLimits,
  validateIdleTimeoutMinutes,
  validatePersonalMessage,
} from '@/core/settingsRules';
import type { ActiveBreak, SessionRuleState } from '@/core/rules';
import type { ScheduleItem } from '@/core/schedules';
import type { ActiveSession } from '@/core/session';
import { extractTrackedDomain } from '@/core/tracking';
import type { OpenSegment } from '@/core/tracking';
import {
  type ActiveWarningNotice,
  type ConsentState,
  DEFAULT_MOTIVATION,
  DEFAULT_SETTINGS,
  SESSION_STORAGE_KEYS,
  STORAGE_KEYS,
  type Settings,
  type StoredMotivation,
  type TabReturnEntry,
  type TabSiteDecision,
} from './types';

function sanitizeDistractionLimits(raw: unknown): DistractionLimits {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_DISTRACTION_LIMITS,
      warningMinutes: [...DEFAULT_DISTRACTION_LIMITS.warningMinutes],
    };
  }

  const candidate = raw as Partial<DistractionLimits>;
  const warnings = Array.isArray(candidate.warningMinutes) ? candidate.warningMinutes : [];
  const block = candidate.blockMinutes;
  const preset: DistractionPresetId =
    candidate.preset === 'gentle' ||
    candidate.preset === 'normal' ||
    candidate.preset === 'strict' ||
    candidate.preset === 'custom'
      ? candidate.preset
      : 'custom';

  if (block === undefined) {
    return {
      ...DEFAULT_DISTRACTION_LIMITS,
      warningMinutes: [...DEFAULT_DISTRACTION_LIMITS.warningMinutes],
    };
  }

  const validated = validateDistractionLimits(warnings, block, preset);
  if (!validated.ok) {
    return {
      ...DEFAULT_DISTRACTION_LIMITS,
      warningMinutes: [...DEFAULT_DISTRACTION_LIMITS.warningMinutes],
    };
  }

  return validated.limits;
}

function sanitizeSettings(raw: unknown): Settings {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_SETTINGS,
      blockedSites: [],
      distractionLimits: {
        ...DEFAULT_DISTRACTION_LIMITS,
        warningMinutes: [...DEFAULT_DISTRACTION_LIMITS.warningMinutes],
      },
    };
  }

  const record = raw as Partial<Settings>;
  const blockedSites = Array.isArray(record.blockedSites)
    ? record.blockedSites.filter((site): site is string => typeof site === 'string')
    : [];

  const allowance =
    typeof record.dailyAllowanceMinutes === 'number' &&
    Number.isInteger(record.dailyAllowanceMinutes) &&
    record.dailyAllowanceMinutes >= MIN_ALLOWANCE_MINUTES &&
    record.dailyAllowanceMinutes <= MAX_DURATION_MINUTES
      ? record.dailyAllowanceMinutes
      : DEFAULT_ALLOWANCE_MINUTES;

  const distractionLimits = sanitizeDistractionLimits(record.distractionLimits);

  const personalMessageResult =
    typeof record.personalMessage === 'string'
      ? validatePersonalMessage(record.personalMessage)
      : { ok: true as const, message: '' };

  const idleResult =
    record.idleTimeoutMinutes !== undefined
      ? validateIdleTimeoutMinutes(record.idleTimeoutMinutes)
      : { ok: true as const, minutes: DEFAULT_IDLE_TIMEOUT_MINUTES };

  return {
    blockedSites: [...blockedSites],
    dailyAllowanceMinutes: allowance,
    distractionLimits,
    personalMessage: personalMessageResult.ok ? personalMessageResult.message : '',
    idleTimeoutMinutes: idleResult.ok ? idleResult.minutes : DEFAULT_IDLE_TIMEOUT_MINUTES,
  };
}

export async function getConsentState(): Promise<ConsentState> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.CONSENT);
  const raw = result[STORAGE_KEYS.CONSENT];
  if (!raw || typeof raw !== 'object') {
    return { accepted: false, acceptedAt: null };
  }
  const record = raw as Partial<ConsentState>;
  return {
    accepted: record.accepted === true,
    acceptedAt: typeof record.acceptedAt === 'number' ? record.acceptedAt : null,
  };
}

export async function hasAcceptedConsent(): Promise<boolean> {
  const state = await getConsentState();
  return state.accepted;
}

export async function acceptConsent(now = Date.now()): Promise<ConsentState> {
  const next: ConsentState = { accepted: true, acceptedAt: now };
  await chrome.storage.local.set({
    [STORAGE_KEYS.CONSENT]: next,
  });
  return next;
}

/**
 * Reads extension settings from chrome.storage.local with safe defaults.
 */
export async function getSettings(): Promise<Settings> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  return sanitizeSettings(result[STORAGE_KEYS.SETTINGS]);
}

/**
 * Saves extension settings to chrome.storage.local.
 */
export async function saveSettings(settings: Settings): Promise<void> {
  const sanitized = sanitizeSettings(settings);
  await chrome.storage.local.set({
    [STORAGE_KEYS.SETTINGS]: sanitized,
  });
  if (chrome.storage?.session) {
    await pruneBlockedSafeTargets(sanitized.blockedSites);
  }
}

/**
 * Reads the current active focus session, or null if none is active.
 */
export async function getActiveSession(): Promise<ActiveSession | null> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.ACTIVE_SESSION);
  const raw = result[STORAGE_KEYS.ACTIVE_SESSION];
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  return raw as ActiveSession;
}

/**
 * Persists the active focus session to chrome.storage.local.
 */
export async function saveActiveSession(session: ActiveSession): Promise<void> {
  await chrome.storage.local.set({
    [STORAGE_KEYS.ACTIVE_SESSION]: session,
  });
}

/**
 * Removes the active focus session from chrome.storage.local.
 */
export async function clearActiveSession(): Promise<void> {
  await chrome.storage.local.remove(STORAGE_KEYS.ACTIVE_SESSION);
}

/**
 * Reads the currently persisted open tracking segment, or null if none is open.
 */
export async function getOpenSegment(): Promise<OpenSegment | null> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.OPEN_SEGMENT);
  const raw = result[STORAGE_KEYS.OPEN_SEGMENT];
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  return raw as OpenSegment;
}

/**
 * Persists the currently open tracking segment to chrome.storage.local.
 */
export async function saveOpenSegment(segment: OpenSegment): Promise<void> {
  await chrome.storage.local.set({
    [STORAGE_KEYS.OPEN_SEGMENT]: segment,
  });
}

/**
 * Removes the persisted open tracking segment from chrome.storage.local.
 */
export async function clearOpenSegment(): Promise<void> {
  await chrome.storage.local.remove(STORAGE_KEYS.OPEN_SEGMENT);
}

/**
 * Reads the currently active designated break, or null if none is active.
 */
export async function getActiveBreak(): Promise<ActiveBreak | null> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.ACTIVE_BREAK);
  const raw = result[STORAGE_KEYS.ACTIVE_BREAK];
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  return raw as ActiveBreak;
}

/**
 * Persists an active designated break to chrome.storage.local.
 */
export async function saveActiveBreak(activeBreak: ActiveBreak): Promise<void> {
  await chrome.storage.local.set({
    [STORAGE_KEYS.ACTIVE_BREAK]: activeBreak,
  });
}

/**
 * Clears the active designated break from chrome.storage.local.
 */
export async function clearActiveBreak(): Promise<void> {
  await chrome.storage.local.remove(STORAGE_KEYS.ACTIVE_BREAK);
}

/**
 * Reads the persisted distraction/block rule state for the active session.
 */
export async function getSessionRuleState(): Promise<SessionRuleState | null> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.SESSION_RULE_STATE);
  const raw = result[STORAGE_KEYS.SESSION_RULE_STATE];
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  return raw as SessionRuleState;
}

/**
 * Persists the distraction/block rule state for the active session.
 */
export async function saveSessionRuleState(state: SessionRuleState): Promise<void> {
  await chrome.storage.local.set({
    [STORAGE_KEYS.SESSION_RULE_STATE]: state,
  });
}

/**
 * Clears the distraction/block rule state from chrome.storage.local.
 */
export async function clearSessionRuleState(): Promise<void> {
  await chrome.storage.local.remove(STORAGE_KEYS.SESSION_RULE_STATE);
}

/**
 * Reads persisted XP and awarded session IDs from chrome.storage.local.
 */
export async function getStoredMotivation(): Promise<StoredMotivation> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.MOTIVATION);
  const raw = result[STORAGE_KEYS.MOTIVATION];
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_MOTIVATION, awardedSessionIds: [] };
  }

  const record = raw as Partial<StoredMotivation>;
  const xp =
    typeof record.xp === 'number' && Number.isFinite(record.xp) && record.xp >= 0
      ? Math.floor(record.xp)
      : 0;
  const awardedSessionIds = Array.isArray(record.awardedSessionIds)
    ? record.awardedSessionIds.filter((id): id is string => typeof id === 'string')
    : [];

  return { xp, awardedSessionIds };
}

/**
 * Persists XP and awarded session IDs to chrome.storage.local.
 */
export async function saveStoredMotivation(motivation: StoredMotivation): Promise<void> {
  await chrome.storage.local.set({
    [STORAGE_KEYS.MOTIVATION]: motivation,
  });
}

/**
 * Reads saved goals from chrome.storage.local.
 */
export async function getGoals(): Promise<GoalItem[]> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.GOALS);
  const raw = result[STORAGE_KEYS.GOALS];
  if (!Array.isArray(raw)) {
    return [];
  }

  return raw.filter(
    (item): item is GoalItem =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as GoalItem).id === 'string' &&
      typeof (item as GoalItem).name === 'string' &&
      typeof (item as GoalItem).createdAt === 'number',
  );
}

/**
 * Persists saved goals to chrome.storage.local.
 */
export async function saveGoals(goals: GoalItem[]): Promise<void> {
  await chrome.storage.local.set({
    [STORAGE_KEYS.GOALS]: goals,
  });
}

/**
 * Reads saved recurring schedules from chrome.storage.local.
 */
export async function getSchedules(): Promise<ScheduleItem[]> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.SCHEDULES);
  const raw = result[STORAGE_KEYS.SCHEDULES];
  if (!Array.isArray(raw)) {
    return [];
  }

  return raw.filter(
    (item): item is ScheduleItem =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as ScheduleItem).id === 'string' &&
      Array.isArray((item as ScheduleItem).days) &&
      typeof (item as ScheduleItem).startMinutes === 'number' &&
      typeof (item as ScheduleItem).lengthMinutes === 'number' &&
      typeof (item as ScheduleItem).goalId === 'string' &&
      typeof (item as ScheduleItem).goalName === 'string' &&
      typeof (item as ScheduleItem).enabled === 'boolean',
  );
}

/**
 * Persists recurring schedules to chrome.storage.local.
 */
export async function saveSchedules(schedules: ScheduleItem[]): Promise<void> {
  await chrome.storage.local.set({
    [STORAGE_KEYS.SCHEDULES]: schedules,
  });
}

/**
 * Reads triggered schedule occurrence keys so no occurrence is started twice.
 */
export async function getTriggeredOccurrences(): Promise<string[]> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.TRIGGERED_OCCURRENCES);
  const raw = result[STORAGE_KEYS.TRIGGERED_OCCURRENCES];
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((key): key is string => typeof key === 'string');
}

/**
 * Records a schedule occurrence key as handled (bounded to the most recent 200 keys).
 */
export async function markOccurrenceTriggered(key: string): Promise<void> {
  const existing = await getTriggeredOccurrences();
  if (existing.includes(key)) {
    return;
  }
  const updated = [...existing, key].slice(-200);
  await chrome.storage.local.set({
    [STORAGE_KEYS.TRIGGERED_OCCURRENCES]: updated,
  });
}

async function getSessionRecordMap<T>(key: string): Promise<Record<string, T>> {
  const result = await chrome.storage.session.get(key);
  const raw = result[key];
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  return raw as Record<string, T>;
}

export async function getTabDecision(tabId: number): Promise<TabSiteDecision | null> {
  const map = await getSessionRecordMap<TabSiteDecision>(SESSION_STORAGE_KEYS.TAB_DECISIONS);
  return map[String(tabId)] ?? null;
}

export async function setTabDecision(tabId: number, decision: TabSiteDecision): Promise<void> {
  const map = await getSessionRecordMap<TabSiteDecision>(SESSION_STORAGE_KEYS.TAB_DECISIONS);
  map[String(tabId)] = decision;
  await chrome.storage.session.set({ [SESSION_STORAGE_KEYS.TAB_DECISIONS]: map });
}

export async function clearTabDecision(tabId: number): Promise<void> {
  const map = await getSessionRecordMap<TabSiteDecision>(SESSION_STORAGE_KEYS.TAB_DECISIONS);
  if (String(tabId) in map) {
    delete map[String(tabId)];
    await chrome.storage.session.set({ [SESSION_STORAGE_KEYS.TAB_DECISIONS]: map });
  }
}

export async function clearAllTabDecisions(): Promise<void> {
  await chrome.storage.session.remove(SESSION_STORAGE_KEYS.TAB_DECISIONS);
}

export async function getTabReturnEntry(tabId: number): Promise<TabReturnEntry | null> {
  const map = await getSessionRecordMap<TabReturnEntry>(SESSION_STORAGE_KEYS.TAB_RETURN_URLS);
  return map[String(tabId)] ?? null;
}

export async function setTabReturnEntry(tabId: number, entry: TabReturnEntry): Promise<void> {
  const map = await getSessionRecordMap<TabReturnEntry>(SESSION_STORAGE_KEYS.TAB_RETURN_URLS);
  map[String(tabId)] = entry;
  await chrome.storage.session.set({ [SESSION_STORAGE_KEYS.TAB_RETURN_URLS]: map });
}

export async function clearTabReturnEntry(tabId: number): Promise<void> {
  const map = await getSessionRecordMap<TabReturnEntry>(SESSION_STORAGE_KEYS.TAB_RETURN_URLS);
  if (String(tabId) in map) {
    delete map[String(tabId)];
    await chrome.storage.session.set({ [SESSION_STORAGE_KEYS.TAB_RETURN_URLS]: map });
  }
}

export async function getAllTabReturnEntries(): Promise<Record<string, TabReturnEntry>> {
  return getSessionRecordMap<TabReturnEntry>(SESSION_STORAGE_KEYS.TAB_RETURN_URLS);
}

export async function clearAllTabReturnEntries(): Promise<void> {
  await chrome.storage.session.remove(SESSION_STORAGE_KEYS.TAB_RETURN_URLS);
}

export async function getTabSafeTarget(tabId: number): Promise<SafeTarget | null> {
  const map = await getSessionRecordMap<SafeTarget | string>(SESSION_STORAGE_KEYS.TAB_SAFE_URLS);
  const raw = map[String(tabId)];
  if (!raw) {
    return null;
  }

  if (typeof raw === 'string') {
    const domain = extractTrackedDomain(raw);
    if (!domain) return null;
    return {
      tabId,
      url: raw,
      domain,
      updatedAt: 0,
    };
  }

  return raw;
}

export async function setTabSafeTarget(target: SafeTarget): Promise<void> {
  if (!isValidSafeTarget(target, [])) {
    return;
  }
  const map = await getSessionRecordMap<SafeTarget | string>(SESSION_STORAGE_KEYS.TAB_SAFE_URLS);
  map[String(target.tabId)] = target;
  await chrome.storage.session.set({ [SESSION_STORAGE_KEYS.TAB_SAFE_URLS]: map });
}

export async function clearTabSafeTarget(tabId: number): Promise<void> {
  const map = await getSessionRecordMap<SafeTarget | string>(SESSION_STORAGE_KEYS.TAB_SAFE_URLS);
  if (String(tabId) in map) {
    delete map[String(tabId)];
    await chrome.storage.session.set({ [SESSION_STORAGE_KEYS.TAB_SAFE_URLS]: map });
  }
}

export async function getLastSafeTarget(): Promise<SafeTarget | null> {
  const result = await chrome.storage.session.get(SESSION_STORAGE_KEYS.LAST_SAFE_TARGET);
  const raw = result[SESSION_STORAGE_KEYS.LAST_SAFE_TARGET];
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  return raw as SafeTarget;
}

export async function setLastSafeTarget(target: SafeTarget): Promise<void> {
  if (!isValidSafeTarget(target, [])) {
    return;
  }
  await chrome.storage.session.set({
    [SESSION_STORAGE_KEYS.LAST_SAFE_TARGET]: target,
  });
}

export async function clearLastSafeTarget(): Promise<void> {
  await chrome.storage.session.remove(SESSION_STORAGE_KEYS.LAST_SAFE_TARGET);
}

export async function clearLastSafeTargetIfTab(tabId: number): Promise<void> {
  const current = await getLastSafeTarget();
  if (current && current.tabId === tabId) {
    await clearLastSafeTarget();
  }
}

/**
 * Migrates per-tab navigation state when Chrome replaces a tab ID (e.g. prerender or discard).
 */
export async function migrateTabNavigationState(oldTabId: number, newTabId: number): Promise<void> {
  if (!chrome.storage?.session || oldTabId === newTabId) {
    return;
  }

  const [decision, entry, safeTarget, lastSafe] = await Promise.all([
    getTabDecision(oldTabId),
    getTabReturnEntry(oldTabId),
    getTabSafeTarget(oldTabId),
    getLastSafeTarget(),
  ]);

  if (decision) {
    await setTabDecision(newTabId, decision);
    await clearTabDecision(oldTabId);
  }

  if (safeTarget) {
    await setTabSafeTarget({ ...safeTarget, tabId: newTabId });
    await clearTabSafeTarget(oldTabId);
  }

  if (entry) {
    const updatedTarget =
      entry.returnTarget?.kind === 'same_tab'
        ? { ...entry.returnTarget, tabId: newTabId }
        : (entry.returnTarget ?? null);
    await setTabReturnEntry(newTabId, { ...entry, returnTarget: updatedTarget });
    await clearTabReturnEntry(oldTabId);
  }

  if (lastSafe && lastSafe.tabId === oldTabId) {
    await setLastSafeTarget({ ...lastSafe, tabId: newTabId });
  }
}

/**
 * Persists a safe navigation target only if it is a valid http(s) URL that is not blocked.
 */
export async function saveSafeNavigationTarget(
  target: SafeTarget,
  blockedSites: readonly string[],
): Promise<boolean> {
  if (!isValidSafeTarget(target, blockedSites)) {
    return false;
  }

  await setTabSafeTarget(target);
  await setLastSafeTarget(target);
  return true;
}

/**
 * Scrubs any saved safe navigation targets that now match the blocked sites list.
 */
export async function pruneBlockedSafeTargets(blockedSites: readonly string[]): Promise<void> {
  if (!chrome.storage?.session) {
    return;
  }

  const map = await getSessionRecordMap<SafeTarget | string>(SESSION_STORAGE_KEYS.TAB_SAFE_URLS);
  let changed = false;

  for (const [key, raw] of Object.entries(map)) {
    let target: SafeTarget | null = null;
    if (typeof raw === 'string') {
      const domain = extractTrackedDomain(raw);
      if (domain) {
        target = { tabId: Number(key), url: raw, domain, updatedAt: 0 };
      }
    } else if (raw && typeof raw === 'object') {
      target = raw;
    }

    if (!isValidSafeTarget(target, blockedSites)) {
      delete map[key];
      changed = true;
    }
  }

  if (changed) {
    await chrome.storage.session.set({ [SESSION_STORAGE_KEYS.TAB_SAFE_URLS]: map });
  }

  const lastSafe = await getLastSafeTarget();
  if (lastSafe && !isValidSafeTarget(lastSafe, blockedSites)) {
    await clearLastSafeTarget();
  }
}

export async function getActiveWarningNotice(): Promise<ActiveWarningNotice | null> {
  if (!chrome.storage?.session) {
    return null;
  }
  const result = await chrome.storage.session.get(SESSION_STORAGE_KEYS.ACTIVE_WARNING);
  const raw = result[SESSION_STORAGE_KEYS.ACTIVE_WARNING];
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  return raw as ActiveWarningNotice;
}

export async function setActiveWarningNotice(notice: ActiveWarningNotice): Promise<void> {
  if (!chrome.storage?.session) {
    return;
  }
  await chrome.storage.session.set({
    [SESSION_STORAGE_KEYS.ACTIVE_WARNING]: notice,
  });
}

export async function clearActiveWarningNotice(): Promise<void> {
  if (!chrome.storage?.session) {
    return;
  }
  await chrome.storage.session.remove(SESSION_STORAGE_KEYS.ACTIVE_WARNING);
}

/**
 * Reads used leisure time for today's local date (YYYY-MM-DD).
 * Automatically treats any saved date other than today as 0 used ms.
 */
export async function getLeisureUsage(nowMs = Date.now()): Promise<LeisureUsage> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.LEISURE_USAGE);
  const raw = result[STORAGE_KEYS.LEISURE_USAGE] as LeisureUsage | undefined;
  return normalizeLeisureUsage(raw, nowMs);
}

/**
 * Persists a leisure usage record to chrome.storage.local.
 */
async function saveLeisureUsage(usage: LeisureUsage): Promise<void> {
  await chrome.storage.local.set({
    [STORAGE_KEYS.LEISURE_USAGE]: usage,
  });
}

/**
 * Records a leisure break interval, splitting across local midnight if needed.
 * Any saved usage from an earlier date is treated as 0 before adding today's slice.
 */
export async function recordLeisureBreak(
  breakStartMs: number,
  breakEndMs: number,
): Promise<{ slices: DayLeisureSlice[]; updatedUsage: LeisureUsage }> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.LEISURE_USAGE);
  const raw = result[STORAGE_KEYS.LEISURE_USAGE] as LeisureUsage | undefined;
  const applied = applyBreakUsage(raw, breakStartMs, breakEndMs);
  await saveLeisureUsage(applied.updatedUsage);
  return applied;
}

/**
 * Subscribes to changes on Sidequest keys in chrome.storage.local.
 */
export function subscribeToStorageChanges(onChange: () => void): () => void {
  const watchedKeys = new Set<string>(Object.values(STORAGE_KEYS));

  const listener = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
    if (areaName === 'session' && SESSION_STORAGE_KEYS.ACTIVE_WARNING in changes) {
      onChange();
      return;
    }

    if (areaName !== 'local') {
      return;
    }

    if (Object.keys(changes).some((key) => watchedKeys.has(key))) {
      onChange();
    }
  };

  chrome.storage.onChanged.addListener(listener);
  return () => {
    chrome.storage.onChanged.removeListener(listener);
  };
}
