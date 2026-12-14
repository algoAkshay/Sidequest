# Privacy Policy — Sidequest

**Last updated:** 14 December 2026  
**Contact email:** algoakshay07@gmail.com

Sidequest: stay on your main quest runs completely inside your Chrome browser on your own device. Before Sidequest tracks any domains, displays prompts/blocks, or runs schedules, you must review and accept the first-run consent notice.

## 1. Data Collected

Sidequest collects and stores only what is needed for its local focus features:

- **Website domains & time spent:** While a focus session is active (and you are not idle or locked), Sidequest records only the normalized domain name of the active tab in a focused window (for example, `youtube.com` or `leetcode.com`) and the time spent in `goal`, `leisure` (break), or `distraction` categories.
- **Goals & session records:** Your saved goal names/IDs, session start/end timestamps, planned length, completion status, XP, and event timestamps (`reminder`, `block`, `break`, `override`).
- **Typed reasons:** Any brief reason you voluntarily type when choosing **Continue for my goal** on a blocked site or when ending a blocked session early.
- **Settings & schedules:** Your blocked site list, daily break allowance, distraction warning/block limits, personal message, idle timeout, recurring weekly schedules, and first-run consent state.
- **Temporary navigation state:** While a prompt or block screen is open, Chrome holds the tab's return URL temporarily in `chrome.storage.session` so the **Back to [Site]** button (or session-end restore) can return you to your previous safe page or tab. These URLs are never written to permanent history.

## 2. How Data Is Used

Your data is used exclusively on your device to:

- Run focus sessions, countdown timers, pause/resume states, and recurring schedules.
- Show prompts, top-right in-page warning toasts, or block screens on sites you configured.
- Enforce your daily break allowance and calculate daily/7-day browser-time reports, streaks, local XP, and rule-based suggestions (after 3+ days of recorded data).

## 3. Storage, Sharing, and Selling

- **Local-only storage:** All data stays on your device in `chrome.storage.local`, `chrome.storage.session`, and IndexedDB. Sidequest has no backend server, no user accounts, no ads, and no analytics/telemetry.
- **No sharing or selling:** Sidequest never sells, rents, transfers, or shares any user data with any third party.

## 4. Incognito Mode

By default, Sidequest does not run in Incognito windows. If you explicitly turn on **Allow in Incognito** in `chrome://extensions`, listed distracting sites are **blocked directly without a prompt**, and **no incognito browsing history is ever saved**.

## 5. Permissions Used

- **`storage`:** Saves settings, goals, schedules, consent state, active session/break timers, and XP in `chrome.storage.local`, and holds temporary tab return URLs in `chrome.storage.session`.
- **`alarms`:** Schedules reliable completion timers for sessions and designated breaks, distraction warning/block thresholds, tracking heartbeats, and recurring schedules.
- **`tabs`:** Checks the active tab's domain and audio (`audible`) state during active sessions, opens prompt/block screens on listed sites, and returns tabs to your previous safe page or study tab.
- **`idle`:** Detects when the computer is locked or idle for your configured timeout (when no audio is playing) so away time is not counted.
- **`notifications`:** Sends scheduled session start/skip alerts, break-end alerts, and fallback warning reminders if in-page toast access has not been granted.
- **`scripting`:** Injects the lightweight, non-focus-stealing top-right warning toast into the active distracting webpage when warning thresholds are reached.
- **Optional site access (`optional_host_permissions`):** Requested strictly per configured distracting domain (for example `reddit.com`) only when you add a site or allow toast warnings—never requested for all websites at install time, and used solely to display the warning toast on those domains.

## 6. Chrome Web Store Limited Use Statement

Sidequest's use and transfer of information received from Google/Chrome APIs adheres to the Chrome Web Store User Data Policy, including the **Limited Use** requirements. All data accessed by Sidequest is processed locally on your device solely to provide and improve user-facing focus-tracking and distraction-management features; it is never sold, transferred to third parties, or used for advertising, profiling, or creditworthiness.

## 7. Deleting Your Data

You can permanently delete all stored goals, blocked sites, schedules, session history, typed reasons, XP, and consent state at any time by clicking **Delete all data** on the Sidequest Settings (Options) page, or by uninstalling the extension from Chrome.

## 8. Contact

If you have questions about this Privacy Policy, contact: **algoakshay07@gmail.com**
