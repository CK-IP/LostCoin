# LostCoin

A phone-first, local web app for credits, packs, balances, subscriptions, inventory, and maintenance. Data stays in this browser on this device. Fixed and rolling schedules are calculated locally; optional reminders sync to a separate Google Calendar.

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
- `npm run icons` — regenerate the local PNG icons with Node (no extra dependencies).
- `npm test` — type check source and tests, then run Vitest (build first for the build checks).

From the repository root, run the full check: `sh lostcoin/test.sh`. It runs npm ci, the production build, TypeScript, and all tests.

## Modules and rules

- `src/domain/items.ts`: pure item validation, exact cents/count math, entry planning, and Temporal schedules (currentPeriod, remaining, dueDate, isExpired, overdueSince, isOverdue, statusText and sortForHome). Optional date arguments default to local today.
- `src/storage/store.ts`: IndexedDB item upserts, append-only entries in insertion order, and transactional item/log deletion. Persisted records use field allow-lists.
- `src/ui/App.tsx`: labelled forms, item details, log, editing, and native confirmation dialogs. Negative totals remain visible in red after confirmation.
- `public/sw.js`: handwritten service worker; caches the HTML and its hashed local assets during installation, caches same-origin GET responses, and removes old app caches on activation. Pages load network-first with the cached copy as offline fallback; bumping the cache version drops old caches.

Dollar amounts are integer cents; pack/inventory amounts are integer counts. Entries are append-only and retain their original remaining-after when an item's starting amount changes. Dates are ISO YYYY-MM-DD calendar strings. Maintenance records done dates; subscriptions store a price and next charge date without a spending log.

No secrets: use nicknames and amounts only. Do not put sensitive details in names or notes. Only Google sign-in, Calendar and access revocation use external addresses, after you choose to connect. No analytics, CDN assets or remote fonts are used; the service worker only caches files from the app's own origin. Clearing browser storage removes data. Serve production over a secure origin (or localhost) for service worker support.

Schedules: credits reset on fixed dates, subscriptions charge again, and inventory and maintenance come due on fixed or rolling schedules. The full rules are in `../docs/domain.md`.

## Google Calendar reminders

Google setup is optional. Without a connection, LostCoin makes no Google requests and keeps working offline.

1. Open the Google Cloud console and create a project.
2. Enable the **Google Calendar API** for that project.
3. Configure the **OAuth consent screen** as **External**, keep it in **Testing** mode, and add your own Google account as a **test user**. Google will show an **unverified app** warning during sign-in; you can continue past it for your own app.
4. Go to **Credentials → Create OAuth client ID → Web application**. Set **Authorized JavaScript origin** to your site's origin (for example, `https://ck-ip.github.io`). Set **Authorized redirect URI** to the exact **Web address for Google setup** shown in LostCoin Settings, including its trailing slash.
5. Copy the Client ID into **LostCoin Settings → Google app ID**, choose **Save settings**, then **Connect Google**. Sign in with the account you added as a test user.

If your phone is signed in to more than one Google account, also type the account's email into **Google account email** in Settings (optional). LostCoin sends it to Google only as a sign-in hint so the right account is picked, including when access renews quietly. It is saved on this device only and can be changed any time, even while connected; clearing it removes it.

The app ID stays on this device and is never included in the code. Only the separate LostCoin calendar is touched. Each device creates its own LostCoin calendar; items and entries stay on that device. Access lasts about an hour and is renewed when the app opens; if Google needs interaction, use **Reconnect Google**. This static app uses Google's supported legacy redirect token flow without an outside sign-in script.

Alerts default to 9:00 AM, changeable in Settings. Choose 1, 3, 7, 14 or 28 days before a due date on each item; new items have none. Google alerts come before the start of an all-day event, so there is no “on the day” option. LostCoin plans up to 12 events per item over the next 12 months, and syncs changes when the connection returns.

**Disconnect Google** deletes this device's LostCoin calendar and stops updates. Your items stay here. If access ran out, Disconnect first visits Google to get access, then deletes the calendar. While connected, the Google app ID is locked (disconnect to change it). If Google answers "refused" (the Calendar API is off or you are not a test user), Settings says so. If deletion fails, remove the LostCoin calendar in Google Calendar Settings → the LostCoin calendar → Remove calendar.
