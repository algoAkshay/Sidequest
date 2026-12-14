import { ArrowLeft, Coffee, Target, Timer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatDurationHMS } from '@/core/duration';
import { getEffectiveDistractionScheduleMs } from '@/core/rules';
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
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void loadRulePageContext().then((loaded) => {
      setContext(loaded);
      const maxWholeMinutes = Math.max(1, Math.floor(loaded.remainingAllowanceMs / 60_000));
      if (loaded.remainingAllowanceMs > 0 && maxWholeMinutes < 5) {
        setBreakMinutes(String(maxWholeMinutes));
      }
    });
  }, []);

  if (!context) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4 text-sm text-muted-foreground">
        Loading...
      </div>
    );
  }

  const { tabId, entry, session, remainingAllowanceMs, personalMessage, distractionLimits } =
    context;
  const hasAllowance = remainingAllowanceMs > 0;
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
          <CardContent>
            <Button onClick={() => void takeUserBack(tabId, entry)} className="w-full">
              <ArrowLeft className="h-4 w-4" />
              Take me back
            </Button>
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
    setBusy(true);
    try {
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

            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => void takeUserBack(tabId, entry)}
              className="w-full"
            >
              <ArrowLeft className="h-4 w-4" />
              Take me back
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
