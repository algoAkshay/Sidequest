export interface PresetSite {
  label: string;
  domain: string;
}

export const PRESET_BLOCKED_SITES: readonly PresetSite[] = [
  { label: 'YouTube', domain: 'youtube.com' },
  { label: 'Instagram', domain: 'instagram.com' },
  { label: 'Reddit', domain: 'reddit.com' },
  { label: 'X', domain: 'x.com' },
];

export type SettingGuardResult = { ok: true } | { ok: false; error: string };

/**
 * Prevents removing blocked sites while a focus session is running or paused.
 * Adding new sites remains allowed.
 */
export function canRemoveBlockedSite(hasActiveSession: boolean): SettingGuardResult {
  if (hasActiveSession) {
    return {
      ok: false,
      error: 'Cannot remove blocked sites while a focus session is running or paused.',
    };
  }
  return { ok: true };
}

/**
 * Prevents raising the daily leisure allowance while a focus session is running or paused.
 * Lowering the allowance remains allowed.
 */
export function canChangeDailyAllowance(
  currentMinutes: number,
  nextMinutes: number,
  hasActiveSession: boolean,
): SettingGuardResult {
  if (hasActiveSession && nextMinutes > currentMinutes) {
    return {
      ok: false,
      error:
        'Cannot raise your daily allowance while a focus session is running or paused (lowering it is allowed).',
    };
  }
  return { ok: true };
}
