import { CheckCircle2, ExternalLink, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { acceptConsent, getConsentState } from '@/storage';
import { Badge } from '@/ui/components/ui/badge';
import { Button } from '@/ui/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/ui/card';

export function ConsentApp() {
  const [loading, setLoading] = useState(true);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void getConsentState()
      .then((state) => {
        setAccepted(state.accepted);
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  async function handleAgree() {
    setBusy(true);
    try {
      await acceptConsent();
      setAccepted(true);
    } finally {
      setBusy(false);
    }
  }

  function handleOpenOptions() {
    void chrome.runtime.openOptionsPage();
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-2xl">
        <Card className="border-amber-200/80 shadow-md">
          <CardHeader className="space-y-3">
            <div className="flex items-center justify-between">
              <Badge
                variant="outline"
                className="gap-1.5 border-amber-300 bg-amber-50 text-amber-900"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-amber-700" />
                First-Run Privacy Notice
              </Badge>
              <span className="text-xs font-medium text-muted-foreground">
                Sidequest: stay on your main quest
              </span>
            </div>
            <CardTitle className="text-2xl">Before you start focusing</CardTitle>
            <CardDescription className="text-sm text-slate-600">
              Sidequest only turns on tracking, prompts, blocking, and schedules after you review
              what is recorded below and click <strong>I agree</strong>.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-5 text-sm leading-relaxed text-slate-700">
            <div className="rounded-lg border bg-white p-4 space-y-2">
              <h2 className="font-semibold text-slate-900">What is recorded</h2>
              <ul className="list-disc space-y-1.5 pl-5 text-xs sm:text-sm">
                <li>
                  <strong>Active-session website domains &amp; time:</strong> While a focus session
                  is active (and you are not idle/locked), Sidequest records the normalized domain
                  name of the active tab (such as <code>youtube.com</code> or{' '}
                  <code>leetcode.com</code>) and how long you spend in Goal, Break, or Distraction
                  categories.
                </li>
                <li>
                  <strong>Your settings &amp; reasons:</strong> Saved goals, blocked website list,
                  daily break allowance, warning/block limits, personal message, schedules, XP, and
                  any reasons you type for overrides or ending a blocked session early.
                </li>
                <li>
                  <strong>What is never recorded:</strong> Full page URLs, search queries, form
                  inputs, and page contents are never written to history. Incognito history is never
                  saved.
                </li>
              </ul>
            </div>

            <div className="rounded-lg border bg-white p-4 space-y-2">
              <h2 className="font-semibold text-slate-900">
                Why it is recorded &amp; where it stays
              </h2>
              <p className="text-xs sm:text-sm">
                This data is used solely to run your focus timers, show in-page warning toasts or
                block screens on listed distracting sites, enforce your daily break allowance, and
                build your daily and 7-day browser-time reports. Everything stays{' '}
                <strong>100% on your device</strong> in Chrome storage and IndexedDB — nothing is
                sent to any server, shared, or sold.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
              <a
                href="https://sidequest.algoakshay.com/privacy.html"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 underline underline-offset-4 hover:text-slate-950"
              >
                Read full Privacy Policy &amp; Limited Use disclosure
                <ExternalLink className="h-3.5 w-3.5" />
              </a>

              {loading ? (
                <span className="text-xs text-muted-foreground">Checking status...</span>
              ) : accepted ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" />
                    Consent saved
                  </span>
                  <Button type="button" size="sm" onClick={handleOpenOptions}>
                    Open Settings
                  </Button>
                </div>
              ) : (
                <Button type="button" onClick={() => void handleAgree()} disabled={busy}>
                  I agree
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
