# LostCoin development

Read `../docs/domain.md` for terminology and owner rules. Work in this app directory; never change the locked acceptance tests in `tests/`.

Stack: Vite + React + TypeScript, IndexedDB through idb, Temporal.PlainDate with a locally bundled temporal-polyfill fallback, Vitest + Testing Library + fake-indexeddb. Plain CSS and system fonts.

Commands from `lostcoin/`: `npm install`, `npm run dev`, `npm run build`, `npm run preview`, `npm test`. Build before npm test because build acceptance tests inspect dist. Full check from repository root: `sh lostcoin/test.sh` (npm ci, production build, tsc --noEmit, Vitest).

Key modules:

- `src/domain/items.ts`: pure validation, allow-listed records, cents/count math, immutable entry planning, and Temporal calendar schedules. Exports Schedule, currentPeriod, remaining, dueDate, isExpired, overdueSince, isOverdue, statusText and sortForHome; optional date arguments default to local today.
- `src/storage/store.ts`: IndexedDB upserts and append-only logs, insertion ordering, transactional cascade deletion.
- `src/ui/App.tsx`: React screens and forms, with useId labels and native dialog.showModal confirmations.
- `public/sw.js`: handwritten offline app shell cache, including Vite hashed assets. Pages load network-first (new releases arrive when online; the cached copy is the offline fallback); hashed assets are cache-first. Bumping the cache version drops old caches.

Amounts are integer cents for dollars and integer counts for pack/inventory. Entries store remaining-after at creation; editing start changes only the current total. Never edit/delete individual entries. Maintenance has done dates and no amounts; subscriptions have price + next charge date and no log actions. Store dates as ISO YYYY-MM-DD strings and use Temporal plain dates for comparisons.

No secrets or sensitive identifiers; only nicknames, amounts, and optional ordinary notes. No runtime external network calls, external scripts/fonts, telemetry, or CDN polyfills. The service worker caches same-origin app files only. Persistence is per browser/device with no sync. Manifest/icon polish is a separate issue.

Credits support fixed resets; subscriptions default to monthly from their next charge date. Inventory and maintenance support fixed or rolling schedules; packs and balances do not repeat. Inventory stock never resets. Expiration applies only to credit, pack, balance and inventory: expired items show zero and stay last on home, while overdue maintenance/inventory come first. Entries dated after expiration are refused; historical entries on/before expiration remain allowed. Credit remaining-after uses the entry date’s period; saved snapshots never change. Fixed occurrences always add from the original anchor with constrained overflow.
