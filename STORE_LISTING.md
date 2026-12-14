# Chrome Web Store Listing & Submission Guide — Sidequest

## Extension name

Sidequest: stay on your main quest

## Summary (123 / 132 characters max)

Stay on your main quest with gentle focus prompts, a daily break allowance, and browser-time reports. All data stays local.

## Category

Productivity

## Single purpose statement

Help users stay focused on their study or work goals during browser sessions by prompting, warning, and blocking user-configured distracting websites and summarizing local browser time.

## Detailed store description

Sidequest helps students and working professionals stay on their main quest without harsh all-or-nothing blocking.

**How it works**

- **First-run privacy consent:** On install, Sidequest explains what is recorded and waits for your explicit "I agree" click before enabling any tracking, prompts, blocking, or schedules.
- **Multiple goals & recurring schedules:** Save, rename, and delete goals, or set weekly schedules that start focus sessions automatically.
- **Set your quest & duration:** Start a focus session (up to 24 hours) from the popup, pause or resume anytime, and see time left as HH:MM:SS.
- **Gentle focus check:** When you open a listed distracting site during a session, Sidequest asks whether you are taking a **Designated break**, visiting **For my goal**, opening **Not planned**, or want to **Back to [Your Site]**.
- **Daily break allowance:** Set a daily leisure allowance (resets at local midnight). Breaks within your allowance are never penalised.
- **Top-right in-page warning toasts & configurable limits:** Choose Gentle, Normal, Strict, or Custom warning and block thresholds (0–3 warnings + block time) and add a personal reminder message. Unplanned distraction time shows lightweight, dismissible top-right toasts before blocking at your final threshold.
- **Block screen & Return to goal:** At the block threshold, listed sites are blocked until the session ends—with a dynamic **Back to [Your Study Site]** button, a break option (if allowance remains), or a typed-reason override.
- **Daily & 7-day browser-time reports:** View goal, leisure, and distraction browser time, top distracting sites, per-goal breakdowns, 7-day trends, rule-based habit suggestions (after 3 days of data), local XP, level, and streaks.

**Private by design**

- 100% local in your browser—no backend server, no accounts, no analytics, and no data selling or sharing.
- Only normalized domain names (never full URLs or page contents) are saved in activity history.
- If you enable **Allow in Incognito** in Chrome, listed distracting sites are blocked there directly without a prompt, and no incognito browsing history is ever saved.
- Includes a one-click **Delete all data** reset in Options.

_(Note: Only Chrome browser time is measured; activity in other desktop apps is not counted.)_

---

## Permission justifications (for Chrome Web Store Privacy Practices tab)

1. **`storage`**  
   Saves user settings (blocked domains, daily break allowance, distraction thresholds, personal message, idle timeout), saved goals, recurring schedules, first-run consent state, XP, and active session/break state in `chrome.storage.local`. Temporarily stores tab return targets in `chrome.storage.session` while a prompt or block screen is open without writing full URLs to permanent history.

2. **`alarms`**  
   Triggers session and designated-break completion reliably when timers end, fires warning/block threshold checks, runs a 30-second tracking heartbeat for stale-segment recovery, and triggers recurring scheduled focus sessions.

3. **`tabs`**  
   Checks the active tab's domain and `audible` state during active sessions, redirects tabs on listed distracting sites to the extension's prompt or block screens via `chrome.tabs.update`, and returns users to their previous safe URL or study tab.

4. **`idle`**  
   Detects when the computer is locked or idle for the user's configured timeout (1–10 minutes, unless audio is playing in the active tab) so away time is not counted in focus reports.

5. **`notifications`**  
   Sends notifications when scheduled sessions start or skip, when a designated break ends with no daily allowance remaining, and as a fallback distraction reminder when optional per-domain in-page toast permission has not been granted.

6. **`scripting`**  
   Injects a lightweight, non-focus-stealing Shadow DOM warning toast in the top-right corner of the active distracting webpage when warning thresholds are reached.

7. **Optional Host Permissions (`optional_host_permissions`: `https://*/*`, `http://*/*` scoped at runtime per configured domain)**  
   No host permissions are requested at install time. When the user adds a distracting domain in Options (or clicks "Not planned" on a prompt), Sidequest requests access strictly for that specific domain (e.g., `reddit.com` and `*.reddit.com`) solely to inject the top-right warning toast. Access is removed if the domain is deleted from the blocked list.

---

## Chrome Web Store Data Disclosure Answers

- **Single purpose:** Yes — focus-session management, distraction prompting/toast/blocking, and local browser-time reporting.
- **Data collected (stored locally on device only, never transmitted):**
  - **Web history:** Checked — _Normalized domain names visited during active focus sessions only (e.g., `youtube.com`). Never includes full URLs, search queries, or incognito history._
  - **User activity:** Checked — _Browser active/idle/audible time segments (`goal`, `leisure`, `distraction`), session/break timestamps, and local button clicks (`reminder`, `block`, `break`, `override`)._
  - **Personally identifiable information / Health / Financial / Authentication / Communications / Location / Website content:** **Not collected.**
- **Data usage certifications:**
  - Data is **not** sold to third parties.
  - Data is **not** used or transferred for purposes unrelated to the extension's single purpose.
  - Data is **not** used or transferred to determine creditworthiness or for lending purposes.
  - Complies with the Chrome Web Store User Data Policy, including **Limited Use** requirements.
- **Privacy Policy URL:** `https://sidequest.algoakshay.com/privacy.html`
- **Contact email:** `algoakshay07@gmail.com`
