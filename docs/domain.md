# Domain Knowledge: LostCoin

## Architecture
- Built from scratch as an installable web app (PWA): added to the Android home screen, works offline, and the same app opens on the computer. Chosen 2026-12-21 over a native Android app because reminders come from Google Calendar, not from the app.
- Google Calendar reminders use the person's Google account (no self-hosted server). Items and entries currently stay per device; cross-device item sync is future work.
- Works offline and syncs later (medium-high priority).
- Google Calendar is the main reminder channel: one-way (LostCoin → calendar), on a separate "LostCoin" calendar in Chris's personal Google account.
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
- **Calendar sync is one-way.** *Why:* simpler and more reliable.
- **Calendar alerts default to 9:00 AM**, changeable in Settings. Reminder choices are 1, 3, 7, 14 or 28 days before; new items start with none. There is no “on the day” option because Google alerts come before an all-day event starts.
- **Plan due dates in the next 12 months, at most 12 events per item.** Only the next event shows the amount left; an overdue task retains its due event.
- **One LostCoin calendar per device.** Only that calendar is touched. Disconnect deletes that calendar while keeping local items.
- **The Google app ID is entered in Settings, never in code.** Access and the app ID stay on the device.
- **The Google account email is optional, typed by the person in Settings and saved on the device only.** It is used only as a sign-in hint (`login_hint`) so Google picks the right account when several are signed in. It is never read automatically from Google and never put in code or on GitHub.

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
- Calendar events must update or delete when an item changes, or reminders go stale.
- Offline spends must not be lost or counted twice when syncing.

## Terminology
| Term | Meaning |
|---|---|
| item | One thing being tracked |
| kind | recurring credit, pack, balance, subscription, inventory, maintenance |
| unit | dollars, classes, passes, filters, or none |
| spend | Log entry that takes some away |
| replenish | Log entry that puts some back (top-up, bought more) |
| adjust | Correction or refund entry |
| fixed schedule | Set occurrences from an anchor; credits reset, tasks/replacements stay due until covered |
| rolling schedule | Next date counts from the latest spend (inventory) or done (maintenance) |
| reset | Amount refills to full; unused is lost |
| expiration | Optional final date; whatever is left is gone |
| due | The next reset, expiration, charge or replacement, whichever comes first |
| reminder | Calendar alert a chosen time before due |
