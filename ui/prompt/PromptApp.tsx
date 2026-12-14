import { ArrowLeft, Coffee, Target, Timer } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatDurationHMS } from '@/core/duration';
import { formatBackButtonLabel } from '@/core/navigation';
import { getEffectiveDistractionScheduleMs } from '@/core/rules';
import { requestHostPermissionsForDomains } from '@/storage/permissions';
import { SESSION_STORAGE_KEYS, STORAGE_KEYS } from '@/storage/types';
import {
  type RulePageContext,
  allowSiteWithDecision,
  loadRulePageContext,
  startBreakAndReturn,
  takeUserBack,
} from '@/ui/lib/rulePageActions';
import { Badge } from '@/ui/components/ui/badge';
import { Button } from '@/ui/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/ui/card';
import { Input } from '@/ui/components/ui/input';
import { Label } from '@/ui/components/ui/label';

export function PromptApp() {
  const [context, setContext] = useState<RulePageContext | null>(null);
  const [breakMinutes, setBreakMinutes] = useState('5');
  const [error, setError] = useState<string | null>(null);
  const [returnFallback, setReturnFallback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refreshContext = useCallback(async () => {
    const loaded = await loadRulePageContext();
    setContext(loaded);
    const maxWholeMinutes = Math.max(1, Math.floor(loaded.remainingAllowanceMs / 60_000));
    if (loaded.remainingAllowanceMs > 0 && maxWholeMinutes < 5) {
      setBreakMinutes(String(maxWholeMinutes));
    }
  }, []);

  useEffect(() => {
    void refreshContext();

    if (!chrome.storage?.onChanged) {
      return;
    }

    const sessionWatched = new Set<string>([
      SESSION_STORAGE_KEYS.TAB_RETURN_URLS,
      SESSION_STORAGE_KEYS.TAB_SAFE_URLS,
      SESSION_STORAGE_KEYS.LAST_SAFE_TARGET,
    ]);
    const localWatched = new Set<string>([
      STORAGE_KEYS.ACTIVE_SESSION,
      STORAGE_KEYS.SETTINGS,
      STORAGE_KEYS.ACTIVE_BREAK,
    ]);

    const listener = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
      const keys = Object.keys(changes);
      if (
        (areaName === 'session' && keys.some((k) => sessionWatched.has(k))) ||
        (areaName === 'local' && keys.some((k) => localWatched.has(k)))
      ) {
        void refreshContext();
      }
    };

    chrome.storage.onChanged.addListener(listener);
    return () => {
      chrome.storage.onChanged.removeListener(listener);
    };
  }, [refreshContext]);

  if (!context) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4 text-sm text-muted-foreground">
        Loading...
      </div>
    );
  }

  const {
    tabId,
    entry,
    returnTarget,
    session,
    remainingAllowanceMs,
    personalMessage,
    distractionLimits,
    hasToastHostPermission,
  } = context;
  const hasAllowance = remainingAllowanceMs > 0;
  const backButtonLabel = formatBackButtonLabel(returnTarget);
  const schedule = getEffectiveDistractionScheduleMs(
    distractionLimits,
    import.meta.env.VITE_DEV_FAST_THRESHOLDS === 'true',
  );
  const warningMins = schedule.warningMs.map((ms) => Math.round(ms / 60_000));
  const blockMinutes = Math.round(schedule.blockMs / 60_000);
  const distractionSummary =
    warningMins.length > 0
      ? `warnings at ${warningMins.join(', ')} min, block at ${blockMinutes} min`
      : `block at ${blockMinutes} min`;

  async function handleReturnToGoal() {
    setBusy(true);
    try {
      const result = await takeUserBack(tabId, entry);
      if (!result.returned && result.fallbackMessage) {
        setReturnFallback(result.fallbackMessage);
      }
    } finally {
      setBusy(false);
    }
  }

  if (!entry || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>No active prompt</CardTitle>
            <CardDescription>
              This focus check is no longer active. You can return to your previous page.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {returnTarget ? (
              <Button onClick={() => void handleReturnToGoal()} disabled={busy} className="w-full">
                <ArrowLeft className="h-4 w-4" />
                {backButtonLabel}
              </Button>
            ) : (
              <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-muted-foreground">
                Please switch back to your study tab manually, or close this tab.
              </p>
            )}
            {returnFallback && (
              <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-muted-foreground">
                {returnFallback}
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  async function handleStartBreak(event: React.FormEvent) {
    event.preventDefault();
    if (!entry) return;
    setError(null);

    const parsed = Number(breakMinutes);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError('Enter how many minutes you want for your break.');
      return;
    }

    setBusy(true);
    try {
      const ok = await startBreakAndReturn(tabId, entry, parsed);
      if (!ok) {
        setError('No break allowance remains today.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleChoice(decision: 'goal' | 'distraction') {
    if (!entry) return;
    const permissionRequest =
      decision === 'distraction' && !hasToastHostPermission
        ? requestHostPermissionsForDomains([entry.blockedDomain])
        : null;
    setBusy(true);
    try {
      if (permissionRequest) {
        await permissionRequest;
      }
      await allowSiteWithDecision(tabId, entry, decision);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <Card className="w-full max-w-lg border-slate-200 shadow-md">
        <CardHeader className="space-y-2">
          <div className="flex items-center justify-between">
            <Badge variant="outline">Focus Check</Badge>
            <span className="font-mono text-xs text-muted-foreground">{entry.domain}</span>
          </div>
          <CardTitle className="text-xl">What are you doing on {entry.domain}?</CardTitle>
          <CardDescription>
            Current goal: <span className="font-medium text-slate-900">{session.goal}</span>
          </CardDescription>
          {personalMessage && (
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-800">
              &ldquo;{personalMessage}&rdquo;
            </div>
          )}
        </CardHeader>

        <CardContent className="space-y-5">
          {session.status === 'paused' ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              Your session is paused. Resume in the popup to take a designated break. Unplanned
              visits still count toward your distraction clock.
            </div>
          ) : hasAllowance ? (
            <form
              onSubmit={handleStartBreak}
              className="space-y-3 rounded-lg border bg-slate-50 p-4"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-medium text-slate-900">
                  <Coffee className="h-4 w-4 text-sky-600" />
                  <span>Designated break</span>
                </div>
                <span className="text-xs text-muted-foreground">
                  {formatDurationHMS(remainingAllowanceMs)} left today
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                Pick break minutes. Requests longer than what remains are capped automatically.
              </p>
              <div className="flex items-end gap-2">
                <div className="w-28 space-y-1">
                  <Label htmlFor="break-minutes" className="text-xs">
                    Minutes
                  </Label>
                  <Input
                    id="break-minutes"
                    type="number"
                    min={1}
                    max={1440}
                    step={1}
                    value={breakMinutes}
                    onChange={(e) => {
                      setBreakMinutes(e.target.value);
                      if (error) setError(null);
                    }}
                  />
                </div>
                <Button type="submit" disabled={busy} className="flex-1">
                  Start break
                </Button>
              </div>
              {error && (
                <p role="alert" className="text-xs font-medium text-destructive">
                  {error}
                </p>
              )}
            </form>
          ) : (
            <div className="rounded-lg border border-dashed bg-slate-50 px-4 py-3 text-xs text-muted-foreground">
              Your daily break allowance is used up for today. Any unplanned time here counts toward
              your distraction clock.
            </div>
          )}

          <div className="space-y-2.5">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void handleChoice('goal')}
              className="h-auto w-full justify-start px-4 py-3 text-left"
            >
              <Target className="h-4 w-4 shrink-0 text-emerald-600" />
              <div>
                <div className="font-medium">This is for my goal</div>
                <div className="text-xs font-normal text-muted-foreground">
                  Trusted while you stay on this site. Counted as goal time.
                </div>
              </div>
            </Button>

            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void handleChoice('distraction')}
              className="h-auto w-full justify-start px-4 py-3 text-left"
            >
              <Timer className="h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <div className="font-medium">Not planned</div>
                <div className="text-xs font-normal text-muted-foreground">
                  Opens the site and runs the distraction clock ({distractionSummary}).
                </div>
              </div>
            </Button>

            {returnTarget && !returnFallback ? (
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => void handleReturnToGoal()}
                className="w-full"
              >
                <ArrowLeft className="h-4 w-4" />
                {backButtonLabel}
              </Button>
            ) : (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-center text-xs text-muted-foreground">
                {returnFallback ??
                  'No previous study tab or page was found. Please switch back to your study tab manually.'}
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
