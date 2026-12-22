# LostCoin development

Read `../docs/domain.md` for terminology and owner rules. Work in this app directory; never change the locked acceptance tests in `tests/`.

Stack: Vite + React + TypeScript, IndexedDB through idb, Temporal.PlainDate with a locally bundled temporal-polyfill fallback, Vitest + Testing Library + fake-indexeddb. Capacitor wraps the web app for Android. Plain CSS and system fonts.

Commands from `lostcoin/`: `npm install`, `npm run dev`, `npm run build`, `npm run preview`, `npm test`. Build before npm test because build acceptance tests inspect dist. Full check from repository root: `sh lostcoin/test.sh` (npm ci, production build, tsc --noEmit, Vitest).

Android: `npm run android:sync` builds and copies the web app; from the repository root, `./lostcoin/android/gradlew -p lostcoin/android assembleRelease` builds the APK (Java 21, Android SDK platform 37.0 / build tools 37.0.0).

Key modules:

- `src/domain/items.ts`: pure validation, allow-listed records, cents/count math, immutable entry planning, and Temporal calendar schedules. Exports Schedule, currentPeriod, remaining, dueDate, isExpired, overdueSince, isOverdue, statusText and sortForHome; optional date arguments default to local today.
- `src/domain/reminders.ts`: pure reminder planning, at most 400 pending phone notifications. Replace all reminders after changes and on app open/resume.
- `src/storage/store.ts`: IndexedDB upserts and append-only logs, insertion ordering, transactional cascade deletion; settings store persists the alert time (09:00 by default).
- `src/native/native.ts` + `src/native/capacitor.ts`: native interface and Capacitor implementation for notifications, exact-alarm settings, back button and resume.
- `capacitor.config.ts`: app identity, bundled web directory and notification icon. `android/`: Android wrapper, permissions, backup setting (allowBackup) and Gradle build.
- `src/ui/App.tsx`: React screens and forms, with useId labels and native dialog.showModal confirmations.
- `public/sw.js`: handwritten offline app shell cache, including Vite hashed assets. Pages and un-hashed files (manifest, icons) load network-first (new releases arrive when online; the cached copy is the offline fallback); a new page becomes the offline page only after its hashed assets are cached; files under `assets/` are cache-first. Bumping the cache version drops old caches.
- `public/manifest.webmanifest`: install metadata with relative paths; `scripts/make-icons.mjs` draws the PNG icons from the coin drawings `public/icons/app-icon.svg` (coin on dark green: home-screen, maskable, Apple) and `public/icons/coin.svg` (coin alone: browser tab) via `npm run icons`, using the dev-only `@resvg/resvg-js`. The top bar shows `src/ui/coin.svg`.
- `vite.config.ts`: `base: './'` keeps assets and worker registration relative for GitHub Pages and local previews.
- `../.github/workflows/android.yml`: full checks and unsigned APK on every pull request/push to main; signed GitHub release on main only. Signing reads `LOSTCOIN_KEYSTORE_FILE`, `LOSTCOIN_KEYSTORE_PASSWORD`, `LOSTCOIN_KEY_ALIAS`, `LOSTCOIN_KEY_PASSWORD`; CI decodes `LOSTCOIN_KEYSTORE_BASE64` from Actions secrets into runner temp and always deletes it. `LOSTCOIN_VERSION_CODE` comes from the run number; version name comes from `package.json`. Never commit keys or print secrets.
- `../.github/workflows/pages.yml`: Node 26 full check before publishing `dist` to GitHub Pages on pushes to main or manual runs.

Amounts are integer cents for dollars and integer counts for pack/inventory. Entries store remaining-after at creation; editing start changes only the current total. Never edit/delete individual entries. Maintenance has done dates and no amounts; subscriptions have price + next charge date and no log actions. Store dates as ISO YYYY-MM-DD strings and use Temporal plain dates for comparisons.

No secrets or sensitive identifiers; only nicknames, amounts, and optional ordinary notes. No runtime external network calls, external scripts/fonts, telemetry, or CDN polyfills. The service worker caches same-origin app files only. Android has no internet permission; phone notifications are Android-only. Persistence is per browser/device with no sync; Android backup may copy app data to the owner’s Google account according to phone settings.

Schedule rules (which kinds repeat, fixed vs rolling, overdue, expired, done-early, late entries) live in `../docs/domain.md`; in code they come from the RULES table and the schedule helpers in `src/domain/items.ts` (presets: `scheduleFromChoice` / `choiceFromSchedule`).
