# LostCoin

A phone-first, local web app for credits, packs, balances, subscriptions, inventory, and maintenance. Data stays in this browser on this device. Fixed and rolling schedules are calculated locally; no sync yet.

## Install on your Android phone

1. Open https://ck-ip.github.io/LostCoin/ in Chrome.
2. Tap **Install** or **Add to Home screen** in Chrome's menu and follow the prompt.
3. Open LostCoin from its icon.

LostCoin works offline after the first visit finishes loading. New versions arrive on their own next time you're online. Your items stay on the phone, including when the app updates.

To check it on your phone: install, turn on airplane mode, record a spend, then close and reopen LostCoin to see that it stayed saved.

## Publishing

Every push to `main` runs the full checks and publishes `lostcoin/dist` to GitHub Pages through `.github/workflows/pages.yml`. In the repository's Pages settings, select **GitHub Actions** as the source before the first run. The workflow can also be run manually.

## Stack

Vite + React + TypeScript; IndexedDB via idb; Temporal plain calendar dates with a bundled temporal-polyfill fallback; Vitest with Testing Library and fake-indexeddb.

## Commands

From `lostcoin/`:

- `npm install` — install dependencies.
- `npm run dev` — development server.
- `npm run build` — production output in `dist/`.
- `npm run preview` — serve the production build locally.
- `npm run icons` — redraw the PNG icons from the coin drawings in `public/icons` (`app-icon.svg`, `coin.svg`).
- `npm test` — type check source and tests, then run Vitest (build first for the build checks).

From the repository root, run the full check: `sh lostcoin/test.sh`. It runs npm ci, the production build, TypeScript, and all tests.

## Modules and rules

- `src/domain/items.ts`: pure item validation, exact cents/count math, entry planning, and Temporal schedules (currentPeriod, remaining, dueDate, isExpired, overdueSince, isOverdue, statusText and sortForHome). Optional date arguments default to local today.
- `src/storage/store.ts`: IndexedDB item upserts, append-only entries in insertion order, and transactional item/log deletion. Persisted records use field allow-lists.
- `src/ui/App.tsx`: labelled forms, item details, log, editing, and native confirmation dialogs. Negative totals remain visible in red after confirmation.
- `public/sw.js`: handwritten service worker; caches the HTML and its hashed local assets during installation, caches same-origin GET responses, and removes old app caches on activation. Pages load network-first with the cached copy as offline fallback; bumping the cache version drops old caches.

Dollar amounts are integer cents; pack/inventory amounts are integer counts. Entries are append-only and retain their original remaining-after when an item's starting amount changes. Dates are ISO YYYY-MM-DD calendar strings. Maintenance records done dates; subscriptions store a price and next charge date without a spending log.

No secrets: use nicknames and amounts only. Do not put sensitive details in names or notes. No external network services, analytics, CDN assets, or remote fonts are used; the service worker only caches files from the app's own origin. Clearing browser storage removes data. Serve production over a secure origin (or localhost) for service worker support.

Schedules: credits reset on fixed dates, subscriptions charge again, and inventory and maintenance come due on fixed or rolling schedules. The full rules are in `../docs/domain.md`.
