import { DEFAULT_ALLOWANCE_MINUTES } from '@/core/duration';

export interface Settings {
  blockedSites: string[];
  dailyAllowanceMinutes: number;
}

export const DEFAULT_SETTINGS: Settings = {
  blockedSites: [],
  dailyAllowanceMinutes: DEFAULT_ALLOWANCE_MINUTES,
};

export const STORAGE_KEYS = {
  SETTINGS: 'dd_settings',
  ACTIVE_SESSION: 'dd_active_session',
  LEISURE_USAGE: 'dd_leisure_usage',
  OPEN_SEGMENT: 'dd_open_segment',
} as const;

export const SESSION_END_ALARM = 'dd_session_end';
export const HEARTBEAT_ALARM = 'dd_heartbeat';
