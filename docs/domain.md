# Domain Knowledge: LostCoin

## Architecture
- Appearance defaults to System (live device light/dark preference); Light and Dark overrides save immediately in settings, with a localStorage copy applied before startup to prevent a colour flash.
- An Android app (Capacitor wrapper around the same web app), chosen 2026-12-22 so the phone can show reminders at an exact time.
- Reminders are phone notifications scheduled by the app, at the alert time, 1, 3, 7 or 14 days, or 1 month before each due date. A month uses the same date in the previous calendar month, constrained to its last day.
- No Google Calendar, no Google sign-in; the app has no internet permission.
- Android's own backup may copy the items to the owner's Google account (switched in the phone's Settings).
- Phone and computer sync is not planned for now; the earlier Google-account sync idea is on hold.
- Single user. No sharing for now.

## Borrowed designs (ideas only, no copied code)
- Grocy (MIT): fixed vs rolling ("dynamic regular") schedules; publishing due dates to a calendar.
- Wallos: subscription layout, next-charge date, "remind me X days before".
- yuchaozh/card-benefits (unlicensed, so rules only, never code): reset-date edge cases. Anchor day is kept when clamping (Jan 31 → Feb 28 → Mar 31). A period includes its start and excludes the next reset day, so a spend on the reset day belongs to the new period. A Feb 29 anchor clamps to Feb 28 in non-leap years.

## Rules
- **No secrets:** store nicknames and amounts only, never card numbers, account numbers or logins. *Why:* it's a personal finance tracker, and a leak must expose nothing.
- **Schedules are optional for credit, inventory and maintenance; subscriptions always repeat.** Credits accept fixed schedules only. Inventory and maintenance accept fixed or rolling schedules. Packs and balances cannot repeat. A subscription without an explicit schedule defaults to monthly, anchored on its next charge date.
- **Expiration is optional for credit, pack, balance and inventory only.** Subscriptions and maintenance cannot expire. The expiration day is still usable; the item expires the following day.
- **Schedule options:** monthly, quarterly, twice a year (Jan–Jun / Jul–Dec), yearly (calendar year or card anniversary), plus custom every X days, weeks or months. *Why:* these cover nearly all real benefits.
- **Corrections are new entries (adjust), not edits.** *Why:* simpler, and the log stays honest.
- **Changing an item's value or schedule applies going forward.** Detailed change history isn't needed. *Why:* keep it simple.
- **Only credits reset their amount.** Count only entries in the current fixed period, including the start day and excluding the next reset day. Inventory stock never resets. At expiration, credit, pack, balance and inventory show zero remaining. "Missed" tracking is nice to have.
- **Reminders are replaced as a whole after every change and whenever the app opens; at most 400 pending.** *Why:* keep phone notifications up to date and within the limit.
- **One Pages site only:** while the web version is at `ck-ip.github.io`, do not publish another GitHub Pages site from the CK-IP account. *Why:* browsers give all sites at that address one storage space, so another site could read, change or delete LostCoin's items and offline copy in that browser, and clearing its site data would delete them too. The Android app is not affected. (#6, 2026-12-29)
- **Own web address (later option):** a custom domain would give the web version its own storage space. Items do not move with the address, so build an export and import (or sync) and move them before the switch. (#6, 2026-12-29)

## Schedule calculations and status
- The stored schedule is `{ type: 'fixed' | 'rolling', every: number, unit: 'days' | 'weeks' | 'months', anchor?: string }`. Every must be a whole number from 1 to 1000; fixed schedules require an ISO date anchor, rolling schedules have no anchor.
- Calendar dates use Temporal.PlainDate. Compute each fixed occurrence from the original anchor plus k times the interval, with overflow constrained. Never repeatedly add months: Jan 31 must return to Mar 31 after February, and a Feb 29 yearly anchor returns to Feb 29 in leap years.
- Monthly, quarterly, twice-a-year and calendar-year presets start at 2000-01-01 for credits (for inventory and maintenance, at the first series date on or after the day the item is saved, so a new item is not overdue), with intervals of 1, 3, 6 and 12 months. Anniversary yearly uses the chosen anniversary date; custom uses Every, Interval and Starts on. Subscription schedules use Next charge date as their anchor. Editing an item keeps its saved schedule exactly (anchor included) unless the repeat choices or, for subscriptions, the Next charge date change; only a changed schedule is rebuilt.
- Credit periods extend both before and after the anchor. On a reset day the new period has already started, so its status shows the following reset. Subscription charges stay due on their charge day and advance the day after; they never show a charge before their initial anchor.
- Rolling maintenance counts from the latest done date; rolling inventory counts from the latest spend date. Replenish and adjust do not advance the replacement date. Before the first done/spend, use the manual next due date, or no due if absent.
- Fixed maintenance/inventory start with the anchor due; if never done and the anchor is past, the due is the latest occurrence reached (never before the anchor). Process done/spend dates in calendar order. An entry strictly after the occurrence preceding the current due covers that due, even if early or late. Advance to the later of the next occurrence and the first occurrence after the entry. For example, Feb 20 done covers Mar 1; Mar 5 done also covers Mar 1 and advances to next year on a yearly schedule. Older entries outside that window do not cover it.
- Due is the earliest applicable reset, expiration, charge or maintenance/inventory due. Manual Next due applies only without a fixed schedule (with no schedule at all, a done/spend clears it); with rolling it supplies the first due only.
- Maintenance and inventory become overdue strictly after their due day. Show **Overdue since YYYY-MM-DD** until covered by done/spend. Credits and subscriptions are never overdue.
- Expired items show **Expired**, zero remaining and a faded appearance, and stay last on home until deleted. Actions remain available for recording history: entries dated on or before expiration are allowed, entries dated after expiration are refused.
- Home order is overdue first by due date, then other dated items by due date, then undated items alphabetically, then expired items. Names break date ties.
- Entries are append-only, with remaining-after captured at creation. For a credit, calculate that snapshot using the entry date's period, including a late-recorded entry. Changing start or schedule changes current calculations without rewriting old snapshots.
- Local `new Date()` supplies today's year, month and day; all calendar arithmetic uses Temporal. No runtime network or remote polyfill is needed.

## Pitfalls
- Mixing up fixed and rolling schedules gives wrong due dates.
- Anniversary-based yearly credits must not reset on Jan 1.
- "Twice a year" means two half-year periods, not once every two years.
- Pending phone notifications must be replaced after every change, or reminders go stale.
- If sync comes back: offline spends must not be lost or counted twice when syncing.

## Terminology
| Term | Meaning |
|---|---|
| item | One thing being tracked |
| group | Optional folder name; trimmed and matched case-insensitively |
| kind | recurring credit, pack, balance, subscription, inventory, maintenance |
| unit | dollars, classes, passes, filters, or none |
| spend | Log entry that takes some away |
| replenish | Log entry that puts some back (top-up, bought more) |
| adjust | Correction or refund entry, shown as "Edit" |
| fixed schedule | Set occurrences from an anchor; credits reset, tasks/replacements stay due until covered |
| rolling schedule | Next date counts from the latest spend (inventory) or done (maintenance) |
| reset | Amount refills to full; unused is lost |
| expiration | Optional final date; whatever is left is gone |
| due | The next reset, expiration, charge or replacement, whichever comes first |
| reminder | Phone notification 1, 3, 7 or 14 days, or 1 month before a due date, at the alert time |
