# Chrome Web Store Listing & Permission Justifications — Sidequest

## Extension name

Sidequest: stay on your main quest

## Short description (<= 132 chars)

Stay on your main quest with gentle focus prompts, a daily break allowance, and browser-time reports. All data stays local.

## Detailed store description

Sidequest helps students and working professionals stay on their main quest without harsh all-or-nothing blocking.

**How it works**

- **Multiple goals & schedules:** Save, rename, and delete goals, or set recurring weekly schedules that start focus sessions automatically.
- **Set your quest & duration:** Start a focus session (up to 24 hours) from the popup, pause or resume anytime, and track time left.
- **Gentle focus check:** When you open a listed distracting site during a session, Sidequest asks whether you are taking a **Designated break**, using the site **For my goal**, visiting **Not planned**, or want to **Take me back**.
- **Daily break allowance:** Set a daily leisure allowance that resets automatically at local midnight. Breaks within your allowance are never penalised.
- **Escalating reminders & block:** Unplanned visits add to a single session distraction clock—reminding you at 5 and 10 minutes, and blocking listed sites at 15 minutes until the session ends (unless you take a break or type a goal reason).
- **Daily browser-time report & local XP:** Review your goal, leisure, and distraction browser time, top distracting sites, rule-based habit suggestions (after 3 days of data), XP, level, and daily streak.

**Private by design**

- 100% local in your browser—no backend, no accounts, no analytics, and no AI/page scraping.
- Only domains (never full URLs or page contents) are saved in history.
- Incognito tabs are never tracked.
- Includes a one-click **Delete all data** reset in Options.

_(Note: Only browser time is measured; work in other desktop apps is not counted.)_

---

## Permission justifications (for Chrome Web Store Privacy Practices form)

1. **`storage`**
   Used to save the user's blocked site list, daily break allowance, active focus/break state, and XP in `chrome.storage.local`, and to hold temporary tab return URLs in `chrome.storage.session` while the prompt or block page is open without writing full URLs to history.

2. **`alarms`**
   Used to end focus sessions and designated breaks reliably when their timer finishes, fire 5/10/15-minute distraction reminders/blocks, and run a periodic tracking heartbeat so stale segments recover cleanly if the service worker restarts.

3. **`tabs`**
   Used to check the active tab's domain and audio state (`audible`) during a focus session, redirect tabs on listed distracting sites to the extension's prompt or block pages via `chrome.tabs.update`, and return those tabs to their original URL when a session ends.

4. **`idle`**
   Used to detect when the computer is locked or idle for 60 seconds (with no audio playing in the active tab) so idle/away time is not counted in focus reports.

5. **`notifications`**
   Used to notify the user at 5 and 10 minutes of unplanned distraction, when listed sites are blocked at 15 minutes, and when a designated break ends with no remaining daily allowance.
