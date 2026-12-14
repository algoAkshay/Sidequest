import { ArrowLeft, Coffee, ShieldAlert, Target } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatDurationHMS } from '@/core/duration';
import { formatBackButtonLabel } from '@/core/navigation';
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

export function BlockApp() {
  const [context, setContext] = useState<RulePageContext | null>(null);
  const [breakMinutes, setBreakMinutes] = useState('5');
  const [reason, setReason] = useState('');
  const [breakError, setBreakError] = useState<string | null>(null);
  const [reasonError, setReasonError] = useState<string | null>(null);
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

  const { tabId, entry, returnTarget, session, remainingAllowanceMs, personalMessage } = context;
  const hasAllowance = remainingAllowanceMs > 0;
  const backButtonLabel = formatBackButtonLabel(returnTarget);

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
            <CardTitle>Block lifted</CardTitle>
            <CardDescription>Your focus session has ended.</CardDescription>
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

  async function handleBreakSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!entry) return;
    setBreakError(null);

    const parsed = Number(breakMinutes);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setBreakError('Enter how many minutes you want for your break.');
      return;
    }

    setBusy(true);
    try {
      const ok = await startBreakAndReturn(tabId, entry, parsed);
      if (!ok) {
        setBreakError('No break allowance remains today.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleGoalOverride(event: React.FormEvent) {
    event.preventDefault();
    if (!entry) return;
    setReasonError(null);

    if (!reason.trim()) {
      setReasonError('Type a brief reason why this site is needed for your goal.');
      return;
    }

    setBusy(true);
    try {
      await allowSiteWithDecision(tabId, entry, 'goal', { logOverrideEvent: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <Card className="w-full max-w-lg border-red-200 shadow-md">
        <CardHeader className="space-y-2">
          <div className="flex items-center justify-between">
            <Badge variant="destructive" className="gap-1">
              <ShieldAlert className="h-3.5 w-3.5" />
              Blocked for this session
            </Badge>
            <span className="font-mono text-xs text-muted-foreground">{entry.domain}</span>
          </div>
          <CardTitle className="text-xl">Return to your goal</CardTitle>
          <CardDescription>
            Distracting sites are blocked until your session ends. Your goal:{' '}
            <span className="font-medium text-slate-900">{session.goal}</span>
          </CardDescription>
          {personalMessage && (
            <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-800">
              &ldquo;{personalMessage}&rdquo;
            </div>
          )}
        </CardHeader>

        <CardContent className="space-y-5">
          {returnTarget && !returnFallback ? (
            <Button
              type="button"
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

          {session.status === 'paused' ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              Your session is paused. Resume in the popup to take a designated break.
            </div>
          ) : hasAllowance ? (
            <form
              onSubmit={handleBreakSubmit}
              className="space-y-3 rounded-lg border bg-slate-50 p-4"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
                  <Coffee className="h-4 w-4 text-sky-600" />
                  <span>Take a designated break</span>
                </div>
                <span className="text-xs text-muted-foreground">
                  {formatDurationHMS(remainingAllowanceMs)} left today
                </span>
              </div>
              <div className="flex items-end gap-2">
                <div className="w-28 space-y-1">
                  <Label htmlFor="block-break-minutes" className="text-xs">
                    Minutes
                  </Label>
                  <Input
                    id="block-break-minutes"
                    type="number"
                    min={1}
                    max={1440}
                    step={1}
                    value={breakMinutes}
                    onChange={(e) => {
                      setBreakMinutes(e.target.value);
                      if (breakError) setBreakError(null);
                    }}
                  />
                </div>
                <Button type="submit" variant="secondary" disabled={busy} className="flex-1">
                  Start break
                </Button>
              </div>
              {breakError && (
                <p role="alert" className="text-xs font-medium text-destructive">
                  {breakError}
                </p>
              )}
            </form>
          ) : (
            <div className="rounded-lg border border-dashed bg-slate-50 px-4 py-3 text-xs text-muted-foreground">
              Daily break allowance is exhausted for today.
            </div>
          )}

          <form onSubmit={handleGoalOverride} className="space-y-3 rounded-lg border bg-white p-4">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-900">
              <Target className="h-4 w-4 text-emerald-600" />
              <span>Open for my goal</span>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="override-reason" className="text-xs text-muted-foreground">
                Why do you need {entry.domain} for your goal right now?
              </Label>
              <Input
                id="override-reason"
                type="text"
                placeholder="e.g. Watching lecture tutorial for section 4"
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  if (reasonError) setReasonError(null);
                }}
              />
            </div>
            {reasonError && (
              <p role="alert" className="text-xs font-medium text-destructive">
                {reasonError}
              </p>
            )}
            <Button type="submit" variant="outline" disabled={busy} className="w-full">
              Continue for my goal
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
