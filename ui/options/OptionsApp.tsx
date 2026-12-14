import {
  CalendarClock,
  Check,
  Clock,
  MessageSquare,
  Pencil,
  Plus,
  ShieldAlert,
  ShieldBan,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { addBlockedDomain } from '@/core/domain';
import {
  DEFAULT_SESSION_MINUTES,
  MAX_DURATION_MINUTES,
  MIN_ALLOWANCE_MINUTES,
  MIN_SESSION_MINUTES,
  formatDurationHMS,
  minutesToHoursAndMinutes,
  parseHoursAndMinutes,
} from '@/core/duration';
import { type GoalItem, addGoal, deleteGoal, findOrCreateGoal, renameGoal } from '@/core/goals';
import { type LeisureUsage } from '@/core/leisure';
import {
  DAY_LABELS,
  type DayOfWeek,
  type ScheduleItem,
  formatMinutesAsTime,
  parseTimeString,
  validateScheduleCandidate,
} from '@/core/schedules';
import {
  DISTRACTION_PRESETS,
  type DistractionPresetId,
  MAX_DISTRACTION_WARNINGS,
  MAX_IDLE_TIMEOUT_MINUTES,
  MAX_PERSONAL_MESSAGE_LENGTH,
  MIN_IDLE_TIMEOUT_MINUTES,
  PRESET_BLOCKED_SITES,
  canChangeDailyAllowance,
  canChangeDistractionLimits,
  canChangeIdleTimeout,
  canRemoveBlockedSite,
  validateDistractionLimits,
  validateIdleTimeoutMinutes,
  validatePersonalMessage,
} from '@/core/settingsRules';
import {
  getActiveSession,
  getGoals,
  getLeisureUsage,
  getSchedules,
  getSettings,
  saveGoals,
  saveSchedules,
  saveSettings,
  subscribeToStorageChanges,
} from '@/storage';
import { deleteAllData } from '@/storage/sessionLifecycle';
import {
  getDomainsMissingToastPermission,
  removeHostPermissionsForDomain,
  requestHostPermissionsForDomains,
} from '@/storage/permissions';
import { DEFAULT_SETTINGS, type Settings } from '@/storage/types';
import { Button } from '@/ui/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/ui/card';
import { Input } from '@/ui/components/ui/input';
import { Label } from '@/ui/components/ui/label';

export function OptionsApp() {
  const defaultScheduleLength = minutesToHoursAndMinutes(DEFAULT_SESSION_MINUTES);

  const [loading, setLoading] = useState(true);
  const [hasActiveSession, setHasActiveSession] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [goals, setGoals] = useState<GoalItem[]>([]);
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [leisureUsage, setLeisureUsage] = useState<LeisureUsage | null>(null);

  const [goalInput, setGoalInput] = useState('');
  const [goalError, setGoalError] = useState<string | null>(null);
  const [goalFeedback, setGoalFeedback] = useState<string | null>(null);
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [editingGoalName, setEditingGoalName] = useState('');

  const [scheduleDays, setScheduleDays] = useState<DayOfWeek[]>([1, 2, 3, 4, 5]);
  const [scheduleStartTime, setScheduleStartTime] = useState('09:00');
  const [scheduleHours, setScheduleHours] = useState(String(defaultScheduleLength.hours));
  const [scheduleMinutes, setScheduleMinutes] = useState(String(defaultScheduleLength.minutes));
  const [scheduleGoalId, setScheduleGoalId] = useState('');
  const [scheduleGoalInput, setScheduleGoalInput] = useState('');
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [scheduleFeedback, setScheduleFeedback] = useState<string | null>(null);

  const [siteInput, setSiteInput] = useState('');
  const [siteError, setSiteError] = useState<string | null>(null);
  const [siteFeedback, setSiteFeedback] = useState<string | null>(null);
  const [missingToastDomains, setMissingToastDomains] = useState<string[]>([]);

  const [allowanceHours, setAllowanceHours] = useState('0');
  const [allowanceMinutes, setAllowanceMinutes] = useState('30');
  const [allowanceError, setAllowanceError] = useState<string | null>(null);
  const [allowanceFeedback, setAllowanceFeedback] = useState<string | null>(null);

  const [limitsPreset, setLimitsPreset] = useState<DistractionPresetId>('normal');
  const [warningInputs, setWarningInputs] = useState<string[]>(['5', '10']);
  const [blockInput, setBlockInput] = useState('15');
  const [limitsError, setLimitsError] = useState<string | null>(null);
  const [limitsFeedback, setLimitsFeedback] = useState<string | null>(null);

  const [personalMessageInput, setPersonalMessageInput] = useState('');
  const [personalMessageError, setPersonalMessageError] = useState<string | null>(null);
  const [personalMessageFeedback, setPersonalMessageFeedback] = useState<string | null>(null);

  const [idleMinutesInput, setIdleMinutesInput] = useState('1');
  const [idleError, setIdleError] = useState<string | null>(null);
  const [idleFeedback, setIdleFeedback] = useState<string | null>(null);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteFeedback, setDeleteFeedback] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    const [loadedSettings, loadedUsage, loadedGoals, loadedSchedules, loadedSession] =
      await Promise.all([
        getSettings(),
        getLeisureUsage(),
        getGoals(),
        getSchedules(),
        getActiveSession(),
      ]);
    const missingPermissions = await getDomainsMissingToastPermission(loadedSettings.blockedSites);
    setSettings(loadedSettings);
    setMissingToastDomains(missingPermissions);
    setHasActiveSession(loadedSession !== null);
    setGoals(loadedGoals);
    setSchedules(loadedSchedules);
    setLeisureUsage(loadedUsage);
    const split = minutesToHoursAndMinutes(loadedSettings.dailyAllowanceMinutes);
    setAllowanceHours(String(split.hours));
    setAllowanceMinutes(String(split.minutes));
    setLimitsPreset(loadedSettings.distractionLimits.preset);
    setWarningInputs(loadedSettings.distractionLimits.warningMinutes.map(String));
    setBlockInput(String(loadedSettings.distractionLimits.blockMinutes));
    setPersonalMessageInput(loadedSettings.personalMessage);
    setIdleMinutesInput(String(loadedSettings.idleTimeoutMinutes));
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

    const permissionPromise = requestHostPermissionsForDomains([result.domain]);
    const updated: Settings = {
      ...settings,
      blockedSites: result.domains,
    };

    const granted = await permissionPromise;
    await saveSettings(updated);
    setSettings(updated);
    setMissingToastDomains(await getDomainsMissingToastPermission(updated.blockedSites));
    setSiteInput('');
    setSiteFeedback(
      granted
        ? `Added ${result.domain} with in-page toast warnings enabled.`
        : `Added ${result.domain}. Click "Enable toast warnings" below anytime to allow in-page alerts on ${result.domain}.`,
    );
  }

  async function handleAddPreset(domain: string) {
    setSiteError(null);
    setSiteFeedback(null);

    const result = addBlockedDomain(domain, settings.blockedSites);
    if (!result.ok) {
      setSiteError(result.error);
      return;
    }

    const permissionPromise = requestHostPermissionsForDomains([result.domain]);
    const updated: Settings = {
      ...settings,
      blockedSites: result.domains,
    };

    const granted = await permissionPromise;
    await saveSettings(updated);
    setSettings(updated);
    setMissingToastDomains(await getDomainsMissingToastPermission(updated.blockedSites));
    setSiteFeedback(
      granted
        ? `Added ${result.domain} with in-page toast warnings enabled.`
        : `Added ${result.domain}. Click "Enable toast warnings" below anytime to allow in-page alerts on ${result.domain}.`,
    );
  }

  async function handleAddAllPresets() {
    setSiteError(null);
    setSiteFeedback(null);

    let nextDomains = [...settings.blockedSites];
    const added: string[] = [];

    for (const preset of PRESET_BLOCKED_SITES) {
      const res = addBlockedDomain(preset.domain, nextDomains);
      if (res.ok) {
        nextDomains = res.domains;
        added.push(res.domain);
      }
    }

    if (added.length === 0) {
      return;
    }

    const permissionPromise = requestHostPermissionsForDomains(added);
    const updated: Settings = {
      ...settings,
      blockedSites: nextDomains,
    };

    const granted = await permissionPromise;
    await saveSettings(updated);
    setSettings(updated);
    setMissingToastDomains(await getDomainsMissingToastPermission(updated.blockedSites));
    setSiteFeedback(
      granted
        ? `Added ${added.join(', ')} with in-page toast warnings enabled.`
        : `Added ${added.join(', ')}.`,
    );
  }

  async function handleEnableToastPermissions(domains: readonly string[]) {
    setSiteError(null);
    const granted = await requestHostPermissionsForDomains(domains);
    const missing = await getDomainsMissingToastPermission(settings.blockedSites);
    setMissingToastDomains(missing);
    setSiteFeedback(
      granted
        ? `In-page toast warnings enabled for ${domains.join(', ')}.`
        : 'Host permission was not granted. Chrome will fall back to standard notifications.',
    );
  }

  async function handleRemoveSite(domainToRemove: string) {
    setSiteError(null);
    setSiteFeedback(null);

    const guard = canRemoveBlockedSite(hasActiveSession);
    if (!guard.ok) {
      setSiteError(guard.error);
      return;
    }

    const remainingSites = settings.blockedSites.filter((domain) => domain !== domainToRemove);
    const updated: Settings = {
      ...settings,
      blockedSites: remainingSites,
    };

    await saveSettings(updated);
    await removeHostPermissionsForDomain(domainToRemove, remainingSites);
    setSettings(updated);
    setMissingToastDomains(await getDomainsMissingToastPermission(remainingSites));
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

    const guard = canChangeDailyAllowance(
      settings.dailyAllowanceMinutes,
      parsed.totalMinutes,
      hasActiveSession,
    );
    if (!guard.ok) {
      setAllowanceError(guard.error);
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

  async function handleSelectPreset(presetId: DistractionPresetId) {
    setLimitsError(null);
    setLimitsFeedback(null);

    const guard = canChangeDistractionLimits(hasActiveSession);
    if (!guard.ok) {
      setLimitsError(guard.error);
      return;
    }

    if (presetId === 'custom') {
      setLimitsPreset('custom');
      const updated: Settings = {
        ...settings,
        distractionLimits: {
          ...settings.distractionLimits,
          preset: 'custom',
        },
      };
      await saveSettings(updated);
      setSettings(updated);
      setLimitsFeedback('Switched to Custom mode.');
      return;
    }

    const preset = DISTRACTION_PRESETS[presetId];
    setLimitsPreset(preset.preset);
    setWarningInputs(preset.warningMinutes.map(String));
    setBlockInput(String(preset.blockMinutes));

    const updated: Settings = {
      ...settings,
      distractionLimits: {
        preset: preset.preset,
        warningMinutes: [...preset.warningMinutes],
        blockMinutes: preset.blockMinutes,
      },
    };
    await saveSettings(updated);
    setSettings(updated);
    setLimitsFeedback(
      `Saved ${preset.preset} preset (warnings at ${preset.warningMinutes.join(', ')}m, block at ${preset.blockMinutes}m).`,
    );
  }

  async function handleSaveDistractionLimits(event: React.FormEvent) {
    event.preventDefault();
    setLimitsError(null);
    setLimitsFeedback(null);

    const guard = canChangeDistractionLimits(hasActiveSession);
    if (!guard.ok) {
      setLimitsError(guard.error);
      return;
    }

    const validated = validateDistractionLimits(warningInputs, blockInput, limitsPreset);
    if (!validated.ok) {
      setLimitsError(validated.error);
      return;
    }

    const updated: Settings = {
      ...settings,
      distractionLimits: validated.limits,
    };
    await saveSettings(updated);
    setSettings(updated);
    setLimitsPreset(validated.limits.preset);
    setWarningInputs(validated.limits.warningMinutes.map(String));
    setBlockInput(String(validated.limits.blockMinutes));
    setLimitsFeedback(
      validated.limits.warningMinutes.length > 0
        ? `Saved (warnings at ${validated.limits.warningMinutes.join(', ')}m, block at ${validated.limits.blockMinutes}m)`
        : `Saved (no warnings, block at ${validated.limits.blockMinutes}m)`,
    );
  }

  async function handleSavePersonalMessage(event: React.FormEvent) {
    event.preventDefault();
    setPersonalMessageError(null);
    setPersonalMessageFeedback(null);

    const validated = validatePersonalMessage(personalMessageInput);
    if (!validated.ok) {
      setPersonalMessageError(validated.error);
      return;
    }

    const updated: Settings = {
      ...settings,
      personalMessage: validated.message,
    };
    await saveSettings(updated);
    setSettings(updated);
    setPersonalMessageInput(validated.message);
    setPersonalMessageFeedback(
      validated.message ? 'Saved personal message.' : 'Cleared personal message.',
    );
  }

  async function handleSaveIdleTimeout(event: React.FormEvent) {
    event.preventDefault();
    setIdleError(null);
    setIdleFeedback(null);

    const guard = canChangeIdleTimeout(hasActiveSession);
    if (!guard.ok) {
      setIdleError(guard.error);
      return;
    }

    const validated = validateIdleTimeoutMinutes(idleMinutesInput);
    if (!validated.ok) {
      setIdleError(validated.error);
      return;
    }

    const updated: Settings = {
      ...settings,
      idleTimeoutMinutes: validated.minutes,
    };
    await saveSettings(updated);
    setSettings(updated);
    setIdleMinutesInput(String(validated.minutes));
    setIdleFeedback(
      `Saved (${validated.minutes} minute${validated.minutes === 1 ? '' : 's'} of inactivity)`,
    );
  }

  async function handleAddGoal(event: React.FormEvent) {
    event.preventDefault();
    setGoalError(null);
    setGoalFeedback(null);

    const res = addGoal(goalInput, goals, () => crypto.randomUUID(), Date.now());
    if (!res.ok) {
      setGoalError(res.error);
      return;
    }

    await saveGoals(res.goals);
    setGoals(res.goals);
    setGoalInput('');
    setGoalFeedback(`Saved "${res.goal.name}"`);
  }

  async function handleSaveRename(goalId: string) {
    setGoalError(null);
    setGoalFeedback(null);

    const res = renameGoal(goalId, editingGoalName, goals);
    if (!res.ok) {
      setGoalError(res.error);
      return;
    }

    await saveGoals(res.goals);
    setGoals(res.goals);
    setEditingGoalId(null);
    setEditingGoalName('');
    setGoalFeedback(`Renamed to "${res.goal.name}"`);
  }

  async function handleDeleteGoal(goal: GoalItem) {
    setGoalError(null);
    setGoalFeedback(null);

    const updated = deleteGoal(goal.id, goals);
    await saveGoals(updated);
    setGoals(updated);
    if (editingGoalId === goal.id) {
      setEditingGoalId(null);
      setEditingGoalName('');
    }
    setGoalFeedback(`Deleted "${goal.name}"`);
  }

  function toggleScheduleDay(day: DayOfWeek) {
    setScheduleError(null);
    setScheduleFeedback(null);
    setScheduleDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b),
    );
  }

  async function handleAddSchedule(event: React.FormEvent) {
    event.preventDefault();
    setScheduleError(null);
    setScheduleFeedback(null);

    const startMinutes = parseTimeString(scheduleStartTime);
    if (startMinutes === null) {
      setScheduleError('Enter a valid start time.');
      return;
    }

    const parsedLength = parseHoursAndMinutes(scheduleHours, scheduleMinutes, {
      minMinutes: MIN_SESSION_MINUTES,
      maxMinutes: MAX_DURATION_MINUTES,
      label: 'Schedule length',
    });
    if (!parsedLength.ok) {
      setScheduleError(parsedLength.error);
      return;
    }

    const pickedGoal = scheduleGoalId ? goals.find((g) => g.id === scheduleGoalId) : undefined;
    const rawGoalName = pickedGoal ? pickedGoal.name : scheduleGoalInput;

    let resolvedGoalId: string;
    let resolvedGoalName: string;

    if (pickedGoal) {
      resolvedGoalId = pickedGoal.id;
      resolvedGoalName = pickedGoal.name;
    } else {
      const ensured = findOrCreateGoal(rawGoalName, goals, () => crypto.randomUUID(), Date.now());
      if (!ensured.ok) {
        setScheduleError(ensured.error);
        return;
      }
      if (ensured.created) {
        await saveGoals(ensured.goals);
        setGoals(ensured.goals);
      }
      resolvedGoalId = ensured.goal.id;
      resolvedGoalName = ensured.goal.name;
    }

    const validated = validateScheduleCandidate(
      {
        days: scheduleDays,
        startMinutes,
        lengthMinutes: parsedLength.totalMinutes,
        goalId: resolvedGoalId,
        goalName: resolvedGoalName,
        enabled: true,
      },
      schedules,
    );

    if (!validated.ok) {
      setScheduleError(validated.error);
      return;
    }

    const newSchedule: ScheduleItem = {
      id: crypto.randomUUID(),
      ...validated.schedule,
    };

    const updated = [...schedules, newSchedule];
    await saveSchedules(updated);
    setSchedules(updated);
    setScheduleGoalId('');
    setScheduleGoalInput('');
    setScheduleFeedback(`Added schedule for "${newSchedule.goalName}"`);
  }

  async function handleToggleSchedule(target: ScheduleItem) {
    setScheduleError(null);
    setScheduleFeedback(null);

    const nextEnabled = !target.enabled;
    const validated = validateScheduleCandidate({ ...target, enabled: nextEnabled }, schedules);

    if (!validated.ok) {
      setScheduleError(validated.error);
      return;
    }

    const updated = schedules.map((item) =>
      item.id === target.id ? { ...item, enabled: nextEnabled } : item,
    );
    await saveSchedules(updated);
    setSchedules(updated);
    setScheduleFeedback(
      `${nextEnabled ? 'Enabled' : 'Disabled'} schedule for "${target.goalName}"`,
    );
  }

  async function handleDeleteSchedule(target: ScheduleItem) {
    setScheduleError(null);
    setScheduleFeedback(null);

    const updated = schedules.filter((item) => item.id !== target.id);
    await saveSchedules(updated);
    setSchedules(updated);
    setScheduleFeedback(`Deleted schedule for "${target.goalName}"`);
  }

  async function handleDeleteAllData() {
    setDeleting(true);
    try {
      await deleteAllData();
      setConfirmDelete(false);
      setGoalInput('');
      setGoalError(null);
      setGoalFeedback(null);
      setEditingGoalId(null);
      setScheduleGoalId('');
      setScheduleGoalInput('');
      setScheduleError(null);
      setScheduleFeedback(null);
      setSiteInput('');
      setSiteError(null);
      setSiteFeedback(null);
      setAllowanceError(null);
      setAllowanceFeedback(null);
      setLimitsError(null);
      setLimitsFeedback(null);
      setPersonalMessageError(null);
      setPersonalMessageFeedback(null);
      setIdleError(null);
      setIdleFeedback(null);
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
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Sidequest Settings</h1>
          <p className="text-sm text-muted-foreground">
            Stay on your main quest. Manage distracting sites, goals, schedules, and your daily
            break allowance. All data stays in your browser.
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

                <div className="space-y-2 rounded-lg border bg-slate-50/70 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-700">Quick presets</span>
                    {PRESET_BLOCKED_SITES.some(
                      (p) => !settings.blockedSites.includes(p.domain),
                    ) && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => void handleAddAllPresets()}
                        className="h-7 px-2 text-xs"
                      >
                        Add all presets
                      </Button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {PRESET_BLOCKED_SITES.map((preset) => {
                      const alreadyAdded = settings.blockedSites.includes(preset.domain);
                      return (
                        <Button
                          key={preset.domain}
                          type="button"
                          size="sm"
                          variant={alreadyAdded ? 'secondary' : 'outline'}
                          disabled={alreadyAdded}
                          onClick={() => void handleAddPreset(preset.domain)}
                          className="h-7 px-2.5 text-xs"
                        >
                          {alreadyAdded ? `✓ ${preset.label}` : `+ ${preset.label}`}
                        </Button>
                      );
                    })}
                  </div>
                </div>

                {hasActiveSession && (
                  <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    A focus session is active. Adding sites is allowed, but removing sites is locked
                    until the session ends.
                  </p>
                )}

                {siteError && (
                  <p role="alert" className="text-xs font-medium text-destructive">
                    {siteError}
                  </p>
                )}

                {!siteError && siteFeedback && (
                  <p className="text-xs font-medium text-emerald-700">{siteFeedback}</p>
                )}

                {settings.blockedSites.length > 0 && missingToastDomains.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2.5 text-xs text-sky-950">
                    <div>
                      <p className="font-medium">Enable in-page toast reminders</p>
                      <p className="text-sky-800">
                        Allow top-right reminder toasts only on:{' '}
                        <span className="font-mono">{missingToastDomains.join(', ')}</span>
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void handleEnableToastPermissions(missingToastDomains)}
                      className="bg-white text-xs"
                    >
                      Enable toast warnings
                    </Button>
                  </div>
                )}

                {settings.blockedSites.length === 0 ? (
                  <div className="rounded-lg border border-dashed bg-slate-50/60 px-4 py-6 text-center text-sm text-muted-foreground">
                    No blocked sites yet. Use quick presets or add distracting domains above.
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
                          disabled={hasActiveSession}
                          title={
                            hasActiveSession
                              ? 'Cannot remove sites while a focus session is running or paused'
                              : undefined
                          }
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

                <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-muted-foreground">
                  <span className="font-medium text-slate-700">Tip — Incognito windows:</span> To
                  block listed sites in Incognito, open{' '}
                  <code className="rounded bg-slate-200/70 px-1 py-0.5 text-[11px]">
                    chrome://extensions
                  </code>{' '}
                  → Sidequest: stay on your main quest → Details → enable{' '}
                  <strong>Allow in Incognito</strong>. Listed sites are blocked there without a
                  prompt, and no incognito history is saved.
                </p>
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
                {hasActiveSession && (
                  <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    A focus session is active. Lowering the allowance is allowed, but raising it is
                    locked until the session ends.
                  </p>
                )}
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

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <ShieldAlert className="h-5 w-5 text-slate-700" />
                  Distraction Limits
                </CardTitle>
                <CardDescription>
                  Choose a preset or set custom warning and block times (1–1440 whole minutes,
                  strictly increasing, 0–3 warnings before blocking).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {hasActiveSession && (
                  <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    A focus session is active. Distraction limits and presets are locked until the
                    session ends.
                  </p>
                )}

                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'gentle', label: 'Gentle (10, 20, block 30)' },
                      { id: 'normal', label: 'Normal (5, 10, block 15)' },
                      { id: 'strict', label: 'Strict (2, 4, block 6)' },
                      { id: 'custom', label: 'Custom' },
                    ] as const
                  ).map((item) => (
                    <Button
                      key={item.id}
                      type="button"
                      size="sm"
                      variant={limitsPreset === item.id ? 'default' : 'outline'}
                      disabled={hasActiveSession}
                      onClick={() => void handleSelectPreset(item.id)}
                    >
                      {item.label}
                    </Button>
                  ))}
                </div>

                <form onSubmit={handleSaveDistractionLimits} className="space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs">Warnings before block (0–3)</Label>
                      {warningInputs.length < MAX_DISTRACTION_WARNINGS && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={hasActiveSession}
                          onClick={() => {
                            setLimitsPreset('custom');
                            setWarningInputs((prev) => [...prev, '']);
                            setLimitsError(null);
                            setLimitsFeedback(null);
                          }}
                          className="h-7 px-2 text-xs"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Add warning
                        </Button>
                      )}
                    </div>

                    {warningInputs.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        No warnings — listed sites will block directly at the block time below.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {warningInputs.map((val, idx) => (
                          <div key={idx} className="flex items-center gap-2 sm:max-w-xs">
                            <Label
                              htmlFor={`warning-min-${idx}`}
                              className="w-24 shrink-0 text-xs text-muted-foreground"
                            >
                              Warning {idx + 1} (min)
                            </Label>
                            <Input
                              id={`warning-min-${idx}`}
                              type="number"
                              min={1}
                              max={1440}
                              step={1}
                              disabled={hasActiveSession}
                              value={val}
                              onChange={(e) => {
                                const next = [...warningInputs];
                                next[idx] = e.target.value;
                                setWarningInputs(next);
                                setLimitsPreset('custom');
                                if (limitsError) setLimitsError(null);
                                if (limitsFeedback) setLimitsFeedback(null);
                              }}
                            />
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={hasActiveSession}
                              aria-label={`Remove warning ${idx + 1}`}
                              onClick={() => {
                                setWarningInputs((prev) => prev.filter((_, i) => i !== idx));
                                setLimitsPreset('custom');
                                setLimitsError(null);
                                setLimitsFeedback(null);
                              }}
                              className="h-8 px-2 text-muted-foreground hover:text-destructive"
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5 sm:max-w-xs">
                    <Label htmlFor="block-time-minutes">Block time (minutes, required)</Label>
                    <Input
                      id="block-time-minutes"
                      type="number"
                      min={1}
                      max={1440}
                      step={1}
                      required
                      disabled={hasActiveSession}
                      value={blockInput}
                      onChange={(e) => {
                        setBlockInput(e.target.value);
                        setLimitsPreset('custom');
                        if (limitsError) setLimitsError(null);
                        if (limitsFeedback) setLimitsFeedback(null);
                      }}
                    />
                  </div>

                  {limitsError && (
                    <p role="alert" className="text-xs font-medium text-destructive">
                      {limitsError}
                    </p>
                  )}

                  {!limitsError && limitsFeedback && (
                    <p className="text-xs font-medium text-emerald-700">{limitsFeedback}</p>
                  )}

                  <Button type="submit" disabled={hasActiveSession}>
                    Save distraction limits
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <MessageSquare className="h-5 w-5 text-slate-700" />
                  Personal Message
                </CardTitle>
                <CardDescription>
                  Optional reminder shown on the prompt and block pages (max 120 characters).
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSavePersonalMessage} className="space-y-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="personal-message-input">Message</Label>
                      <span className="text-xs text-muted-foreground">
                        {personalMessageInput.trim().length} / {MAX_PERSONAL_MESSAGE_LENGTH}
                      </span>
                    </div>
                    <Input
                      id="personal-message-input"
                      type="text"
                      maxLength={MAX_PERSONAL_MESSAGE_LENGTH}
                      placeholder="e.g. Finish your main quest first — future you will thank you."
                      value={personalMessageInput}
                      onChange={(e) => {
                        setPersonalMessageInput(e.target.value);
                        if (personalMessageError) setPersonalMessageError(null);
                        if (personalMessageFeedback) setPersonalMessageFeedback(null);
                      }}
                    />
                  </div>

                  {personalMessageError && (
                    <p role="alert" className="text-xs font-medium text-destructive">
                      {personalMessageError}
                    </p>
                  )}

                  {!personalMessageError && personalMessageFeedback && (
                    <p className="text-xs font-medium text-emerald-700">
                      {personalMessageFeedback}
                    </p>
                  )}

                  <Button type="submit">Save message</Button>
                </form>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <Clock className="h-5 w-5 text-slate-700" />
                  Idle Timeout
                </CardTitle>
                <CardDescription>
                  Minutes of inactivity (with no audio playing) before tracking pauses automatically
                  (1–10 minutes, default 1).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {hasActiveSession && (
                  <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    A focus session is active. The idle timeout is locked until the session ends.
                  </p>
                )}

                <form onSubmit={handleSaveIdleTimeout} className="space-y-3">
                  <div className="space-y-1.5 sm:max-w-xs">
                    <Label htmlFor="idle-timeout-minutes">Idle timeout (minutes)</Label>
                    <Input
                      id="idle-timeout-minutes"
                      type="number"
                      min={MIN_IDLE_TIMEOUT_MINUTES}
                      max={MAX_IDLE_TIMEOUT_MINUTES}
                      step={1}
                      disabled={hasActiveSession}
                      value={idleMinutesInput}
                      onChange={(e) => {
                        setIdleMinutesInput(e.target.value);
                        if (idleError) setIdleError(null);
                        if (idleFeedback) setIdleFeedback(null);
                      }}
                    />
                  </div>

                  {idleError && (
                    <p role="alert" className="text-xs font-medium text-destructive">
                      {idleError}
                    </p>
                  )}

                  {!idleError && idleFeedback && (
                    <p className="text-xs font-medium text-emerald-700">{idleFeedback}</p>
                  )}

                  <Button type="submit" disabled={hasActiveSession}>
                    Save idle timeout
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <Target className="h-5 w-5 text-slate-700" />
                  Saved Goals
                </CardTitle>
                <CardDescription>
                  Save goals to pick quickly from the popup. Renaming or deleting a goal does not
                  alter past session reports.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={handleAddGoal} className="flex flex-col gap-2 sm:flex-row">
                  <div className="flex-1 space-y-1">
                    <Label htmlFor="saved-goal-input" className="sr-only">
                      Goal name
                    </Label>
                    <Input
                      id="saved-goal-input"
                      type="text"
                      placeholder="e.g. Calculus homework or Feature review"
                      value={goalInput}
                      onChange={(e) => {
                        setGoalInput(e.target.value);
                        if (goalError) setGoalError(null);
                        if (goalFeedback) setGoalFeedback(null);
                      }}
                    />
                  </div>
                  <Button type="submit">
                    <Plus className="h-4 w-4" />
                    Add goal
                  </Button>
                </form>

                {goalError && (
                  <p role="alert" className="text-xs font-medium text-destructive">
                    {goalError}
                  </p>
                )}

                {!goalError && goalFeedback && (
                  <p className="text-xs font-medium text-emerald-700">{goalFeedback}</p>
                )}

                {goals.length === 0 ? (
                  <div className="rounded-lg border border-dashed bg-slate-50/60 px-4 py-6 text-center text-sm text-muted-foreground">
                    No saved goals yet. Add one above or create one when starting a session.
                  </div>
                ) : (
                  <ul className="divide-y rounded-lg border bg-white">
                    {goals.map((goal) => (
                      <li
                        key={goal.id}
                        className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-sm"
                      >
                        {editingGoalId === goal.id ? (
                          <div className="flex flex-1 items-center gap-2">
                            <Input
                              type="text"
                              value={editingGoalName}
                              aria-label={`Rename ${goal.name}`}
                              onChange={(e) => setEditingGoalName(e.target.value)}
                              className="h-8"
                            />
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              aria-label={`Save rename for ${goal.name}`}
                              onClick={() => void handleSaveRename(goal.id)}
                              className="h-8 px-2"
                            >
                              <Check className="h-4 w-4" />
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              aria-label="Cancel rename"
                              onClick={() => {
                                setEditingGoalId(null);
                                setEditingGoalName('');
                              }}
                              className="h-8 px-2"
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          </div>
                        ) : (
                          <>
                            <span className="font-medium text-slate-800">{goal.name}</span>
                            <div className="flex items-center gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  setEditingGoalId(goal.id);
                                  setEditingGoalName(goal.name);
                                  setGoalError(null);
                                  setGoalFeedback(null);
                                }}
                                aria-label={`Rename ${goal.name}`}
                                className="h-8 text-muted-foreground"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                Rename
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => void handleDeleteGoal(goal)}
                                aria-label={`Delete ${goal.name}`}
                                className="h-8 text-muted-foreground hover:text-destructive"
                              >
                                <Trash2 className="h-4 w-4" />
                                Delete
                              </Button>
                            </div>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <CalendarClock className="h-5 w-5 text-slate-700" />
                  Schedules
                </CardTitle>
                <CardDescription>
                  Automatically start focus sessions on chosen days and times. Overlapping enabled
                  schedules are not allowed.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form
                  onSubmit={handleAddSchedule}
                  className="space-y-4 rounded-lg border bg-slate-50/70 p-4"
                >
                  <div className="space-y-1.5">
                    <Label className="text-xs">Days of the week</Label>
                    <div className="flex flex-wrap gap-1.5">
                      {DAY_LABELS.map(({ day, short }) => {
                        const selected = scheduleDays.includes(day);
                        return (
                          <Button
                            key={day}
                            type="button"
                            size="sm"
                            variant={selected ? 'default' : 'outline'}
                            aria-pressed={selected}
                            onClick={() => toggleScheduleDay(day)}
                            className="h-8 px-2.5 text-xs"
                          >
                            {short}
                          </Button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-1">
                      <Label htmlFor="schedule-start-time" className="text-xs">
                        Start time
                      </Label>
                      <Input
                        id="schedule-start-time"
                        type="time"
                        value={scheduleStartTime}
                        onChange={(e) => {
                          setScheduleStartTime(e.target.value);
                          if (scheduleError) setScheduleError(null);
                        }}
                        className="bg-white"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="schedule-hours" className="text-xs">
                        Hours
                      </Label>
                      <Input
                        id="schedule-hours"
                        type="number"
                        min={0}
                        max={24}
                        step={1}
                        value={scheduleHours}
                        onChange={(e) => {
                          setScheduleHours(e.target.value);
                          if (scheduleError) setScheduleError(null);
                        }}
                        className="bg-white"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="schedule-minutes" className="text-xs">
                        Minutes
                      </Label>
                      <Input
                        id="schedule-minutes"
                        type="number"
                        min={0}
                        max={1440}
                        step={1}
                        value={scheduleMinutes}
                        onChange={(e) => {
                          setScheduleMinutes(e.target.value);
                          if (scheduleError) setScheduleError(null);
                        }}
                        className="bg-white"
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="schedule-goal-select" className="text-xs">
                        Goal
                      </Label>
                      <select
                        id="schedule-goal-select"
                        value={scheduleGoalId}
                        onChange={(e) => {
                          setScheduleGoalId(e.target.value);
                          if (scheduleError) setScheduleError(null);
                        }}
                        className="flex h-9 w-full rounded-md border border-input bg-white px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                      >
                        <option value="">Create new goal...</option>
                        {goals.map((goal) => (
                          <option key={goal.id} value={goal.id}>
                            {goal.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {!scheduleGoalId && (
                      <div className="space-y-1">
                        <Label htmlFor="schedule-goal-name" className="text-xs">
                          New goal name
                        </Label>
                        <Input
                          id="schedule-goal-name"
                          type="text"
                          placeholder="e.g. Morning reading"
                          value={scheduleGoalInput}
                          onChange={(e) => {
                            setScheduleGoalInput(e.target.value);
                            if (scheduleError) setScheduleError(null);
                          }}
                          className="bg-white"
                        />
                      </div>
                    )}
                  </div>

                  <Button type="submit">
                    <Plus className="h-4 w-4" />
                    Add schedule
                  </Button>
                </form>

                {scheduleError && (
                  <p role="alert" className="text-xs font-medium text-destructive">
                    {scheduleError}
                  </p>
                )}

                {!scheduleError && scheduleFeedback && (
                  <p className="text-xs font-medium text-emerald-700">{scheduleFeedback}</p>
                )}

                {schedules.length === 0 ? (
                  <div className="rounded-lg border border-dashed bg-slate-50/60 px-4 py-6 text-center text-sm text-muted-foreground">
                    No schedules yet. Create one above to start sessions automatically.
                  </div>
                ) : (
                  <ul className="divide-y rounded-lg border bg-white">
                    {schedules.map((sch) => {
                      const len = minutesToHoursAndMinutes(sch.lengthMinutes);
                      const daysLabel = sch.days
                        .map((d) => DAY_LABELS.find((item) => item.day === d)?.short ?? '')
                        .join(', ');
                      return (
                        <li
                          key={sch.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-sm"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-slate-800">{sch.goalName}</p>
                            <p className="text-xs text-muted-foreground">
                              {daysLabel} · {formatMinutesAsTime(sch.startMinutes)} · {len.hours}h{' '}
                              {len.minutes}m
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              role="switch"
                              aria-checked={sch.enabled}
                              size="sm"
                              variant={sch.enabled ? 'default' : 'outline'}
                              onClick={() => void handleToggleSchedule(sch)}
                              className="h-8 px-3 text-xs"
                            >
                              {sch.enabled ? 'On' : 'Off'}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => void handleDeleteSchedule(sch)}
                              aria-label={`Delete schedule ${sch.goalName}`}
                              className="h-8 text-muted-foreground hover:text-destructive"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card className="border-red-200">
              <CardHeader>
                <CardTitle className="text-lg text-destructive">Delete All Data</CardTitle>
                <CardDescription>
                  Permanently clears blocked sites, allowance, goals, schedules, active sessions,
                  history, XP, streak, and scheduled alarms.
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
