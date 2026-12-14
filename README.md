# Sidequest: stay on your main quest

A Chrome (Manifest V3) extension built with WXT, React, TypeScript, Tailwind CSS, shadcn/ui, and Dexie that helps students and working professionals stay on their main quest without harsh all-or-nothing blocking.

All data stays local in the browser—no backend, no accounts, no telemetry, and no host permissions.

## Features

- **Multiple goals & schedules:** Save, rename, and delete goals; pick or create one from the popup; configure recurring weekly schedules with cross-midnight and overlap handling.
- **Timestamp-driven focus sessions:** Up to 24 hours (`HH:MM:SS`), pause/resume without losing time, and automatic completion via `chrome.alarms`.
- **Gentle focus check:** Prompts on listed distracting sites with **Designated break**, **This is for my goal**, **Not planned**, or **Take me back** (without prompt loops).
- **Daily leisure break allowance:** Resets automatically at local midnight (splits midnight-crossing breaks accurately); breaks within allowance are never penalised.
- **Escalating distraction clock:** Sums unplanned time across listed sites per session—reminding at 5 and 10 minutes, and blocking at 15 minutes until the session ends.
- **Daily report, weekly trends & local XP:** Browser-time breakdown by category and by goal, 7-day trends chart, top distracting sites, rule-based suggestions after 3 days of data, XP/levels/streaks, and one-click **Delete all data**.

## Scripts

```bash
npm install
npm test            # Vitest unit & storage integration tests
npm run typecheck   # Strict TypeScript check
npm run lint        # ESLint
npm run format:check
npm run build       # Production MV3 build in .output/chrome-mv3
npm run zip         # Package extension zip
```

### Development fast-timer build (1/2/3 min instead of 5/10/15 min)

```powershell
$env:VITE_DEV_FAST_THRESHOLDS='true'; npm run build
```

## Loading unpacked in Chrome

1. Run `npm run build`.
2. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `.output/chrome-mv3`.
3. _(Optional)_ Open **Details** and enable **Allow in Incognito** to apply prompts and blocks in incognito windows (incognito history is never saved).
