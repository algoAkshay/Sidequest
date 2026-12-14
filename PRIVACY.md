# Privacy Policy — Sidequest

**Last updated:** 14 December 2026

Sidequest: stay on your main quest is designed to keep all of your data strictly private on your own device.

## What data is stored

- **Settings:** Your blocked site domains, daily leisure break allowance, XP, and active session/break state are stored locally using `chrome.storage.local`.
- **Activity history:** Session records, domain-level time segments (`goal`, `leisure`, `distraction`), and event timestamps (`reminder`, `block`, `break`, `override`) are stored locally in your browser using IndexedDB.
- **Temporary navigation state:** Full return URLs used to send a tab back to the page you opened (or back to the previous page) are held only temporarily in `chrome.storage.session` while the prompt or block screen is open, and are never written to history.

## What is NOT collected

- No full URLs, search queries, form inputs, or page contents are stored in history.
- No incognito browsing history is ever saved (even if **Allow in Incognito** is enabled in Chrome so prompts and blocks apply in incognito windows).
- No analytics, telemetry, ads, or third-party trackers are included.
- No data is ever sent to any external server or third party.

## Deleting your data

You can permanently delete all stored settings, history, XP, and active timers at any time using the **Delete all data** button on the extension's Options page, or by uninstalling the extension.
