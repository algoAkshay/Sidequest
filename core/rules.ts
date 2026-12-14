import { getRemainingAllowanceMs, type LeisureUsage } from './leisure';
import { DEFAULT_DISTRACTION_LIMITS, type DistractionLimits } from './settingsRules';

export interface DistractionThresholdsMs {
  reminder1Ms: number;
  reminder2Ms: number;
  blockMs: number;
}

export interface DistractionScheduleMs {
  warningMs: number[];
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

/**
 * Converts saved distraction limits (or dev fast mode) into millisecond warning and block thresholds.
 */
export function getEffectiveDistractionScheduleMs(
  limits: DistractionLimits = DEFAULT_DISTRACTION_LIMITS,
  useDevFastThresholds = false,
): DistractionScheduleMs {
  if (useDevFastThresholds) {
    return {
      warningMs: [DEV_FAST_THRESHOLDS_MS.reminder1Ms, DEV_FAST_THRESHOLDS_MS.reminder2Ms],
      blockMs: DEV_FAST_THRESHOLDS_MS.blockMs,
    };
  }

  return {
    warningMs: limits.warningMinutes.map((minutes) => minutes * 60_000),
    blockMs: limits.blockMinutes * 60_000,
  };
}

export interface SessionRuleState {
  sessionId: string;
  sentWarningsMs?: number[];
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
  triggeredWarningMs: number | null;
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
    sentWarningsMs: [],
    reminder1Sent: false,
    reminder2Sent: false,
    blocked: false,
  };
}

function normalizeScheduleMs(
  thresholds: DistractionThresholdsMs | DistractionScheduleMs,
): DistractionScheduleMs {
  if ('warningMs' in thresholds) {
    return {
      warningMs: [...thresholds.warningMs].sort((a, b) => a - b),
      blockMs: thresholds.blockMs,
    };
  }
  return {
    warningMs: [thresholds.reminder1Ms, thresholds.reminder2Ms],
    blockMs: thresholds.blockMs,
  };
}

/**
 * Evaluates accumulated distraction time against configured warning (0-3) and block thresholds.
 * Returns which new warning or block action should fire and how long until the next threshold.
 */
export function evaluateDistractionThresholds(
  state: SessionRuleState,
  totalDistractionMs: number,
  thresholds: DistractionThresholdsMs | DistractionScheduleMs = DEFAULT_DISTRACTION_THRESHOLDS_MS,
): DistractionEvaluation {
  const safeMs = Math.max(0, totalDistractionMs);
  const schedule = normalizeScheduleMs(thresholds);

  const sentSet = new Set<number>(state.sentWarningsMs ?? []);
  if (state.sentWarningsMs === undefined) {
    if (state.reminder1Sent && schedule.warningMs[0] !== undefined) {
      sentSet.add(schedule.warningMs[0]);
    }
    if (state.reminder2Sent && schedule.warningMs[1] !== undefined) {
      sentSet.add(schedule.warningMs[1]);
    }
  }

  const reachedBlock = safeMs >= schedule.blockMs;
  const triggerBlock = !state.blocked && reachedBlock;

  let triggeredWarningMs: number | null = null;
  const reachedWarnings = schedule.warningMs.filter((ms) => safeMs >= ms);

  if (!triggerBlock) {
    const newReached = reachedWarnings.filter((ms) => !sentSet.has(ms));
    if (newReached.length > 0) {
      triggeredWarningMs = newReached[newReached.length - 1]!;
    }
  }

  for (const ms of reachedWarnings) {
    sentSet.add(ms);
  }

  const nextSentWarnings = schedule.warningMs.filter((ms) => sentSet.has(ms));
  const w0 = schedule.warningMs[0];
  const w1 = schedule.warningMs[1];

  const nextState: SessionRuleState = {
    sessionId: state.sessionId,
    sentWarningsMs: nextSentWarnings,
    reminder1Sent: state.reminder1Sent || (w0 !== undefined && sentSet.has(w0)),
    reminder2Sent: state.reminder2Sent || (w1 !== undefined && sentSet.has(w1)),
    blocked: state.blocked || reachedBlock,
  };

  let msUntilNextThreshold: number | null = null;
  if (!nextState.blocked) {
    const nextWarningMs = schedule.warningMs.find((ms) => !sentSet.has(ms));
    if (nextWarningMs !== undefined) {
      msUntilNextThreshold = Math.max(1, nextWarningMs - safeMs);
    } else {
      msUntilNextThreshold = Math.max(1, schedule.blockMs - safeMs);
    }
  }

  return {
    totalDistractionMs: safeMs,
    triggeredWarningMs,
    triggerReminder1: triggeredWarningMs !== null && triggeredWarningMs === w0,
    triggerReminder2: triggeredWarningMs !== null && triggeredWarningMs === w1,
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
