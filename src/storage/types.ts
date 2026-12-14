import { DEFAULT_ALLOWANCE_MINUTES } from '@/core/duration';
import type { ReturnTarget } from '@/core/navigation';
import {
  DEFAULT_DISTRACTION_LIMITS,
  DEFAULT_IDLE_TIMEOUT_MINUTES,
  type DistractionLimits,
} from '@/core/settingsRules';

export interface Settings {
  blockedSites: string[];
  dailyAllowanceMinutes: number;
  distractionLimits: DistractionLimits;
  personalMessage: string;
  idleTimeoutMinutes: number;
}

export const DEFAULT_SETTINGS: Settings = {
  blockedSites: [],
  dailyAllowanceMinutes: DEFAULT_ALLOWANCE_MINUTES,
  distractionLimits: {
    ...DEFAULT_DISTRACTION_LIMITS,
    warningMinutes: [...DEFAULT_DISTRACTION_LIMITS.warningMinutes],
  },
  personalMessage: '',
  idleTimeoutMinutes: DEFAULT_IDLE_TIMEOUT_MINUTES,
};

export const STORAGE_KEYS = {
  SETTINGS: 'dd_settings',
  CONSENT: 'dd_consent',
  ACTIVE_SESSION: 'dd_active_session',
  LEISURE_USAGE: 'dd_leisure_usage',
  OPEN_SEGMENT: 'dd_open_segment',
  ACTIVE_BREAK: 'dd_active_break',
  SESSION_RULE_STATE: 'dd_session_rule_state',
  MOTIVATION: 'dd_motivation',
  GOALS: 'dd_goals',
  SCHEDULES: 'dd_schedules',
  TRIGGERED_OCCURRENCES: 'dd_triggered_occurrences',
} as const;

export interface ConsentState {
  accepted: boolean;
  acceptedAt: number | null;
}

export interface StoredMotivation {
  xp: number;
  awardedSessionIds: string[];
}

export const DEFAULT_MOTIVATION: StoredMotivation = {
  xp: 0,
  awardedSessionIds: [],
};

export const SESSION_STORAGE_KEYS = {
  TAB_DECISIONS: 'dd_tab_decisions',
  TAB_RETURN_URLS: 'dd_tab_return_urls',
  TAB_SAFE_URLS: 'dd_tab_safe_urls',
  LAST_SAFE_TARGET: 'dd_last_safe_target',
  ACTIVE_WARNING: 'dd_active_warning',
} as const;

export interface ActiveWarningNotice {
  sessionId: string;
  warningMinutes: number;
  blockMinutes: number;
  triggeredAt: number;
  notificationDelivered: boolean;
}

export const SESSION_END_ALARM = 'dd_session_end';
export const HEARTBEAT_ALARM = 'dd_heartbeat';
export const BREAK_END_ALARM = 'dd_break_end';
export const DISTRACTION_THRESHOLD_ALARM = 'dd_distraction_threshold';
export const SCHEDULE_ALARM_PREFIX = 'dd_schedule_';

export interface TabSiteDecision {
  blockedDomain: string;
  decision: 'goal' | 'distraction';
  sessionId: string;
}

export interface TabReturnEntry {
  returnUrl: string;
  domain: string;
  blockedDomain: string;
  safeUrl: string | null;
  returnTarget?: ReturnTarget | null;
  sessionId: string;
}
