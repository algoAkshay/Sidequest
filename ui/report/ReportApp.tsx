import { Award, Flame, Lightbulb, RefreshCw, ShieldAlert } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatDurationHMS } from '@/core/duration';
import { formatLocalDate } from '@/core/leisure';
import { calculateStreak, getEncouragementMessage, getLevelProgress } from '@/core/motivation';
import {
  type DailyReportSummary,
  type DailyTrendPoint,
  buildDailyReport,
  buildWeeklyTrends,
} from '@/core/report';
import { type Suggestion, countRecordedDays, generateSuggestions } from '@/core/suggestions';
import {
  getActiveSession,
  getSettings,
  getStoredMotivation,
  subscribeToStorageChanges,
} from '@/storage';
import { db } from '@/storage/db';
import { Badge } from '@/ui/components/ui/badge';
import { Button } from '@/ui/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/ui/card';
import { Input } from '@/ui/components/ui/input';
import { Label } from '@/ui/components/ui/label';

interface ReportData {
  report: DailyReportSummary;
  weeklyTrends: DailyTrendPoint[];
  xp: number;
  level: number;
  xpIntoLevel: number;
  xpPerLevel: number;
  streak: number;
  encouragement: string;
  suggestions: Suggestion[];
  recordedDays: number;
}

export function ReportApp() {
  const [selectedDate, setSelectedDate] = useState(() => formatLocalDate(Date.now()));
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);

  const loadReport = useCallback(async () => {
    const [segments, sessions, events, settings, motivation, activeSession] = await Promise.all([
      db.segments.toArray(),
      db.sessions.toArray(),
      db.events.toArray(),
      getSettings(),
      getStoredMotivation(),
      getActiveSession(),
    ]);

    const today = formatLocalDate(Date.now());
    const report = buildDailyReport({
      date: selectedDate,
      segments,
      sessions,
      events,
      blockedSites: settings.blockedSites,
      activeSession,
    });

    const todayReport =
      selectedDate === today
        ? report
        : buildDailyReport({
            date: today,
            segments,
            sessions,
            events,
            blockedSites: settings.blockedSites,
            activeSession,
          });

    const levelProgress = getLevelProgress(motivation.xp);
    const streak = calculateStreak(sessions, today);
    const encouragement = getEncouragementMessage({
      streak,
      todayCompletedSessions: todayReport.completedSessionsCount,
      todayBlocks: todayReport.blocksCount,
    });
    const recordedDays = countRecordedDays({ segments, sessions });
    const suggestions = generateSuggestions({ segments, sessions });
    const weeklyTrends = buildWeeklyTrends({
      endDate: selectedDate,
      segments,
    });

    setData({
      report,
      weeklyTrends,
      xp: motivation.xp,
      ...levelProgress,
      streak,
      encouragement,
      suggestions,
      recordedDays,
    });
  }, [selectedDate]);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      try {
        await loadReport();
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    })();

    const unsubscribe = subscribeToStorageChanges(() => {
      void loadReport();
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [loadReport]);

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">Daily Report</h1>
              <Badge variant="outline">Browser time</Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              Browser time only — work outside Chrome is not counted. Totals reflect stored session
              segments.
            </p>
          </div>

          <div className="flex items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="report-date" className="text-xs text-muted-foreground">
                Date
              </Label>
              <Input
                id="report-date"
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value) {
                    setSelectedDate(e.target.value);
                  }
                }}
                className="w-40 bg-white"
              />
            </div>
            <Button type="button" variant="outline" size="icon" onClick={() => void loadReport()}>
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>
        </header>

        {loading || !data ? (
          <Card>
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              Loading report...
            </CardContent>
          </Card>
        ) : (
          <>
            <Card className="border-slate-200">
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <Award className="h-5 w-5 text-amber-500" />
                    Level {data.level}
                  </CardTitle>
                  <div className="flex items-center gap-3 text-sm">
                    <span className="font-mono font-semibold text-slate-900">{data.xp} XP</span>
                    <Badge variant="secondary" className="gap-1">
                      <Flame className="h-3.5 w-3.5 text-orange-500" />
                      {data.streak} day streak
                    </Badge>
                  </div>
                </div>
                <CardDescription>{data.encouragement}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full bg-slate-900 transition-all"
                    style={{ width: `${Math.round((data.xpIntoLevel / data.xpPerLevel) * 100)}%` }}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  {data.xpIntoLevel} / {data.xpPerLevel} XP to Level {data.level + 1}
                </p>
              </CardContent>
            </Card>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Goal browser time</CardDescription>
                  <CardTitle className="font-mono text-2xl tabular-nums">
                    {formatDurationHMS(data.report.goalMs)}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  Includes {formatDurationHMS(data.report.forMyGoalMs)} &ldquo;for my goal&rdquo;
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Leisure browser time</CardDescription>
                  <CardTitle className="font-mono text-2xl tabular-nums">
                    {formatDurationHMS(data.report.leisureMs)}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  {data.report.breaksCount} {data.report.breaksCount === 1 ? 'break' : 'breaks'}{' '}
                  taken
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Distraction browser time</CardDescription>
                  <CardTitle className="font-mono text-2xl tabular-nums">
                    {formatDurationHMS(data.report.distractionMs)}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  {data.report.remindersCount}{' '}
                  {data.report.remindersCount === 1 ? 'reminder' : 'reminders'} ·{' '}
                  {data.report.blocksCount} {data.report.blocksCount === 1 ? 'block' : 'blocks'}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardDescription>Sessions</CardDescription>
                  <CardTitle className="font-mono text-2xl tabular-nums">
                    {data.report.completedSessionsCount} / {data.report.totalSessionsCount}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-muted-foreground">
                  Completed on {data.report.date}
                </CardContent>
              </Card>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <ShieldAlert className="h-4 w-4 text-slate-700" />
                    Top Distracting Sites
                  </CardTitle>
                  <CardDescription>Browser time spent unplanned on listed sites</CardDescription>
                </CardHeader>
                <CardContent>
                  {data.report.topDistractingSites.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No distracting site time recorded on {data.report.date}.
                    </p>
                  ) : (
                    <ul className="divide-y">
                      {data.report.topDistractingSites.map((site) => (
                        <li
                          key={site.domain}
                          className="flex items-center justify-between py-2 text-sm"
                        >
                          <span className="font-medium text-slate-800">{site.domain}</span>
                          <span className="font-mono text-xs text-muted-foreground">
                            {formatDurationHMS(site.durationMs)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Time by Goal &amp; Events</CardTitle>
                  <CardDescription>
                    Goal and distraction browser time per goal on {data.report.date}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  {data.report.goalBreakdown.length === 0 ? (
                    <p className="text-muted-foreground">No goal activity on this date.</p>
                  ) : (
                    <ul className="divide-y">
                      {data.report.goalBreakdown.map((item) => (
                        <li
                          key={item.key}
                          className="flex items-center justify-between gap-2 py-2 text-sm"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-slate-800">{item.goal}</p>
                            <p className="text-xs text-muted-foreground">
                              {item.sessionsCount}{' '}
                              {item.sessionsCount === 1 ? 'session' : 'sessions'}
                            </p>
                          </div>
                          <div className="shrink-0 text-right font-mono text-xs">
                            <div className="text-emerald-700">
                              Goal {formatDurationHMS(item.goalMs)}
                            </div>
                            <div className="text-amber-700">
                              Distr. {formatDurationHMS(item.distractionMs)}
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="grid grid-cols-3 gap-2 border-t pt-3 text-center text-xs">
                    <div className="rounded-md bg-slate-100 p-2">
                      <div className="font-mono text-base font-semibold text-slate-900">
                        {data.report.remindersCount}
                      </div>
                      <div className="text-muted-foreground">Reminders</div>
                    </div>
                    <div className="rounded-md bg-slate-100 p-2">
                      <div className="font-mono text-base font-semibold text-slate-900">
                        {data.report.blocksCount}
                      </div>
                      <div className="text-muted-foreground">Blocks</div>
                    </div>
                    <div className="rounded-md bg-slate-100 p-2">
                      <div className="font-mono text-base font-semibold text-slate-900">
                        {data.report.breaksCount}
                      </div>
                      <div className="text-muted-foreground">Breaks</div>
                    </div>
                  </div>

                  {data.report.earlyEndedReasons.length > 0 && (
                    <div className="space-y-2 border-t pt-3">
                      <p className="text-xs font-medium text-slate-700">Ended early after block</p>
                      <ul className="space-y-1.5">
                        {data.report.earlyEndedReasons.map((item) => (
                          <li
                            key={item.sessionId}
                            className="rounded-md border border-red-200 bg-red-50/70 px-2.5 py-2 text-xs"
                          >
                            <span className="font-medium text-slate-900">{item.goal}:</span>{' '}
                            <span className="text-slate-700">{item.reason}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">Weekly Trends (Last 7 Days)</CardTitle>
                    <CardDescription>
                      Goal, leisure, and distraction browser time ending {data.report.date}
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
                      Goal
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-sky-500" />
                      Leisure
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" />
                      Distraction
                    </span>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {(() => {
                  const maxBarMs = Math.max(
                    1,
                    ...data.weeklyTrends.flatMap((d) => [d.goalMs, d.leisureMs, d.distractionMs]),
                  );
                  const formatShortDate = (iso: string) => {
                    const parts = iso.split('-').map(Number);
                    const d = new Date(parts[0]!, (parts[1] ?? 1) - 1, parts[2] ?? 1, 12, 0, 0);
                    return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' });
                  };
                  const barHeightPct = (ms: number) =>
                    ms <= 0 ? 0 : Math.max(4, Math.round((ms / maxBarMs) * 100));

                  return (
                    <>
                      <div className="grid grid-cols-7 gap-2 rounded-lg border bg-white p-3">
                        {data.weeklyTrends.map((day) => (
                          <div key={day.date} className="flex flex-col items-center gap-1.5">
                            <div
                              className="flex h-28 w-full items-end justify-center gap-1 border-b border-slate-200 pb-1"
                              title={`${day.date}\nGoal: ${formatDurationHMS(day.goalMs)}\nLeisure: ${formatDurationHMS(day.leisureMs)}\nDistraction: ${formatDurationHMS(day.distractionMs)}`}
                            >
                              <div
                                className="w-2.5 rounded-t bg-emerald-500 transition-all"
                                style={{ height: `${barHeightPct(day.goalMs)}%` }}
                              />
                              <div
                                className="w-2.5 rounded-t bg-sky-500 transition-all"
                                style={{ height: `${barHeightPct(day.leisureMs)}%` }}
                              />
                              <div
                                className="w-2.5 rounded-t bg-amber-500 transition-all"
                                style={{ height: `${barHeightPct(day.distractionMs)}%` }}
                              />
                            </div>
                            <span className="text-[11px] font-medium text-muted-foreground">
                              {formatShortDate(day.date)}
                            </span>
                          </div>
                        ))}
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b text-muted-foreground">
                              <th className="py-1.5 font-medium">Day</th>
                              <th className="py-1.5 text-right font-medium text-emerald-700">
                                Goal
                              </th>
                              <th className="py-1.5 text-right font-medium text-sky-700">
                                Leisure
                              </th>
                              <th className="py-1.5 text-right font-medium text-amber-700">
                                Distraction
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y font-mono">
                            {data.weeklyTrends.map((day) => (
                              <tr key={day.date}>
                                <td className="py-1.5 font-sans text-slate-700">{day.date}</td>
                                <td className="py-1.5 text-right text-slate-800">
                                  {formatDurationHMS(day.goalMs)}
                                </td>
                                <td className="py-1.5 text-right text-slate-800">
                                  {formatDurationHMS(day.leisureMs)}
                                </td>
                                <td className="py-1.5 text-right text-slate-800">
                                  {formatDurationHMS(day.distractionMs)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  );
                })()}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Lightbulb className="h-4 w-4 text-amber-500" />
                  Suggestions
                </CardTitle>
                <CardDescription>
                  Rule-based tips generated from your patterns after 3 days of data
                </CardDescription>
              </CardHeader>
              <CardContent>
                {data.recordedDays < 3 ? (
                  <p className="text-sm text-muted-foreground">
                    Suggestions appear after 3 days of recorded data ({data.recordedDays}/3 days
                    recorded so far).
                  </p>
                ) : data.suggestions.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No habit adjustments suggested right now. Keep going!
                  </p>
                ) : (
                  <ul className="space-y-3">
                    {data.suggestions.map((suggestion) => (
                      <li key={suggestion.id} className="rounded-lg border bg-slate-50 p-3">
                        <p className="text-sm font-medium text-slate-900">{suggestion.title}</p>
                        <p className="mt-1 text-xs text-muted-foreground">{suggestion.message}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
