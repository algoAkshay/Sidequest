<p align="center">
  <img src="src/public/icon/128.png" alt="Sidequest icon" width="96" height="96" />
</p>

<h1 align="center">Sidequest: stay on your main quest</h1>

<p align="center">
  A local-first Chrome extension (Manifest V3) built with WXT, React, TypeScript, Tailwind CSS, shadcn/ui, and Dexie to help students and working professionals stay focused without harsh all-or-nothing blocking.
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/sidequest-stay-on-your-ma/bnmlopalbghmhleeoaminffjklephchl"><strong>Chrome Web Store</strong></a> ·
  <a href="https://sidequest.algoakshay.com"><strong>Website</strong></a> ·
  <a href="https://sidequest.algoakshay.com/privacy.html"><strong>Privacy Policy</strong></a> ·
  <a href="docs/STORE_LISTING.md"><strong>Store Listing</strong></a>
</p>

---

## Screenshots

|                     Focus Session Popup                      |                    Focus Check & Return to Goal                     |
| :----------------------------------------------------------: | :-----------------------------------------------------------------: |
| ![Sidequest Popup](docs/store-assets/screenshot-1-popup.png) | ![Sidequest Focus Check](docs/store-assets/screenshot-2-prompt.png) |

|                     Daily Report & 7-Day Trends                      |                   Settings, Presets & Schedules                   |
| :------------------------------------------------------------------: | :---------------------------------------------------------------: |
| ![Sidequest Daily Report](docs/store-assets/screenshot-3-report.png) | ![Sidequest Settings](docs/store-assets/screenshot-4-options.png) |

---

## Features

- **First-run privacy consent:** Opens `consent.html` on install and keeps tracking, prompts, blocking, and schedules disabled until you click **I agree**.
- **Focus sessions & schedules:** Start sessions up to 24 hours (`HH:MM:SS`) with pause/resume, multiple saved goals, and recurring weekly schedules (including cross-midnight and overlap validation).
- **Gentle focus check & Return to goal:** Prompts on listed distracting sites with **Designated break**, **This is for my goal**, **Not planned**, or **Back to [Your Site]** (preserved across tab reloads and service worker restarts).
- **In-page top-right warning toasts:** Lightweight Shadow DOM reminders appear in the top-right corner of distracting tabs at your configured warning thresholds (via narrowly scoped domain-specific optional host permissions) without stealing focus, before blocking at the final threshold.
- **Daily break allowance:** Resets automatically at local midnight and splits breaks across midnight cleanly.
- **Daily browser-time report & local XP:** Category and per-goal breakdowns, top distracting sites, 7-day trends chart, rule-based habit suggestions (after 3 days of data), local XP/level/streaks, and one-click **Delete all data**.
- **Privacy by design:** 100% local in your browser (`chrome.storage.local`, `chrome.storage.session`, IndexedDB). Incognito listed sites are blocked directly without a prompt, and incognito history is never saved.

---

## Project Structure

```text
Sidequest/
├── src/                    # Chrome extension source (WXT srcDir)
│   ├── core/               # Pure TypeScript domain logic & Vitest unit tests
│   ├── storage/            # Typed chrome.storage, permissions & Dexie IndexedDB layer
│   ├── background/         # Service worker tracking, rules, scheduler & toast injector
│   ├── entrypoints/        # WXT entrypoints (background, popup, options, prompt, block, report, consent)
│   ├── ui/                 # React UI & shadcn/ui components
│   └── public/icon/        # 128x128 extension icon
├── website/                # Astro landing page & Privacy Policy (https://sidequest.algoakshay.com)
├── docs/                   # Specification, Privacy Policy, Chrome Web Store listing & screenshots
│   ├── PLAN.md
│   ├── PRIVACY.md
│   ├── STORE_LISTING.md
│   └── store-assets/
└── README.md
```

---

## Development & Build

```bash
npm install
npm test             # Vitest unit & integration tests
npm run typecheck    # Strict TypeScript check
npm run lint         # ESLint
npm run format:check # Prettier check
npm run build        # Production MV3 build in .output/chrome-mv3
npm run zip          # Package Chrome Web Store zip
```

### Development fast-timer build (1/2/3 min instead of 5/10/15 min)

```powershell
$env:VITE_DEV_FAST_THRESHOLDS='true'; npm run build
```

### Website (`website/`)

```bash
cd website
npm install
npm run dev          # Local preview
npm run build        # Production static build in website/dist
```

---

## Install

Install directly from the **[Chrome Web Store](https://chromewebstore.google.com/detail/sidequest-stay-on-your-ma/bnmlopalbghmhleeoaminffjklephchl)** or visit **[https://sidequest.algoakshay.com](https://sidequest.algoakshay.com)**.

### Loading Unpacked Locally (Development)

1. Run `npm run build`.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and select `.output/chrome-mv3`.
3. _(Optional)_ Open **Details** and enable **Allow in Incognito** to block listed sites there without a prompt (no incognito history is saved).
