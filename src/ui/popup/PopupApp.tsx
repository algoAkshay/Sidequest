import { BarChart3, Coffee, Pause, Play, Settings as SettingsIcon, Square } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_SESSION_MINUTES,
  MAX_DURATION_MINUTES,
  MIN_SESSION_MINUTES,
  formatDurationHMS,
  minutesToHoursAndMinutes,
  parseHoursAndMinutes,
} from '@/core/duration';
import { type GoalItem, findOrCreateGoal } from '@/core/goals';
import { getRemainingAllowanceMs } from '@/core/leisure';
import { type ActiveBreak, getBreakRemainingMs, isBreakExpired } from '@/core/rules';
import {
  type ActiveSession,
  getRemainingMs,
  isSessionExpired,
  validateEarlyEndReason,
  validateGoal,
} from '@/core/session';
import {
  getActiveBreak,
  getActiveSession,
  getActiveWarningNotice,
  getGoals,
  getLeisureUsage,
  getSessionRuleState,
  getSettings,
  hasAcceptedConsent,
  saveGoals,
  subscribeToStorageChanges,
} from '@/storage';
import type { ActiveWarningNotice } from '@/storage/types';
import {
  checkExpiredSession,
  endBreak,
  endSession,
  pauseActiveSession,
  resumeActiveSession,
  startNewSession,
} from '@/storage/sessionLifecycle';
import { Badge } from '@/ui/components/ui/badge';
import { Button } from '@/ui/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/ui/card';
import { Input } from '@/ui/components/ui/input';
import { Label } from '@/ui/components/ui/label';

export function PopupApp() {
  const defaultLength = minutesToHoursAndMinutes(DEFAULT_SESSION_MINUTES);

  const [loading, setLoading] = useState(true);
  const [consentAccepted, setConsentAccepted] = useState(true);
  const [busy, setBusy] = useState(false);
  const [activeSession, setActiveSession] = useState<ActiveSession | null>(null);
  const [activeBreak, setActiveBreak] = useState<ActiveBreak | null>(null);
  const [activeWarning, setActiveWarning] = useState<ActiveWarningNotice | null>(null);
  const [isSessionBlocked, setIsSessionBlocked] = useState(false);
  const [confirmEarlyEnd, setConfirmEarlyEnd] = useState(false);
  const [earlyEndReason, setEarlyEndReason] = useState('');
  const [savedGoals, setSavedGoals] = useState<GoalItem[]>([]);
  const [selectedGoalId, setSelectedGoalId] = useState<string>('');
  const [blockedCount, setBlockedCount] = useState(0);
  const [remainingAllowanceMs, setRemainingAllowanceMs] = useState(0);

  const [goalInput, setGoalInput] = useState('');
  const [hoursInput, setHoursInput] = useState(String(defaultLength.hours));
  const [minutesInput, setMinutesInput] = useState(String(defaultLength.minutes));

  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const expiringRef = useRef(false);

  const syncFromStorage = useCallback(async () => {
    const expired = await checkExpiredSession();
    const currentNow = Date.now();

    let loadedBreak = await getActiveBreak();
    if (loadedBreak && isBreakExpired(loadedBreak, currentNow)) {
      await endBreak({ now: currentNow });
      loadedBreak = null;
    }

    const [session, settings, usage, goals, ruleState, warningNotice, accepted] = await Promise.all(
      [
        getActiveSession(),
        getSettings(),
        getLeisureUsage(currentNow),
        getGoals(),
        getSessionRuleState(),
        getActiveWarningNotice(),
        hasAcceptedConsent(),
      ],
    );

    setConsentAccepted(accepted);
    setNow(currentNow);
    setActiveSession(session);
    setActiveBreak(loadedBreak);
    setActiveWarning(
      session && warningNotice && warningNotice.sessionId === session.id ? warningNotice : null,
    );
    setIsSessionBlocked(
      Boolean(session && ruleState && ruleState.sessionId === session.id && ruleState.blocked),
    );
    if (!session) {
      setConfirmEarlyEnd(false);
      setEarlyEndReason('');
    }
    setSavedGoals(goals);
    setBlockedCount(settings.blockedSites.length);
    setRemainingAllowanceMs(
      getRemainingAllowanceMs(settings.dailyAllowanceMinutes, usage, currentNow),
    );

    if (session) {
      const split = minutesToHoursAndMinutes(session.plannedMinutes);
      setGoalInput(session.goal);
      setSelectedGoalId(session.goalId ?? '');
      setHoursInput(String(split.hours));
      setMinutesInput(String(split.minutes));
    } else if (expired?.completed) {
      setStatusMessage(`Completed: "${expired.goal}"`);
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    void (async () => {
      try {
        await syncFromStorage();
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    })();

    const unsubscribe = subscribeToStorageChanges(() => {
      void syncFromStorage();
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [syncFromStorage]);

  useEffect(() => {
    const needsTick = activeSession?.status === 'running' || activeBreak !== null;
    if (!needsTick) {
      return;
    }

    const intervalId = window.setInterval(() => {
      const tickNow = Date.now();
      setNow(tickNow);

      const sessionExpired = activeSession ? isSessionExpired(activeSession, tickNow) : false;
      const breakExpired = activeBreak ? isBreakExpired(activeBreak, tickNow) : false;

      if ((sessionExpired || breakExpired) && !expiringRef.current) {
        expiringRef.current = true;
        void (async () => {
          if (breakExpired) {
            await endBreak({ now: tickNow });
          }
          if (sessionExpired) {
            const finished = await checkExpiredSession(tickNow);
            if (finished?.completed) {
              setStatusMessage(`Completed: "${finished.goal}"`);
            }
          }
          await syncFromStorage();
        })().finally(() => {
          expiringRef.current = false;
        });
      }
    }, 250);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [activeSession, activeBreak, syncFromStorage]);

  const isLocked = activeSession !== null;

  const previewDuration = parseHoursAndMinutes(hoursInput, minutesInput, {
    minMinutes: MIN_SESSION_MINUTES,
    maxMinutes: MAX_DURATION_MINUTES,
    label: 'Session length',
  });

  const remainingMs = activeSession
    ? getRemainingMs(activeSession, now)
    : previewDuration.ok
      ? previewDuration.totalMinutes * 60_000
      : 0;

  async function handleStart(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setStatusMessage(null);

    if (!consentAccepted) {
      setError('Review and agree to the privacy notice before starting a session.');
      return;
    }

    const goalResult = validateGoal(goalInput);
    if (!goalResult.ok) {
      setError(goalResult.error);
      return;
    }

    const lengthResult = parseHoursAndMinutes(hoursInput, minutesInput, {
      minMinutes: MIN_SESSION_MINUTES,
      maxMinutes: MAX_DURATION_MINUTES,
      label: 'Session length',
    });
    if (!lengthResult.ok) {
      setError(lengthResult.error);
      return;
    }

    setBusy(true);
    try {
      const picked = selectedGoalId
        ? savedGoals.find((item) => item.id === selectedGoalId)
        : undefined;

      let resolvedGoalId: string;
      let resolvedGoalName: string;

      if (picked && picked.name === goalResult.goal) {
        resolvedGoalId = picked.id;
        resolvedGoalName = picked.name;
      } else {
        const ensured = findOrCreateGoal(
          goalResult.goal,
          savedGoals,
          () => crypto.randomUUID(),
          Date.now(),
        );
        if (!ensured.ok) {
          setError(ensured.error);
          return;
        }
        if (ensured.created) {
          await saveGoals(ensured.goals);
          setSavedGoals(ensured.goals);
        }
        resolvedGoalId = ensured.goal.id;
        resolvedGoalName = ensured.goal.name;
      }

      const started = await startNewSession(
        resolvedGoalName,
        lengthResult.totalMinutes,
        Date.now(),
        resolvedGoalId,
      );
      setNow(Date.now());
      setActiveSession(started);
      const split = minutesToHoursAndMinutes(started.plannedMinutes);
      setGoalInput(started.goal);
      setSelectedGoalId(started.goalId ?? '');
      setHoursInput(String(split.hours));
      setMinutesInput(String(split.minutes));
    } finally {
      setBusy(false);
    }
  }

  async function handlePause() {
    setError(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const result = await pauseActiveSession();
      setNow(Date.now());
      setActiveSession(result.session);
      setActiveBreak(null);
      if (result.finished?.completed) {
        setStatusMessage(`Completed: "${result.finished.goal}"`);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleResume() {
    setError(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const resumed = await resumeActiveSession();
      setNow(Date.now());
      setActiveSession(resumed);
    } finally {
      setBusy(false);
    }
  }

  async function handleEnd() {
    setError(null);

    if (isSessionBlocked && !confirmEarlyEnd) {
      setConfirmEarlyEnd(true);
      return;
    }

    let validatedReason: string | undefined;
    if (isSessionBlocked) {
      const check = validateEarlyEndReason(earlyEndReason);
      if (!check.ok) {
        setError(check.error);
        return;
      }
      validatedReason = check.reason;
    }

    setBusy(true);
    try {
      const finished = await endSession({
        completed: false,
        ...(validatedReason ? { earlyEndReason: validatedReason } : {}),
      });
      setActiveSession(null);
      setActiveBreak(null);
      setIsSessionBlocked(false);
      setConfirmEarlyEnd(false);
      setEarlyEndReason('');
      if (finished) {
        setStatusMessage(`Ended early: "${finished.goal}"`);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleEndBreak() {
    setError(null);
    setBusy(true);
    try {
      await endBreak();
      setActiveBreak(null);
      await syncFromStorage();
    } finally {
      setBusy(false);
    }
  }

  function handleOpenOptions() {
    void chrome.runtime.openOptionsPage();
  }

  function handleOpenReport() {
    void chrome.tabs.create({ url: chrome.runtime.getURL('/report.html') });
  }

  function handleOpenConsent() {
    void chrome.tabs.create({ url: chrome.runtime.getURL('/consent.html') });
  }

  return (
    <div className="w-[360px] bg-slate-50 p-3">
      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <CardTitle className="text-base font-semibold">Sidequest</CardTitle>
              {activeSession ? (
                <Badge variant={activeSession.status === 'running' ? 'default' : 'secondary'}>
                  {activeSession.status === 'running' ? 'Focusing' : 'Paused'}
                </Badge>
              ) : (
                <Badge variant="outline">Ready</Badge>
              )}
            </div>
            <p className="mt-0.5 text-[11px] text-muted-foreground">Stay on your main quest</p>
          </div>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleOpenReport}
              className="h-8 px-2 text-xs text-muted-foreground"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              Report
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleOpenOptions}
              className="h-8 px-2 text-xs text-muted-foreground"
            >
              <SettingsIcon className="h-3.5 w-3.5" />
              Options
            </Button>
          </div>
        </CardHeader>

        <CardContent>
          {loading ? (
            <div className="py-8 text-center text-sm text-muted-foreground">Loading...</div>
          ) : !consentAccepted ? (
            <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
              <p className="text-sm font-semibold">Privacy &amp; consent required</p>
              <p className="leading-relaxed text-amber-900">
                Before Sidequest tracks active-session domains or starts focus/schedule timers,
                please review what is stored locally on your device and click{' '}
                <strong>I agree</strong>.
              </p>
              <Button type="button" onClick={handleOpenConsent} className="w-full">
                Review &amp; Agree
              </Button>
            </div>
          ) : (
            <form onSubmit={handleStart} className="space-y-4">
              <div className="rounded-lg border bg-slate-50 px-4 py-3 text-center">
                <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Time Left
                </p>
                <p
                  className="mt-1 font-mono text-3xl font-semibold tabular-nums tracking-tight text-slate-900"
                  aria-live="off"
                >
                  {formatDurationHMS(remainingMs)}
                </p>
              </div>

              {activeWarning && !isSessionBlocked && (
                <div
                  role="status"
                  className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950"
                >
                  <p className="font-medium">
                    {activeWarning.warningMinutes}{' '}
                    {activeWarning.warningMinutes === 1 ? 'minute' : 'minutes'} on distracting sites
                  </p>
                  <p className="text-amber-800">
                    Listed sites will be blocked at {activeWarning.blockMinutes} minutes.
                    {!activeWarning.notificationDelivered &&
                      ' Desktop notifications appear disabled in Chrome or Windows.'}
                  </p>
                </div>
              )}

              {activeBreak && (
                <div className="flex items-center justify-between rounded-lg border border-sky-200 bg-sky-50 px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <Coffee className="h-4 w-4 text-sky-700" />
                    <div>
                      <p className="text-xs font-medium text-sky-950">Break active</p>
                      <p className="font-mono text-sm font-semibold tabular-nums text-sky-800">
                        {formatDurationHMS(getBreakRemainingMs(activeBreak, now))}
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void handleEndBreak()}
                  >
                    End break
                  </Button>
                </div>
              )}

              {!isLocked && savedGoals.length > 0 && (
                <div className="space-y-1.5">
                  <Label htmlFor="saved-goal-select">Saved goal</Label>
                  <select
                    id="saved-goal-select"
                    value={selectedGoalId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setSelectedGoalId(id);
                      const found = savedGoals.find((g) => g.id === id);
                      if (found) {
                        setGoalInput(found.name);
                      } else {
                        setGoalInput('');
                      }
                      if (error) setError(null);
                    }}
                    className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <option value="">Create new goal...</option>
                    {savedGoals.map((goal) => (
                      <option key={goal.id} value={goal.id}>
                        {goal.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="session-goal">Goal</Label>
                <Input
                  id="session-goal"
                  type="text"
                  placeholder="What are you working on?"
                  value={goalInput}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setGoalInput(nextVal);
                    const exactMatch = savedGoals.find(
                      (g) => g.name.toLowerCase() === nextVal.trim().toLowerCase(),
                    );
                    setSelectedGoalId(exactMatch ? exactMatch.id : '');
                    if (error) setError(null);
                  }}
                  readOnly={isLocked}
                  disabled={isLocked}
                />
              </div>

              <div className="space-y-1.5">
                <Label>Session length (max 24h)</Label>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="session-hours" className="text-xs text-muted-foreground">
                      Hours
                    </Label>
                    <Input
                      id="session-hours"
                      type="number"
                      min={0}
                      max={24}
                      step={1}
                      value={hoursInput}
                      onChange={(e) => {
                        setHoursInput(e.target.value);
                        if (error) setError(null);
                      }}
                      readOnly={isLocked}
                      disabled={isLocked}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="session-minutes" className="text-xs text-muted-foreground">
                      Minutes
                    </Label>
                    <Input
                      id="session-minutes"
                      type="number"
                      min={0}
                      max={1440}
                      step={1}
                      value={minutesInput}
                      onChange={(e) => {
                        setMinutesInput(e.target.value);
                        if (error) setError(null);
                      }}
                      readOnly={isLocked}
                      disabled={isLocked}
                    />
                  </div>
                </div>
              </div>

              {error && (
                <p role="alert" className="text-xs font-medium text-destructive">
                  {error}
                </p>
              )}

              {!error && statusMessage && (
                <p className="text-xs font-medium text-emerald-700">{statusMessage}</p>
              )}

              {!activeSession ? (
                <Button type="submit" className="w-full" disabled={busy}>
                  <Play className="h-4 w-4" />
                  Start Focus Session
                </Button>
              ) : confirmEarlyEnd ? (
                <div className="space-y-2.5 rounded-lg border border-red-200 bg-red-50 p-3">
                  <Label htmlFor="early-end-reason" className="text-xs font-medium text-red-950">
                    This session was blocked. Enter a reason to end it early:
                  </Label>
                  <Input
                    id="early-end-reason"
                    type="text"
                    placeholder="e.g. Urgent interruption"
                    value={earlyEndReason}
                    onChange={(e) => {
                      setEarlyEndReason(e.target.value);
                      if (error) setError(null);
                    }}
                    className="bg-white"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={busy}
                      onClick={() => void handleEnd()}
                    >
                      Confirm End
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        setConfirmEarlyEnd(false);
                        setEarlyEndReason('');
                        setError(null);
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {activeSession.status === 'running' ? (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => void handlePause()}
                      disabled={busy}
                    >
                      <Pause className="h-4 w-4" />
                      Pause
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="default"
                      onClick={() => void handleResume()}
                      disabled={busy}
                    >
                      <Play className="h-4 w-4" />
                      Resume
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={() => void handleEnd()}
                    disabled={busy}
                  >
                    <Square className="h-4 w-4" />
                    End
                  </Button>
                </div>
              )}

              <div className="flex items-center justify-between border-t pt-2.5 text-xs text-muted-foreground">
                {blockedCount === 0 && !activeSession ? (
                  <button
                    type="button"
                    onClick={handleOpenOptions}
                    className="text-left underline underline-offset-2 hover:text-foreground"
                  >
                    0 blocked sites — add presets
                  </button>
                ) : (
                  <span>
                    {blockedCount} blocked {blockedCount === 1 ? 'site' : 'sites'}
                  </span>
                )}
                <span>Break left: {formatDurationHMS(remainingAllowanceMs)}</span>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
