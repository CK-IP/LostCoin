# LostCoin

An Android app for keeping track of credits, packs, balances, subscriptions, inventory and maintenance. See what's left and get phone reminders before things are due. Your items stay on your phone; the app works offline and has no internet permission.

## Install

1. On your phone, open https://github.com/CK-IP/LostCoin/releases/latest.
2. Download **LostCoin.apk** and open it.
3. When Android asks, allow **Install unknown apps** for your browser once.
4. Install LostCoin, then open it from its icon.

Web version only (the phone app is not affected): it shares its browser storage with every site at `ck-ip.github.io`. Do not publish another GitHub Pages site from the CK-IP account, because that site could read, change or delete LostCoin's items in that browser. The full rule is in [`docs/domain.md`](../docs/domain.md).

## Update

Download the newer **LostCoin.apk** from the same release page and install the newer file over the old one. Never uninstall first, because uninstalling deletes your items.

## Reminders

In LostCoin's **Settings**, choose the alert time (9:00 AM by default). Choose how many days before the due date to be reminded for each item. Allow notifications when asked. If LostCoin asks for permission to send reminders at the exact time, allow it in the phone's Settings.

## Backup

Android can back up LostCoin's items to your Google account. Turn it on or off in the phone's **Settings › Google › Backup**.

## Signing key

The release key lives only in the repository's Actions secrets and in the owner's password manager. If it is lost, updates need an uninstall, which deletes your items.

## Publishing

Every pull request runs the full checks and builds an unsigned Android app through `.github/workflows/android.yml` ("Android app"). On a push to `main`, after those checks pass, the workflow builds a signed app and publishes **LostCoin.apk** in a GitHub release. The tag includes the version in `package.json` and the workflow run number. The repository's Actions secrets must contain `LOSTCOIN_KEYSTORE_BASE64`, `LOSTCOIN_KEYSTORE_PASSWORD`, `LOSTCOIN_KEY_ALIAS` and `LOSTCOIN_KEY_PASSWORD`.

The web version still publishes to https://ck-ip.github.io/LostCoin/ through `.github/workflows/pages.yml` on every push to `main` (or a manual run). It has no reminders and remains available for a later computer view. Its items stay in that browser; they do not sync with the phone. In the repository's Pages settings, select **GitHub Actions** as the source before the first run.

## Stack

Vite + React + TypeScript; IndexedDB via idb; Temporal plain calendar dates with a bundled temporal-polyfill fallback; Vitest with Testing Library and fake-indexeddb.

## Commands

From `lostcoin/`:

- `npm install` — install dependencies.
- `npm run dev` — development server.
- `npm run build` — production output in `dist/`.
- `npm run preview` — serve the production build locally.
- `npm run android:sync` — build the web app and copy it into the Android app.
- `npm run icons` — redraw the PNG icons from the coin drawings in `public/icons` (`app-icon.svg`, `coin.svg`).
- `npm test` — type check source and tests, then run Vitest (build first for the build checks).

From the repository root, build Android with `./lostcoin/android/gradlew -p lostcoin/android assembleRelease` after syncing (requires Java 21 and Android SDK platform 37.0 / build tools 37.0.0). Without signing settings this makes an unsigned APK for build checks. Release signing reads `LOSTCOIN_KEYSTORE_FILE`, `LOSTCOIN_KEYSTORE_PASSWORD`, `LOSTCOIN_KEY_ALIAS` and `LOSTCOIN_KEY_PASSWORD`; `LOSTCOIN_VERSION_CODE` sets the build number and `package.json` sets the version name. The release workflow supplies these settings.

From the repository root, run the full check: `sh lostcoin/test.sh`. It runs npm ci, the production build, TypeScript, and all tests.

## Modules and rules

- `src/domain/items.ts`: pure item validation, exact cents/count math, entry planning, and Temporal schedules (currentPeriod, remaining, dueDate, isExpired, overdueSince, isOverdue, statusText and sortForHome). Optional date arguments default to local today.
- `src/storage/store.ts`: IndexedDB item upserts, append-only entries in insertion order, and transactional item/log deletion. Persisted records use field allow-lists.
- `src/domain/reminders.ts`: plans phone reminders, limited to 400 pending notifications.
- `src/native/native.ts` and `src/native/capacitor.ts`: phone notification permissions, scheduling and app lifecycle.
- `capacitor.config.ts` and `android/`: Capacitor configuration and the Android app.
- `src/ui/App.tsx`: labelled forms, item details, log, editing, and native confirmation dialogs. Negative totals remain visible in red after confirmation.
- `public/sw.js`: handwritten service worker; caches the HTML and its hashed local assets during installation, caches same-origin GET responses, and removes old app caches on activation. Pages load network-first with the cached copy as offline fallback; bumping the cache version drops old caches.

Dollar amounts are integer cents; pack/inventory amounts are integer counts. Entries are append-only and retain their original remaining-after when an item's starting amount changes. Dates are ISO YYYY-MM-DD calendar strings. Maintenance records done dates; subscriptions store a price and next charge date without a spending log.

No secrets: use nicknames and amounts only. Do not put sensitive details in names or notes. No external network services, analytics, CDN assets, or remote fonts are used; the service worker only caches files from the app's own origin. Uninstalling the Android app deletes its items. In the web version, clearing browser storage removes its items; serve production over a secure origin (or localhost) for service worker support.

Schedules: credits reset on fixed dates, subscriptions charge again, and inventory and maintenance come due on fixed or rolling schedules. The full rules are in `../docs/domain.md`.
