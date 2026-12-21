# Domain Knowledge: LostCoin

## Architecture
- Android phone app first; a computer view (localhost is fine) is nice to have.
- Works offline and syncs later (medium-high priority).
- Google Calendar is the main reminder channel: one-way (LostCoin → calendar), on a separate "LostCoin" calendar in Chris's personal Google account.
- Single user. No sharing for now.

## Rules
- **No secrets:** store nicknames and amounts only, never card numbers, account numbers or logins. *Why:* it's a personal finance tracker, and a leak must expose nothing.
- **Every item picks a fixed or rolling schedule.** *Why:* credits reset on set dates, while inspections and filters count from the last time.
- **Expiration is optional.** *Why:* many items (recurring credits, some gift cards) never expire.
- **Schedule options:** monthly, quarterly, twice a year (Jan–Jun / Jul–Dec), yearly (calendar year or card anniversary), plus custom every X days, weeks or months. *Why:* these cover nearly all real benefits.
- **Corrections are new entries (adjust), not edits.** *Why:* simpler, and the log stays honest.
- **Changing an item's value or schedule applies going forward.** Detailed change history isn't needed. *Why:* keep it simple.
- **Unused amount is lost at reset and at expiration**, packs included. "Missed" tracking is nice to have. *Why:* the app is about proactive reminders, not reporting after the fact.
- **Calendar sync is one-way.** *Why:* simpler and more reliable.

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
| fixed schedule | Resets on set dates (calendar periods or card anniversary) |
| rolling schedule | Next date counts from the last spend |
| reset | Amount refills to full; unused is lost |
| expiration | Optional final date; whatever is left is gone |
| due | The next reset, expiration, charge or replacement, whichever comes first |
| reminder | Calendar alert a chosen time before due |
