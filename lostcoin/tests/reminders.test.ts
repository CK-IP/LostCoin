// Acceptance tests for issue #10, milestone 1 — planning phone alerts (plan criteria 1–7).
// Pure functions only: no storage, no phone.
//
// Contract:
// - Item gains `reminders?: number[]` (days before a due date), stored through ITEM_FIELDS.
//   Allowed values are REMINDER_OPTIONS = [1, 3, 7, 14, 'month'] (issue #12); saved unique and ascending; an empty list is not stored.
// - src/domain/reminders.ts exports REMINDER_OPTIONS, MAX_ALERTS (400) and
//   plannedAlerts(list: { item, entries }[], { now: epoch ms, alertTime: 'HH:MM', timeZone, limit? = MAX_ALERTS })
//   returning PlannedAlert[] = { id, at (epoch ms), title, body, itemId, date (due date), daysBefore },
//   sorted by `at` (ties in a fixed order that does not depend on the order of `list`).
// - Alert ids: whole numbers from 1 to 2^31 − 1 (Android's id range), unique within the returned set, and
//   stable: the same alert (same itemId, date and daysBefore) gets the same id on every reschedule, whatever
//   `now`, the order of `list` or the amount left. So a new alert never takes the id of a notification that
//   already fired and may still be showing.
// - Due dates per item: the next due date, then later fixed-schedule dates, then a later expiration; only
//   dates up to today + 12 months (inclusive), at most 12. Each chosen reminder gives one alert at the alert
//   time on (date − days) in the given time zone. Alerts at or before `now` are left out. Expired or undated
//   items, and items without reminders, give none.
// - Title: `⚠️ <name> <verb>` where verb is "resets" (fixed-schedule credit), "expires", "due" or "charges: $x";
//   alerts for the item's next due date add ": $x left" (amount kinds). Body: "Tomorrow (YYYY-MM-DD)" or
//   "In N days (YYYY-MM-DD)".
import { createItem, planEntry, updateItem, ITEM_FIELDS, type Entry, type Item } from '../src/domain/items';
import { MAX_ALERTS, REMINDER_OPTIONS, plannedAlerts, type PlannedAlert } from '../src/domain/reminders';

const NY = 'America/New_York';
// 2027-03-01 08:00 in New York (EST, UTC−5).
const NOW = Date.UTC(2027, 2, 1, 13);
const opts = (extra: Partial<{ now: number; alertTime: string; timeZone: string; limit: number }> = {}) =>
  ({ now: NOW, alertTime: '09:00', timeZone: NY, ...extra });

function monthlyCredit(extra: Partial<Item> = {}): Item {
  return createItem({
    kind: 'credit',
    name: 'Amex dining',
    start: 10000,
    schedule: { type: 'fixed', every: 1, unit: 'months', anchor: '2000-01-01' },
    reminders: [14, 3],
    ...extra,
  });
}

function spend(item: Item, amount: number, date: string): Entry[] {
  return [planEntry(item, [], { type: 'spend', amount, date }).entry];
}

function task(extra: Partial<Item> = {}): Item {
  return createItem({ kind: 'maintenance', name: 'Car inspection', reminders: [1], ...extra });
}

const forDate = (alerts: PlannedAlert[], date: string) => alerts.filter((a) => a.date === date);

describe('reminders on an item', () => {
  it('offers 1, 3, 7, 14 days and 1 month before', () => {
    expect([...REMINDER_OPTIONS]).toEqual([1, 3, 7, 14, 'month']);
  });

  it('saves reminders unique and ascending, keeps them on edit, stores none for an empty choice', () => {
    expect(ITEM_FIELDS).toContain('reminders');
    const item = monthlyCredit({ reminders: [14, 3, 3] });
    expect(item.reminders).toEqual([3, 14]);
    expect(updateItem(item, { name: 'Amex dining credit' }).reminders).toEqual([3, 14]);
    expect(monthlyCredit({ reminders: [] }).reminders).toBeUndefined();
  });

  it.each([[[2]], [[0]], [[30]], [[1.5]]])('refuses reminder days %j', (reminders) => {
    expect(() => monthlyCredit({ reminders })).toThrow();
  });
});

describe('criterion 1 — a credit due Apr 1 with reminders at 14 and 3 days', () => {
  const credit = monthlyCredit();
  const alerts = plannedAlerts([{ item: credit, entries: spend(credit, 6000, '2027-03-01') }], opts());

  it('alerts on Mar 18 and Mar 29 at 9:00 AM New York time, with the amount left', () => {
    const april = forDate(alerts, '2027-04-01');
    expect(april.map((a) => a.at)).toEqual([Date.UTC(2027, 2, 18, 13), Date.UTC(2027, 2, 29, 13)]);
    expect(april.map((a) => a.daysBefore)).toEqual([14, 3]);
    for (const a of april) {
      expect(a.title).toBe('⚠️ Amex dining resets: $40 left');
      expect(a.itemId).toBe(credit.id);
    }
    expect(april[0].body).toBe('In 14 days (2027-04-01)');
    expect(april[1].body).toBe('In 3 days (2027-04-01)');
  });

  it('later resets say "resets" with no amount', () => {
    const may = forDate(alerts, '2027-05-01');
    expect(may).toHaveLength(2);
    for (const a of may) expect(a.title).toBe('⚠️ Amex dining resets');
  });

  it('covers the next 12 months: 12 reset dates, 2 alerts each, the first alert first', () => {
    expect(new Set(alerts.map((a) => a.date)).size).toBe(12);
    expect(alerts).toHaveLength(24);
    expect(alerts[0].at).toBe(Date.UTC(2027, 2, 18, 13));
    expect(alerts.map((a) => a.date).at(-1)).toBe('2028-03-01');
  });

  it('a 1-day reminder says "Tomorrow"', () => {
    const one = plannedAlerts([{ item: monthlyCredit({ reminders: [1] }), entries: [] }], opts());
    expect(one[0].body).toBe('Tomorrow (2027-04-01)');
  });
});

describe('criterion 2 — clock changes', () => {
  const credit = monthlyCredit();
  const alerts = plannedAlerts([{ item: credit, entries: [] }], opts());

  it('spring: Mar 18 9:00 AM is 13:00 UTC (daylight time), not 14:00', () => {
    expect(alerts.some((a) => a.at === Date.UTC(2027, 2, 18, 13))).toBe(true);
    expect(alerts.some((a) => a.at === Date.UTC(2027, 2, 18, 14))).toBe(false);
  });

  it('autumn: Nov 17 9:00 AM (14 days before Dec 1) is 14:00 UTC (standard time)', () => {
    const dec = forDate(alerts, '2027-12-01').find((a) => a.daysBefore === 14)!;
    expect(dec.at).toBe(Date.UTC(2027, 10, 17, 14));
  });
});

describe('criterion 3 — the alert time', () => {
  it('07:30 moves every alert to 7:30 AM', () => {
    const credit = monthlyCredit();
    const april = forDate(plannedAlerts([{ item: credit, entries: [] }], opts({ alertTime: '07:30' })), '2027-04-01');
    expect(april.map((a) => a.at)).toEqual([Date.UTC(2027, 2, 18, 11, 30), Date.UTC(2027, 2, 29, 11, 30)]);
  });
});

describe('criterion 4 — items that get no alerts', () => {
  it('an item with no due date', () => {
    const card = createItem({ kind: 'balance', name: 'Gift card', start: 5000, reminders: [3] });
    expect(plannedAlerts([{ item: card, entries: [] }], opts())).toEqual([]);
  });

  it('an item with no reminders chosen', () => {
    expect(plannedAlerts([{ item: monthlyCredit({ reminders: undefined }), entries: [] }], opts())).toEqual([]);
  });

  it('an expired item', () => {
    const expired = monthlyCredit({ expiration: '2027-02-15' });
    expect(plannedAlerts([{ item: expired, entries: [] }], opts())).toEqual([]);
  });
});

describe('criterion 5 — past alerts, overdue dates and the 12-month window', () => {
  // now = 2027-03-01 09:00 New York.
  const nine = Date.UTC(2027, 2, 1, 14);

  it('drops an alert at 8:59 AM today and keeps one at 9:01 AM', () => {
    const item = task({ nextDue: '2027-03-04', reminders: [3] });
    expect(plannedAlerts([{ item, entries: [] }], opts({ now: nine, alertTime: '08:59' }))).toEqual([]);
    const kept = plannedAlerts([{ item, entries: [] }], opts({ now: nine, alertTime: '09:01' }));
    expect(kept.map((a) => a.at)).toEqual([Date.UTC(2027, 2, 1, 14, 1)]);
  });

  it('an overdue due date plans no alerts; the next date still does', () => {
    const item = task({ schedule: { type: 'fixed', every: 12, unit: 'months', anchor: '2027-02-01' } });
    const alerts = plannedAlerts([{ item, entries: [] }], opts());
    expect(forDate(alerts, '2027-02-01')).toEqual([]);
    expect(forDate(alerts, '2028-02-01')).toHaveLength(1);
  });

  it('keeps a due date exactly 12 months ahead and drops one a day later, also as the only date', () => {
    const inside = task({ nextDue: '2028-03-01' });
    expect(plannedAlerts([{ item: inside, entries: [] }], opts()).map((a) => a.date)).toEqual(['2028-03-01']);
    const outside = task({ nextDue: '2028-03-02' });
    expect(plannedAlerts([{ item: outside, entries: [] }], opts())).toEqual([]);
  });

  it('never plans more than 12 due dates for one item', () => {
    const weekly = task({ name: 'Water plants', schedule: { type: 'fixed', every: 1, unit: 'weeks', anchor: '2027-03-03' } });
    const alerts = plannedAlerts([{ item: weekly, entries: [] }], opts());
    expect(new Set(alerts.map((a) => a.date)).size).toBe(12);
    expect(alerts[0].title).toBe('⚠️ Water plants due');
  });
});

describe('criteria 6, 7 — the alert limit and alert numbers', () => {
  // 49 monthly credits with one reminder each: 588 alerts in 12 months, many at the same minute.
  const list = Array.from({ length: 49 }, (_, i) => {
    const item = monthlyCredit({ name: `Credit ${String(i).padStart(2, '0')}`, reminders: [3] });
    return { item, entries: [] as Entry[] };
  });
  // A fixed reordering of the same items.
  const shuffled = list.map((x, i) => ({ x, k: (i * 37) % 49 })).sort((a, b) => a.k - b.k).map(({ x }) => x);
  const key = (a: PlannedAlert) => `${a.id}|${a.itemId}|${a.at}|${a.date}`;
  // Which alert this is, independent of its id.
  const alertKey = (a: PlannedAlert) => `${a.itemId}|${a.date}|${a.daysBefore}`;
  // Android notification ids are Java ints.
  const MAX_ID = 2 ** 31 - 1;

  it('MAX_ALERTS is 400', () => {
    expect(MAX_ALERTS).toBe(400);
  });

  it('keeps exactly the earliest 400 of 588, the same ones whatever the order of the items', () => {
    const all = plannedAlerts(list, opts({ limit: Infinity }));
    expect(all).toHaveLength(588);
    const kept = plannedAlerts(list, opts());
    expect(kept).toHaveLength(400);
    expect(plannedAlerts(shuffled, opts()).map(key)).toEqual(kept.map(key));
    const lastKept = kept[kept.length - 1].at;
    const keptKeys = new Set(kept.map((a) => `${a.itemId}|${a.at}`));
    for (const a of all) {
      if (a.at < lastKept) expect(keptKeys.has(`${a.itemId}|${a.at}`)).toBe(true);
      if (a.at > lastKept) expect(keptKeys.has(`${a.itemId}|${a.at}`)).toBe(false);
    }
  });

  it('returns the alerts in time order', () => {
    const kept = plannedAlerts(shuffled, opts());
    for (let i = 1; i < kept.length; i++) expect(kept[i].at).toBeGreaterThanOrEqual(kept[i - 1].at);
  });

  it("gives every alert a unique whole-number id that fits Android's id range", () => {
    for (const alerts of [plannedAlerts(list, opts({ limit: Infinity })), plannedAlerts(shuffled, opts())]) {
      expect(new Set(alerts.map((a) => a.id)).size).toBe(alerts.length);
      for (const a of alerts) {
        expect(Number.isInteger(a.id)).toBe(true);
        expect(a.id).toBeGreaterThanOrEqual(1);
        expect(a.id).toBeLessThanOrEqual(MAX_ID);
      }
    }
  });

  it("keeps each alert's id on a later reschedule and never gives a fired alert's id to a new alert", () => {
    const before = plannedAlerts(list, opts());
    // Mar 30 9:00 AM New York (EDT): the 49 alerts of Mar 29 have fired and may still be showing.
    const later = Date.UTC(2027, 2, 30, 13);
    const after = plannedAlerts(shuffled, opts({ now: later }));
    const fired = before.filter((a) => a.at <= later);
    expect(fired).toHaveLength(49);
    const firedIds = new Set(fired.map((a) => a.id));
    const idByKey = new Map(before.map((a) => [alertKey(a), a.id]));
    for (const a of after) {
      expect(firedIds.has(a.id)).toBe(false);
      if (idByKey.has(alertKey(a))) expect(a.id).toBe(idByKey.get(alertKey(a)));
    }
    // The later plan reaches further ahead, so it holds alerts the first plan did not.
    expect(after.some((a) => !idByKey.has(alertKey(a)))).toBe(true);
  });

  it('a spend changes the title but not the ids', () => {
    const credit = monthlyCredit();
    const plain = plannedAlerts([{ item: credit, entries: [] }], opts());
    const spent = plannedAlerts([{ item: credit, entries: spend(credit, 6000, '2027-03-01') }], opts());
    expect(spent.map(alertKey)).toEqual(plain.map(alertKey));
    expect(spent.map((a) => a.id)).toEqual(plain.map((a) => a.id));
    expect(spent[0].title).not.toBe(plain[0].title);
  });
});
