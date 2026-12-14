# Sidequest (formerly Digital Discipline): v1 build plan

Updated 14 December 2026. Paste or attach this file in any new chat or coding agent as the project context. Items marked **(default)** are proposals that can still be changed.

## 1. Overview
A Chrome extension that helps people stay on their study or work goal.

- **Owner:** Akshay
- **Users:** school students, college students and working professionals
- **No backend:** all data stays in the user's browser
- **No AI, API keys or page scraping in v1:** it uses the user's site list and the user's own answers
- **Local motivation:** XP and levels only, with no leaderboard or friend features
- **Build tool:** Antigravity. Working v1 in one focused day, store polish on day two
- **Positioning:** similar extensions exist, so do not describe this as a new idea

## 2. How it behaves
The extension stays silent until the user opens a listed distracting site during a focus session. It then asks what they are doing.

| Answer | What happens | Counted as |
|---|---|---|
| Designated break | User picks the minutes; no interruptions until it ends | Leisure, from the daily allowance |
| This is for my goal | Trusted; the site opens | Goal time |
| Not planned | The site opens and the distraction clock runs | Distraction |
| Take me back | Returns to the previous page | Nothing |

**Distraction clock**
1. 5 minutes: first reminder
2. 10 minutes: second reminder
3. 15 minutes: block listed sites and ask the user to return to the goal

Time adds up across all listed sites in a session, so switching sites does not reset it.

**Break allowance**
- A request longer than what remains gets only what remains.
- When the allowance runs out, the break option disappears and further leisure is distraction.
- If it runs out during a break, tell the user and start the distraction clock.
- It resets at local midnight.
- A break within the allowance is never penalised.

## 3. Features
| Area | v1 | Later |
|---|---|---|
| Setup | Multiple goals, schedules, session length, sites, daily allowance | — |
| Focus | Start, pause, end; prompt, reminders, block | Smarter YouTube handling |
| Report | Goal, leisure and distraction time; per-goal totals; weekly trends; top sites; reminders, blocks, "for my goal" time | — |
| Suggestions | One or two rules after 3 days of data | More patterns |
| Motivation | XP, level, streak, encouragement, mild penalties | Badges |
| Data | Delete all data | Export, sync |

**Suggestion rules**
- Distraction bunches at one time of day: plan a break then.
- One site is over half of distraction: block it from the start of the session.
- Sessions are often abandoned: try a shorter session.

## 4. Tech stack
| Layer | Choice | When |
|---|---|---|
| Language | TypeScript, strict mode | Day 1 |
| Framework | WXT, Manifest V3 | Day 1 |
| UI | React, Tailwind, shadcn/ui | Day 1 |
| Settings and live state | `chrome.storage` | Day 1 |
| History | IndexedDB with Dexie | Day 1 |
| Unit tests | Vitest | Day 1 |
| Code quality | ESLint, Prettier | Day 1 |
| Data validation | Zod | Day 2 |
| Browser tests | Playwright | Day 2 |
| CI | GitHub Actions: type check, lint, test, zip | Day 2 |

Do not add Redux, Next.js, GraphQL, Docker or a server.

## 5. Architecture
**Chrome APIs:** `tabs`, `windows`, `idle`, `alarms`, `notifications`.

**Permissions:** `storage`, `tabs`, `idle`, `alarms`, `notifications`. No host permissions.

**Prompt and block screens:** extension pages opened with `tabs.update`. This also catches tabs that are already open. The trade-off is that a page may flash briefly.

- Keep the return URL only temporarily in `chrome.storage.session`, never in history.
- Remember the answer for that tab and site, so returning to the page does not prompt again in a loop.

**Modules**
- `core/`: pure functions for classification, distraction clock, allowance, XP and suggestions. No Chrome APIs.
- `background/`: service worker that turns browser events into calls to `core/`
- `storage/`: settings, session state, Dexie database
- `ui/`: popup, options, prompt, block and report pages

## 6. Tracking rules
- Count only the active tab in a focused window.
- Stop when the laptop is locked, or idle for 60 seconds with no audio playing in the tab.
- Compute durations from timestamps, never from a running timer.
- Persist the open segment and a heartbeat. After a restart, close a stale segment at the last heartbeat.
- Split segments at midnight. Do not track incognito.

## 7. Stored data
- `segments`: id, sessionId, domain, start, end, category (goal, leisure, distraction)
- `sessions`: id, goal, plannedMinutes, start, end, completed
- `events`: id, sessionId, type (reminder, block, break, override), time
- `settings`: blocked sites, allowance, XP, streak

Store domains only in history, never full URLs or page content.

## 8. Defaults
| Question | Default |
|---|---|
| Outside a focus session? | No prompts, blocking or tracking **(default)** |
| How long does "for my goal" last? | Until the user leaves that site or the session ends **(default)** |
| Can a blocked site be opened? | With a designated break, or "for my goal" plus a typed reason **(default)** |
| How long does a block last? | Until the session ends **(default)** |
| Break ends on a listed site? | Ask again **(default)** |
| XP | 1 per goal minute, +20 per completed session, -10 per block, never below 0 **(default)** |
| Level | Every 500 XP **(default)** |
| Streak | Consecutive days with at least one completed session **(default)** |

## 9. Build plan
| Step | Hours | Done when |
|---|---|---|
| 1. Setup | 1-2 | Popup and settings save and reload |
| 2. Tracking | 3-5 | Segments are correct after idle, minimise and worker restart |
| 3. Rules | 6-8 | Prompt, breaks, reminders and block follow this plan |
| 4. Report and XP | 9-10 | Totals match stored segments |
| 5. Testing | 11-12 | The test list passes |

**Start every new agent chat with**
```
You are helping me build Digital Discipline. The attached document is the spec.
Follow it exactly. If something is unclear or conflicts, ask before coding.
Keep logic in core/ as pure TypeScript with tests. Do only the step I name.
After the step, explain the design choices.
```

**Step prompts**
1. Set up WXT with React, TypeScript and Tailwind. Build the popup and options page for goal, session length, blocked sites and allowance.
2. Implement activity tracking using the tracking rules in the spec. Write tests for segment closing, idle, audio and midnight.
3. Implement the prompt page, designated breaks, the distraction clock and blocking. Test the 5, 10 and 15 minute rules with a fake clock.
4. Build the daily report, suggestion rules, XP, level and streak from stored data.
5. Review against the test list and permissions in the spec. Fix failures and remove anything unused.

## 10. Testing
- [ ] Minimising Chrome or switching apps stops the count
- [ ] Lock and idle stop the count
- [ ] A playing video counts without mouse movement
- [ ] Killing the service worker loses and duplicates nothing
- [ ] A break ending on a listed site asks again, or starts the clock if no allowance is left
- [ ] Switching between listed sites does not reset the clock
- [ ] An exhausted allowance removes the break option
- [ ] Delete all data clears everything

**Known limit:** only browser time is measured, so work in other apps is not counted.

## 11. Publishing
- [ ] Run `npx wxt zip`
- [ ] Prepare name, description, 128×128 icon and screenshots
- [ ] Host a privacy policy at a public URL, such as GitHub Pages
- [ ] Give a reason for each permission in the privacy form
- [ ] Submit and wait for review, often a few days
- [ ] Before targeting school students, check the store's and legal rules on children's data

**After launch:** give it to 10 people, then ask after a week who still has it on and why others removed it.

## 12. Status
- 14 December 2026: plan agreed. No code yet. Next: step 1.
- 14 December 2026: step 1 complete (WXT MV3 setup, pure `core/` logic & tests, `storage/` wrapper, background alarm lifecycle, popup & options UI). Next: step 2.
- 14 December 2026: steps 2–5 complete (Phases A–D: tracking & Dexie history, prompt/block/break rules & notifications, daily report/XP/streak/suggestions/delete-all-data, Section 10 tests, dev timer switch, icon, PRIVACY.md & store listing). Ready for manual testing & store submission.
- 14 December 2026: added multiple goals, 7-day weekly trends chart, and recurring schedules (`chrome.alarms`, cross-midnight, overlap rejection, and Delete all data reset).
- 14 December 2026: closed gap checks and renamed extension to **Sidequest: stay on your main quest**. Ready for `git push -u origin main`.
