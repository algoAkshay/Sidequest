import { Plus, ShieldBan, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { addBlockedDomain } from '@/core/domain';
import {
  MAX_DURATION_MINUTES,
  MIN_ALLOWANCE_MINUTES,
  formatDurationHMS,
  minutesToHoursAndMinutes,
  parseHoursAndMinutes,
} from '@/core/duration';
import { type LeisureUsage } from '@/core/leisure';
import { getLeisureUsage, getSettings, saveSettings, subscribeToStorageChanges } from '@/storage';
import { deleteAllData } from '@/storage/sessionLifecycle';
import { DEFAULT_SETTINGS, type Settings } from '@/storage/types';
import { Button } from '@/ui/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/ui/card';
import { Input } from '@/ui/components/ui/input';
import { Label } from '@/ui/components/ui/label';

export function OptionsApp() {
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [leisureUsage, setLeisureUsage] = useState<LeisureUsage | null>(null);

  const [siteInput, setSiteInput] = useState('');
  const [siteError, setSiteError] = useState<string | null>(null);
  const [siteFeedback, setSiteFeedback] = useState<string | null>(null);

  const [allowanceHours, setAllowanceHours] = useState('0');
  const [allowanceMinutes, setAllowanceMinutes] = useState('30');
  const [allowanceError, setAllowanceError] = useState<string | null>(null);
  const [allowanceFeedback, setAllowanceFeedback] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteFeedback, setDeleteFeedback] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    const [loadedSettings, loadedUsage] = await Promise.all([getSettings(), getLeisureUsage()]);
    setSettings(loadedSettings);
    setLeisureUsage(loadedUsage);
    const split = minutesToHoursAndMinutes(loadedSettings.dailyAllowanceMinutes);
    setAllowanceHours(String(split.hours));
    setAllowanceMinutes(String(split.minutes));
  }, []);

  useEffect(() => {
    let mounted = true;

    void (async () => {
      try {
        await loadData();
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    })();

    const unsubscribe = subscribeToStorageChanges(() => {
      void loadData();
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [loadData]);

  async function handleAddSite(event: React.FormEvent) {
    event.preventDefault();
    setSiteError(null);
    setSiteFeedback(null);

    const result = addBlockedDomain(siteInput, settings.blockedSites);
    if (!result.ok) {
      setSiteError(result.error);
      return;
    }

    const updated: Settings = {
      ...settings,
      blockedSites: result.domains,
    };

    await saveSettings(updated);
    setSettings(updated);
    setSiteInput('');
    setSiteFeedback(`Added ${result.domain}`);
  }

  async function handleRemoveSite(domainToRemove: string) {
    setSiteError(null);
    setSiteFeedback(null);

    const updated: Settings = {
      ...settings,
      blockedSites: settings.blockedSites.filter((domain) => domain !== domainToRemove),
    };

    await saveSettings(updated);
    setSettings(updated);
    setSiteFeedback(`Removed ${domainToRemove}`);
  }

  async function handleSaveAllowance(event: React.FormEvent) {
    event.preventDefault();
    setAllowanceError(null);
    setAllowanceFeedback(null);

    const parsed = parseHoursAndMinutes(allowanceHours, allowanceMinutes, {
      minMinutes: MIN_ALLOWANCE_MINUTES,
      maxMinutes: MAX_DURATION_MINUTES,
      label: 'Daily allowance',
    });

    if (!parsed.ok) {
      setAllowanceError(parsed.error);
      return;
    }

    const updated: Settings = {
      ...settings,
      dailyAllowanceMinutes: parsed.totalMinutes,
    };

    await saveSettings(updated);
    setSettings(updated);

    const normalized = minutesToHoursAndMinutes(parsed.totalMinutes);
    setAllowanceHours(String(normalized.hours));
    setAllowanceMinutes(String(normalized.minutes));
    setAllowanceFeedback(
      `Saved (${normalized.hours}h ${normalized.minutes}m / ${parsed.totalMinutes} min per day)`,
    );
  }

  async function handleDeleteAllData() {
    setDeleting(true);
    try {
      await deleteAllData();
      setConfirmDelete(false);
      setSiteInput('');
      setSiteError(null);
      setSiteFeedback(null);
      setAllowanceError(null);
      setAllowanceFeedback(null);
      await loadData();
      setDeleteFeedback('All data cleared from storage, history, and alarms.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8">
      <div className="mx-auto max-w-2xl space-y-6">
        <header className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Digital Discipline Settings
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage distracting sites and your daily break allowance. All data stays in your browser.
          </p>
        </header>

        {loading ? (
          <Card>
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              Loading settings...
            </CardContent>
          </Card>
        ) : (
          <>
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <ShieldBan className="h-5 w-5 text-slate-700" />
                  Blocked Sites
                </CardTitle>
                <CardDescription>
                  Paste any URL or domain (for example,{' '}
                  <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">
                    https://www.youtube.com/watch?v=1
                  </code>
                  ). Subdomains like <code className="text-xs">m.youtube.com</code> are matched
                  automatically when <code className="text-xs">youtube.com</code> is blocked.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={handleAddSite} className="flex flex-col gap-2 sm:flex-row">
                  <div className="flex-1 space-y-1">
                    <Label htmlFor="blocked-site-input" className="sr-only">
                      Website domain or URL
                    </Label>
                    <Input
                      id="blocked-site-input"
                      type="text"
                      placeholder="youtube.com or https://www.youtube.com/watch?v=1"
                      value={siteInput}
                      onChange={(e) => {
                        setSiteInput(e.target.value);
                        if (siteError) setSiteError(null);
                        if (siteFeedback) setSiteFeedback(null);
                      }}
                    />
                  </div>
                  <Button type="submit">
                    <Plus className="h-4 w-4" />
                    Add site
                  </Button>
                </form>

                {siteError && (
                  <p role="alert" className="text-xs font-medium text-destructive">
                    {siteError}
                  </p>
                )}

                {!siteError && siteFeedback && (
                  <p className="text-xs font-medium text-emerald-700">{siteFeedback}</p>
                )}

                {settings.blockedSites.length === 0 ? (
                  <div className="rounded-lg border border-dashed bg-slate-50/60 px-4 py-6 text-center text-sm text-muted-foreground">
                    No blocked sites yet. Add distracting domains above.
                  </div>
                ) : (
                  <ul className="divide-y rounded-lg border bg-white">
                    {settings.blockedSites.map((domain) => (
                      <li
                        key={domain}
                        className="flex items-center justify-between px-3.5 py-2.5 text-sm"
                      >
                        <span className="font-medium text-slate-800">{domain}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => void handleRemoveSite(domain)}
                          aria-label={`Remove ${domain}`}
                          className="h-8 text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="h-4 w-4" />
                          Remove
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Daily Leisure Allowance</CardTitle>
                <CardDescription>
                  Total break time allowed per calendar day (0 to 24 hours). Resets automatically at
                  local midnight.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={handleSaveAllowance} className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 sm:max-w-xs">
                    <div className="space-y-1.5">
                      <Label htmlFor="allowance-hours">Hours</Label>
                      <Input
                        id="allowance-hours"
                        type="number"
                        min={0}
                        max={24}
                        step={1}
                        value={allowanceHours}
                        onChange={(e) => {
                          setAllowanceHours(e.target.value);
                          if (allowanceError) setAllowanceError(null);
                          if (allowanceFeedback) setAllowanceFeedback(null);
                        }}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="allowance-minutes">Minutes</Label>
                      <Input
                        id="allowance-minutes"
                        type="number"
                        min={0}
                        max={1440}
                        step={1}
                        value={allowanceMinutes}
                        onChange={(e) => {
                          setAllowanceMinutes(e.target.value);
                          if (allowanceError) setAllowanceError(null);
                          if (allowanceFeedback) setAllowanceFeedback(null);
                        }}
                      />
                    </div>
                  </div>

                  {allowanceError && (
                    <p role="alert" className="text-xs font-medium text-destructive">
                      {allowanceError}
                    </p>
                  )}

                  {!allowanceError && allowanceFeedback && (
                    <p className="text-xs font-medium text-emerald-700">{allowanceFeedback}</p>
                  )}

                  <Button type="submit">Save allowance</Button>
                </form>

                {leisureUsage && (
                  <p className="border-t pt-3 text-xs text-muted-foreground">
                    Used today ({leisureUsage.date}):{' '}
                    <span className="font-mono font-medium text-slate-700">
                      {formatDurationHMS(leisureUsage.usedMs)}
                    </span>
                  </p>
                )}
              </CardContent>
            </Card>

            <Card className="border-red-200">
              <CardHeader>
                <CardTitle className="text-lg text-destructive">Delete All Data</CardTitle>
                <CardDescription>
                  Permanently clears blocked sites, allowance, active sessions, history, XP, streak,
                  and scheduled alarms.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {!confirmDelete ? (
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={() => {
                      setConfirmDelete(true);
                      setDeleteFeedback(null);
                    }}
                  >
                    Delete all data
                  </Button>
                ) : (
                  <div className="space-y-3 rounded-lg border border-red-200 bg-red-50 p-3">
                    <p className="text-xs font-medium text-red-900">
                      Are you sure? This action cannot be undone.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={deleting}
                        onClick={() => void handleDeleteAllData()}
                      >
                        Yes, delete everything
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={deleting}
                        onClick={() => setConfirmDelete(false)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}

                {deleteFeedback && (
                  <p className="text-xs font-medium text-emerald-700">{deleteFeedback}</p>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
