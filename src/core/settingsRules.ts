import { MAX_DURATION_MINUTES } from './duration';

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

export type DistractionPresetId = 'gentle' | 'normal' | 'strict' | 'custom';

export interface DistractionLimits {
  preset: DistractionPresetId;
  warningMinutes: number[];
  blockMinutes: number;
}

export const DISTRACTION_PRESETS: Record<
  Exclude<DistractionPresetId, 'custom'>,
  DistractionLimits
> = {
  gentle: { preset: 'gentle', warningMinutes: [10, 20], blockMinutes: 30 },
  normal: { preset: 'normal', warningMinutes: [5, 10], blockMinutes: 15 },
  strict: { preset: 'strict', warningMinutes: [2, 4], blockMinutes: 6 },
};

export const DEFAULT_DISTRACTION_LIMITS: DistractionLimits = DISTRACTION_PRESETS.normal;
export const MAX_DISTRACTION_WARNINGS = 3;
export const MIN_DISTRACTION_MINUTE = 1;
export const MAX_DISTRACTION_MINUTE = MAX_DURATION_MINUTES; // 1440

export const MAX_PERSONAL_MESSAGE_LENGTH = 120;

export const MIN_IDLE_TIMEOUT_MINUTES = 1;
export const MAX_IDLE_TIMEOUT_MINUTES = 10;
export const DEFAULT_IDLE_TIMEOUT_MINUTES = 1;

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

/**
 * Prevents changing distraction limits or presets while a focus session is running or paused.
 */
export function canChangeDistractionLimits(hasActiveSession: boolean): SettingGuardResult {
  if (hasActiveSession) {
    return {
      ok: false,
      error:
        'Cannot change distraction limits or presets while a focus session is running or paused.',
    };
  }
  return { ok: true };
}

/**
 * Prevents changing the idle timeout while a focus session is running or paused.
 */
export function canChangeIdleTimeout(hasActiveSession: boolean): SettingGuardResult {
  if (hasActiveSession) {
    return {
      ok: false,
      error: 'Cannot change the idle timeout while a focus session is running or paused.',
    };
  }
  return { ok: true };
}

function parseStrictMinute(raw: number | string): number | null {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) ? raw : null;
  }
  const trimmed = raw.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

/**
 * Validates distraction limits: required block time (1-1440) and 0-3 strictly increasing warnings.
 */
export function validateDistractionLimits(
  rawWarnings: readonly (number | string)[],
  rawBlock: number | string,
  requestedPreset: DistractionPresetId = 'custom',
): { ok: true; limits: DistractionLimits } | { ok: false; error: string } {
  const blockText = typeof rawBlock === 'string' ? rawBlock.trim() : String(rawBlock);
  if (!blockText) {
    return { ok: false, error: 'Block time is required.' };
  }

  const blockMinutes = parseStrictMinute(rawBlock);
  if (
    blockMinutes === null ||
    blockMinutes < MIN_DISTRACTION_MINUTE ||
    blockMinutes > MAX_DISTRACTION_MINUTE
  ) {
    return {
      ok: false,
      error: `Block time must be a whole number between ${MIN_DISTRACTION_MINUTE} and ${MAX_DISTRACTION_MINUTE} minutes.`,
    };
  }

  if (rawWarnings.length > MAX_DISTRACTION_WARNINGS) {
    return {
      ok: false,
      error: `You can configure at most ${MAX_DISTRACTION_WARNINGS} warnings.`,
    };
  }

  const warningMinutes: number[] = [];
  for (const item of rawWarnings) {
    if (typeof item === 'string' && item.trim() === '') {
      return {
        ok: false,
        error: 'Fill in every warning time or remove unused warning rows.',
      };
    }

    const parsed = parseStrictMinute(item);
    if (parsed === null || parsed < MIN_DISTRACTION_MINUTE || parsed > MAX_DISTRACTION_MINUTE) {
      return {
        ok: false,
        error: `Each warning must be a whole number between ${MIN_DISTRACTION_MINUTE} and ${MAX_DISTRACTION_MINUTE} minutes.`,
      };
    }

    warningMinutes.push(parsed);
  }

  for (let i = 1; i < warningMinutes.length; i += 1) {
    if (warningMinutes[i]! <= warningMinutes[i - 1]!) {
      return {
        ok: false,
        error: 'Warning times and block time must be strictly increasing.',
      };
    }
  }

  const lastWarning = warningMinutes[warningMinutes.length - 1];
  if (lastWarning !== undefined && lastWarning >= blockMinutes) {
    return {
      ok: false,
      error: 'Every warning time must be less than the block time.',
    };
  }

  const resolvedPreset = resolvePresetId(warningMinutes, blockMinutes, requestedPreset);

  return {
    ok: true,
    limits: {
      preset: resolvedPreset,
      warningMinutes,
      blockMinutes,
    },
  };
}

function resolvePresetId(
  warningMinutes: readonly number[],
  blockMinutes: number,
  requested: DistractionPresetId,
): DistractionPresetId {
  if (requested === 'custom') {
    return 'custom';
  }

  const target = DISTRACTION_PRESETS[requested];
  const matches =
    target.blockMinutes === blockMinutes &&
    target.warningMinutes.length === warningMinutes.length &&
    target.warningMinutes.every((val, idx) => val === warningMinutes[idx]);

  return matches ? requested : 'custom';
}

/**
 * Validates the optional personal message shown on prompt and block screens (max 120 chars).
 */
export function validatePersonalMessage(
  rawMessage: string,
): { ok: true; message: string } | { ok: false; error: string } {
  const message = rawMessage.trim();
  if (message.length > MAX_PERSONAL_MESSAGE_LENGTH) {
    return {
      ok: false,
      error: `Personal message cannot exceed ${MAX_PERSONAL_MESSAGE_LENGTH} characters.`,
    };
  }
  return { ok: true, message };
}

/**
 * Validates the idle detection timeout (1 to 10 whole minutes).
 */
export function validateIdleTimeoutMinutes(
  rawTimeout: number | string,
): { ok: true; minutes: number } | { ok: false; error: string } {
  const minutes = parseStrictMinute(rawTimeout);
  if (
    minutes === null ||
    minutes < MIN_IDLE_TIMEOUT_MINUTES ||
    minutes > MAX_IDLE_TIMEOUT_MINUTES
  ) {
    return {
      ok: false,
      error: `Idle timeout must be a whole number between ${MIN_IDLE_TIMEOUT_MINUTES} and ${MAX_IDLE_TIMEOUT_MINUTES} minutes.`,
    };
  }
  return { ok: true, minutes };
}
