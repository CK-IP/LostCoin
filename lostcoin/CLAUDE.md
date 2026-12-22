# LostCoin development

Read `../docs/domain.md` for terminology and owner rules. Work in this app directory; never change the locked acceptance tests in `tests/`.

Stack: Vite + React + TypeScript, IndexedDB through idb, Temporal.PlainDate with a locally bundled temporal-polyfill fallback, Vitest + Testing Library + fake-indexeddb. Plain CSS and system fonts.

Commands from `lostcoin/`: `npm install`, `npm run dev`, `npm run build`, `npm run preview`, `npm test`. Build before npm test because build acceptance tests inspect dist. Full check from repository root: `sh lostcoin/test.sh` (npm ci, production build, tsc --noEmit, Vitest).

Key modules:

- `src/domain/items.ts`: pure validation (including item reminder choices), allow-listed records, cents/count math, immutable entry planning, and Temporal calendar schedules. Exports Schedule, currentPeriod, remaining, dueDate, isExpired, overdueSince, isOverdue, statusText and sortForHome; optional date arguments default to local today. Shared effectiveSchedule, occurrence and occurrenceIndex helpers preserve anchors for calendar planning.
- `src/domain/calendar.ts`: pure event planning for due dates and fixed occurrences over 12 months, stable event IDs and titles, and timezone-aware reminder minutes with the Google four-week cap. Exports REMINDER_DAYS, reminderMinutes and plannedEvents; no network calls.
- `src/storage/store.ts`: IndexedDB version 2 upserts and append-only logs, insertion ordering, transactional cascade deletion, and merged device settings in a single fixed-key record. Upgrades preserve existing items and entries.
- `src/ui/App.tsx`: React screens and forms, including item reminder checkboxes and local Settings (alert time, Google app ID and setup address), with useId labels and native dialog.showModal confirmations. Connect Google is a placeholder for milestone 2.
- `public/sw.js`: handwritten offline app shell cache, including Vite hashed assets. Pages and un-hashed files (manifest, icons) load network-first (new releases arrive when online; the cached copy is the offline fallback); a new page becomes the offline page only after its hashed assets are cached; files under `assets/` are cache-first. Bumping the cache version drops old caches.
- `public/manifest.webmanifest`: install metadata with relative paths; `scripts/make-icons.mjs` regenerates local PNG icons via `npm run icons`.
- `vite.config.ts`: `base: './'` keeps assets and worker registration relative for GitHub Pages and local previews.
- `../.github/workflows/pages.yml`: Node 26 full check before publishing `dist` to GitHub Pages on pushes to main or manual runs.

Amounts are integer cents for dollars and integer counts for pack/inventory. Entries store remaining-after at creation; editing start changes only the current total. Never edit/delete individual entries. Maintenance has done dates and no amounts; subscriptions have price + next charge date and no log actions. Store dates as ISO YYYY-MM-DD strings and use Temporal plain dates for comparisons.

No secrets or sensitive identifiers; only nicknames, amounts, and optional ordinary notes. No runtime external network calls, external scripts/fonts, telemetry, or CDN polyfills. The service worker caches same-origin app files only. Persistence is per browser/device with no sync.

Schedule rules (which kinds repeat, fixed vs rolling, overdue, expired, done-early, late entries) live in `../docs/domain.md`; in code they come from the RULES table and the schedule helpers in `src/domain/items.ts` (presets: `scheduleFromChoice` / `choiceFromSchedule`).
