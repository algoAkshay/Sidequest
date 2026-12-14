import { getRemainingAllowanceMs, type LeisureUsage } from './leisure';

export interface DistractionThresholdsMs {
  reminder1Ms: number;
  reminder2Ms: number;
  blockMs: number;
}

export const DEFAULT_DISTRACTION_THRESHOLDS_MS: DistractionThresholdsMs = {
  reminder1Ms: 5 * 60_000,
  reminder2Ms: 10 * 60_000,
  blockMs: 15 * 60_000,
};

export const DEV_FAST_THRESHOLDS_MS: DistractionThresholdsMs = {
  reminder1Ms: 1 * 60_000,
  reminder2Ms: 2 * 60_000,
  blockMs: 3 * 60_000,
};

/**
 * Returns 1/2/3 minute thresholds when dev fast mode is enabled, otherwise 5/10/15 minutes.
 */
export function getDistractionThresholdsMs(useDevFastThresholds: boolean): DistractionThresholdsMs {
  return useDevFastThresholds ? DEV_FAST_THRESHOLDS_MS : DEFAULT_DISTRACTION_THRESHOLDS_MS;
}

export interface SessionRuleState {
  sessionId: string;
  reminder1Sent: boolean;
  reminder2Sent: boolean;
  blocked: boolean;
}

export interface ActiveBreak {
  id: string;
  sessionId: string;
  start: number;
  endTime: number;
  grantedMinutes: number;
}

export type PromptChoice = 'break' | 'goal' | 'distraction' | 'back';

export interface DistractionEvaluation {
  totalDistractionMs: number;
  triggerReminder1: boolean;
  triggerReminder2: boolean;
  triggerBlock: boolean;
  nextState: SessionRuleState;
  msUntilNextThreshold: number | null;
}

/**
 * Creates a clean initial rule state for a focus session.
 */
export function createInitialRuleState(sessionId: string): SessionRuleState {
  return {
    sessionId,
    reminder1Sent: false,
    reminder2Sent: false,
    blocked: false,
  };
}

/**
 * Evaluates accumulated distraction time against the 5/10/15 minute thresholds.
 * Returns which new reminder or block actions should fire and how long until the next threshold.
 */
export function evaluateDistractionThresholds(
  state: SessionRuleState,
  totalDistractionMs: number,
  thresholds: DistractionThresholdsMs = DEFAULT_DISTRACTION_THRESHOLDS_MS,
): DistractionEvaluation {
  const safeMs = Math.max(0, totalDistractionMs);

  const reachedBlock = safeMs >= thresholds.blockMs;
  const reachedReminder2 = safeMs >= thresholds.reminder2Ms;
  const reachedReminder1 = safeMs >= thresholds.reminder1Ms;

  const triggerBlock = !state.blocked && reachedBlock;
  // If jumping straight past block (e.g. after sleep), fire block without spamming past reminders
  const triggerReminder2 = !state.reminder2Sent && reachedReminder2 && !triggerBlock;
  const triggerReminder1 =
    !state.reminder1Sent && reachedReminder1 && !triggerReminder2 && !triggerBlock;

  const nextState: SessionRuleState = {
    sessionId: state.sessionId,
    reminder1Sent: state.reminder1Sent || reachedReminder1,
    reminder2Sent: state.reminder2Sent || reachedReminder2,
    blocked: state.blocked || reachedBlock,
  };

  let msUntilNextThreshold: number | null = null;
  if (!nextState.reminder1Sent) {
    msUntilNextThreshold = Math.max(1, thresholds.reminder1Ms - safeMs);
  } else if (!nextState.reminder2Sent) {
    msUntilNextThreshold = Math.max(1, thresholds.reminder2Ms - safeMs);
  } else if (!nextState.blocked) {
    msUntilNextThreshold = Math.max(1, thresholds.blockMs - safeMs);
  }

  return {
    totalDistractionMs: safeMs,
    triggerReminder1,
    triggerReminder2,
    triggerBlock,
    nextState,
    msUntilNextThreshold,
  };
}

/**
 * Starts a designated break clamped to the remaining daily leisure allowance.
 * Returns null if no allowance remains.
 */
export function createDesignatedBreak(params: {
  id: string;
  sessionId: string;
  requestedMinutes: number;
  allowanceMinutes: number;
  usage: LeisureUsage | null | undefined;
  now: number;
}): ActiveBreak | null {
  if (!Number.isFinite(params.requestedMinutes) || params.requestedMinutes <= 0) {
    return null;
  }

  const remainingMs = getRemainingAllowanceMs(params.allowanceMinutes, params.usage, params.now);
  if (remainingMs <= 0) {
    return null;
  }

  const requestedMs = Math.floor(params.requestedMinutes * 60_000);
  const grantedMs = Math.min(requestedMs, remainingMs);
  if (grantedMs <= 0) {
    return null;
  }

  return {
    id: params.id,
    sessionId: params.sessionId,
    start: params.now,
    endTime: params.now + grantedMs,
    grantedMinutes: Math.max(1, Math.ceil(grantedMs / 60_000)),
  };
}

/**
 * Computes remaining milliseconds on an active break.
 */
export function getBreakRemainingMs(activeBreak: ActiveBreak, now: number): number {
  return Math.max(0, activeBreak.endTime - now);
}

/**
 * Returns true when an active break has reached or passed its scheduled end time.
 */
export function isBreakExpired(activeBreak: ActiveBreak, now: number): boolean {
  return now >= activeBreak.endTime;
}

/**
 * Computes the effective break end timestamp so only elapsed time (capped at endTime) is charged.
 */
export function getChargedBreakEndMs(activeBreak: ActiveBreak, now: number): number {
  return Math.max(activeBreak.start, Math.min(now, activeBreak.endTime));
}
