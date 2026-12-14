import { describe, expect, it } from 'vitest';
import {
  createSession,
  finishSession,
  getRemainingMs,
  isSessionExpired,
  pauseSession,
  resumeSession,
  validateEarlyEndReason,
  validateGoal,
} from './session';

describe('validateGoal', () => {
  it('requires a non-empty goal and trims whitespace', () => {
    expect(validateGoal('')).toEqual({
      ok: false,
      error: 'Enter a goal before starting your focus session.',
    });
    expect(validateGoal('   \t\n ')).toEqual({
      ok: false,
      error: 'Enter a goal before starting your focus session.',
    });
    expect(validateGoal('  Finish chapter 3  ')).toEqual({
      ok: true,
      goal: 'Finish chapter 3',
    });
  });
});

describe('session timing, pause, resume, and expiry', () => {
  const t0 = 1_700_000_000_000;

  it('computes remaining time from timestamps while running', () => {
    const session = createSession({
      id: 's1',
      goal: 'Write spec tests',
      plannedMinutes: 25,
      now: t0,
    });

    expect(getRemainingMs(session, t0)).toBe(25 * 60_000);
    expect(getRemainingMs(session, t0 + 10 * 60_000)).toBe(15 * 60_000);
    expect(isSessionExpired(session, t0 + 24 * 60_000)).toBe(false);
    expect(isSessionExpired(session, t0 + 25 * 60_000)).toBe(true);
    expect(getRemainingMs(session, t0 + 30 * 60_000)).toBe(0);
  });

  it('freezes remaining time when paused and shifts endTime on resume', () => {
    const started = createSession({
      id: 's2',
      goal: 'Study algorithms',
      plannedMinutes: 30,
      now: t0,
    });

    // Advance 10 minutes, then pause -> 20 minutes left
    const pausedAt = t0 + 10 * 60_000;
    const paused = pauseSession(started, pausedAt);

    expect(paused.status).toBe('paused');
    expect(paused.endTime).toBeNull();
    expect(getRemainingMs(paused, pausedAt)).toBe(20 * 60_000);

    // Even 2 hours later while paused, remaining time stays frozen at 20 minutes
    const twoHoursLater = pausedAt + 120 * 60_000;
    expect(getRemainingMs(paused, twoHoursLater)).toBe(20 * 60_000);
    expect(isSessionExpired(paused, twoHoursLater)).toBe(false);

    // Resume at twoHoursLater -> new endTime is twoHoursLater + 20 minutes
    const resumed = resumeSession(paused, twoHoursLater);
    expect(resumed.status).toBe('running');
    expect(resumed.endTime).toBe(twoHoursLater + 20 * 60_000);
    expect(getRemainingMs(resumed, twoHoursLater + 5 * 60_000)).toBe(15 * 60_000);
    expect(isSessionExpired(resumed, twoHoursLater + 20 * 60_000)).toBe(true);
  });

  it('supports multiple pause and resume cycles accurately', () => {
    let session = createSession({
      id: 's3',
      goal: 'Deep work',
      plannedMinutes: 60,
      now: t0,
    });

    // Run 15m -> 45m left
    session = pauseSession(session, t0 + 15 * 60_000);
    expect(getRemainingMs(session, t0 + 20 * 60_000)).toBe(45 * 60_000);

    // Resume at +25m, run 10m to +35m -> 35m left
    session = resumeSession(session, t0 + 25 * 60_000);
    session = pauseSession(session, t0 + 35 * 60_000);
    expect(getRemainingMs(session, t0 + 99 * 60_000)).toBe(35 * 60_000);

    // Resume at +100m, expires at +135m
    session = resumeSession(session, t0 + 100 * 60_000);
    expect(isSessionExpired(session, t0 + 134 * 60_000)).toBe(false);
    expect(isSessionExpired(session, t0 + 135 * 60_000)).toBe(true);
  });

  it('supports 12-hour and 24-hour sessions and rejects over 24 hours', () => {
    const twelveHour = createSession({
      id: 's12',
      goal: '12h marathon',
      plannedMinutes: 12 * 60,
      now: t0,
    });
    expect(getRemainingMs(twelveHour, t0)).toBe(12 * 60 * 60_000);

    const twentyFourHour = createSession({
      id: 's24',
      goal: '24h limit',
      plannedMinutes: 24 * 60,
      now: t0,
    });
    expect(getRemainingMs(twentyFourHour, t0)).toBe(24 * 60 * 60_000);
    expect(isSessionExpired(twentyFourHour, t0 + 24 * 60 * 60_000)).toBe(true);

    expect(() =>
      createSession({
        id: 's-over',
        goal: 'Too long',
        plannedMinutes: 24 * 60 + 1,
        now: t0,
      }),
    ).toThrow();
  });

  it('builds finished session records with completed true on expiry and false on early end', () => {
    const session = createSession({
      id: 's4',
      goal: 'Read paper',
      plannedMinutes: 25,
      now: t0,
    });

    const earlyEnd = finishSession(session, t0 + 10 * 60_000);
    expect(earlyEnd).toEqual({
      id: 's4',
      goal: 'Read paper',
      plannedMinutes: 25,
      start: t0,
      end: t0 + 10 * 60_000,
      completed: false,
    });

    // If detected late (e.g. browser reopened 1 hour after endTime), end is capped at scheduled endTime
    const lateExpiry = finishSession(session, t0 + 85 * 60_000);
    expect(lateExpiry).toEqual({
      id: 's4',
      goal: 'Read paper',
      plannedMinutes: 25,
      start: t0,
      end: t0 + 25 * 60_000,
      completed: true,
    });

    // Ending while paused marks completed: false
    const paused = pauseSession(session, t0 + 5 * 60_000);
    const endedWhilePaused = finishSession(paused, t0 + 40 * 60_000, false, '  Urgent call  ');
    expect(endedWhilePaused).toEqual({
      id: 's4',
      goal: 'Read paper',
      plannedMinutes: 25,
      start: t0,
      end: t0 + 40 * 60_000,
      completed: false,
      earlyEndReason: 'Urgent call',
    });

    expect(validateEarlyEndReason('   ').ok).toBe(false);
    expect(validateEarlyEndReason('  Done early  ')).toEqual({ ok: true, reason: 'Done early' });
  });
});
