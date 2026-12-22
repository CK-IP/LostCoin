// Acceptance tests for issue #4, milestone 1 — reminders and calendar event planning (criteria 1, 4, 4a, 5, 5a, 9, 11).
// Pure functions only: no network, no storage.
//
// Contract:
// - Item gains `reminders?: number[]` (days before the due date), stored through ITEM_FIELDS.
//   Allowed values are REMINDER_DAYS = [1, 3, 7, 14, 28]; saved unique and ascending; an empty list is not stored.
// - src/domain/calendar.ts exports:
//   REMINDER_DAYS;
//   reminderMinutes(date, days, alertTime 'HH:MM', timeZone): minutes before the all-day event's start
//     (midnight of `date` in timeZone) at which each alert fires, counted in real minutes, capped at 40320;
//   plannedEvents(item, entries, { today, alertTime, timeZone }): PlannedEvent[] sorted by date, where
//     PlannedEvent = { id, date, summary, reminderMinutes }.
// - Events: the first is the item's due date with the amount left (or price); fixed schedules add later
//   occurrences up to today + 12 months, never after the expiration, plus the expiration itself when later;
//   at most 12 per item. Rolling and one-off dates give one event. Expired or undated items give none.
import { createItem, planEntry, updateItem, ITEM_FIELDS, type Entry, type Item } from '../src/domain/items';
import { REMINDER_DAYS, plannedEvents, reminderMinutes } from '../src/domain/calendar';

const UTC = { alertTime: '09:00', timeZone: 'UTC' };
const sortNum = (values: number[]) => [...values].sort((a, b) => a - b);
const dates = (events: { date: string }[]) => events.map((e) => e.date);

function quarterlyCredit(extra: Partial<Item> = {}): Item {
  return createItem({
    kind: 'credit',
    name: 'Amex dining',
    start: 10000,
    schedule: { type: 'fixed', every: 3, unit: 'months', anchor: '2000-01-01' },
    reminders: [14, 3],
    ...extra,
  });
}

function spent(item: Item, amount: number, date: string, prior: Entry[] = []): Entry[] {
  return [...prior, planEntry(item, prior, { type: 'spend', amount, date }).entry];
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 2, 1, 12));
});
afterEach(() => vi.useRealTimers());

describe('criterion 1 — reminders on an item', () => {
  it('offers 1, 3, 7, 14 and 28 days before', () => {
    expect([...REMINDER_DAYS]).toEqual([1, 3, 7, 14, 28]);
  });

  it('saves reminders unique and ascending, and keeps them on edit', () => {
    expect(ITEM_FIELDS).toContain('reminders');
    const item = quarterlyCredit({ reminders: [14, 3, 3] });
    expect(item.reminders).toEqual([3, 14]);
    expect(updateItem(item, { name: 'Amex dining credit' }).reminders).toEqual([3, 14]);
  });

  it('stores no reminders field for an empty choice', () => {
    expect(quarterlyCredit({ reminders: [] }).reminders).toBeUndefined();
    expect(quarterlyCredit({ reminders: undefined }).reminders).toBeUndefined();
  });

  it.each([[[2]], [[0]], [[30]], [[1.5]]])('refuses reminder days %j', (reminders) => {
    expect(() => quarterlyCredit({ reminders })).toThrow();
  });
});

describe('criterion 4 / 4a — alert minutes', () => {
  it('14 and 3 days before at 9:00 AM', () => {
    expect(sortNum(reminderMinutes('2027-04-01', [14, 3], '09:00', 'UTC'))).toEqual([3780, 19620]);
  });

  it('a different alert time moves every alert', () => {
    expect(sortNum(reminderMinutes('2027-04-01', [14, 3], '08:00', 'UTC'))).toEqual([3840, 19680]);
  });

  it('counts real minutes across a daylight-saving change (alert still at 9:00 AM local)', () => {
    // 2027-03-04 09:00 EST -> 2027-04-01 00:00 EDT is 39720 minutes; plain arithmetic would give 39780 (08:00).
    expect(reminderMinutes('2027-04-01', [28], '09:00', 'America/New_York')).toEqual([39720]);
    expect(sortNum(reminderMinutes('2027-04-01', [14, 3], '09:00', 'America/New_York'))).toEqual([3780, 19620]);
  });

  it("is capped at Google's 4-week limit", () => {
    // 2027-10-23 00:00 EDT -> 2027-11-20 00:00 EST is 40380 minutes.
    expect(reminderMinutes('2027-11-20', [28], '00:00', 'America/New_York')).toEqual([40320]);
  });

  it('no reminders gives no alerts', () => {
    expect(reminderMinutes('2027-04-01', [], '09:00', 'UTC')).toEqual([]);
  });
});

describe('criteria 4, 9 — a quarterly credit due Apr 1 with reminders at 14 and 3 days', () => {
  const credit = quarterlyCredit();
  const entries = spent(credit, 6000, '2027-01-15');

  it('gives the Apr 1 event with the amount left, then the later resets for 12 months', () => {
    const events = plannedEvents(credit, entries, { today: '2027-03-01', ...UTC });
    expect(dates(events)).toEqual(['2027-04-01', '2027-07-01', '2027-10-01', '2028-01-01']);
    expect(events[0].summary).toContain('Amex dining');
    expect(events[0].summary).toContain('resets');
    expect(events[0].summary).toContain('$40 left');
    for (const later of events.slice(1)) {
      expect(later.summary).toContain('Amex dining');
      expect(later.summary).toContain('resets');
      expect(later.summary).not.toContain('left');
    }
    for (const event of events) expect(sortNum(event.reminderMinutes)).toEqual([3780, 19620]);
  });

  it('gives each event a valid, unique Google event id', () => {
    const events = plannedEvents(credit, entries, { today: '2027-03-01', ...UTC });
    for (const event of events) expect(event.id).toMatch(/^[0-9a-v]{5,1024}$/);
    expect(new Set(events.map((e) => e.id)).size).toBe(events.length);
  });

  it('a spend changes the amount left on the same event', () => {
    const before = plannedEvents(credit, entries, { today: '2027-03-01', ...UTC })[0];
    const after = plannedEvents(credit, spent(credit, 725, '2027-02-20', entries), { today: '2027-03-01', ...UTC })[0];
    expect(after.id).toBe(before.id);
    expect(after.summary).toContain('$32.75 left');
  });
});

describe('criterion 11 — after a reset the events move on (planning)', () => {
  it('on the reset day itself the Apr 1 event is gone and Jul 1 carries the full amount', () => {
    vi.setSystemTime(new Date(2027, 3, 1, 12));
    const credit = quarterlyCredit();
    const entries = spent(credit, 6000, '2027-01-15');
    const before = plannedEvents(credit, entries, { today: '2027-03-01', ...UTC });
    const after = plannedEvents(credit, entries, { today: '2027-04-01', ...UTC });
    expect(dates(after)).toEqual(['2027-07-01', '2027-10-01', '2028-01-01', '2028-04-01']);
    expect(after[0].summary).toContain('$100 left');
    // The Jul 1 event keeps the id it had before the reset, so it is updated, not duplicated.
    expect(after[0].id).toBe(before[1].id);
  });
});

describe('criteria 5, 5a — which items get events', () => {
  it('a credit that expires before its reset gives one "expires" event, until the day after it expires', () => {
    const credit = quarterlyCredit({ expiration: '2027-03-20' });
    const entries = spent(credit, 6000, '2027-01-15');
    const events = plannedEvents(credit, entries, { today: '2027-03-01', ...UTC });
    expect(dates(events)).toEqual(['2027-03-20']);
    expect(events[0].summary).toContain('expires');
    expect(events[0].summary).toContain('$40 left');
    expect(dates(plannedEvents(credit, entries, { today: '2027-03-20', ...UTC }))).toEqual(['2027-03-20']);
    expect(plannedEvents(credit, entries, { today: '2027-03-21', ...UTC })).toEqual([]);
  });

  it('a later expiration inside the 12 months ends the series with an "expires" event', () => {
    const credit = quarterlyCredit({ expiration: '2027-09-15' });
    const events = plannedEvents(credit, [], { today: '2027-03-01', ...UTC });
    expect(dates(events)).toEqual(['2027-04-01', '2027-07-01', '2027-09-15']);
    expect(events[2].summary).toContain('expires');
    expect(events[2].summary).not.toContain('left');
  });

  it('an item with no due date gives no event', () => {
    const balance = createItem({ kind: 'balance', name: 'Gift card', start: 5000, reminders: [3] });
    expect(plannedEvents(balance, [], { today: '2027-03-01', ...UTC })).toEqual([]);
  });

  it('a subscription shows its price on every charge, at most 12 events', () => {
    const sub = createItem({ kind: 'subscription', name: 'Netflix', price: 1599, nextChargeDate: '2027-03-15', reminders: [3] });
    const events = plannedEvents(sub, [], { today: '2027-03-01', ...UTC });
    expect(events).toHaveLength(12);
    expect(events[0].date).toBe('2027-03-15');
    expect(events[11].date).toBe('2028-02-15');
    for (const event of events) expect(event.summary).toContain('charges: $15.99');
  });

  it('a weekly task is capped at 12 events', () => {
    const task = createItem({
      kind: 'maintenance',
      name: 'Water plants',
      schedule: { type: 'fixed', every: 1, unit: 'weeks', anchor: '2027-03-03' },
    });
    const events = plannedEvents(task, [], { today: '2027-03-01', ...UTC });
    expect(events).toHaveLength(12);
    expect(events[0].date).toBe('2027-03-03');
    expect(events[0].summary).toContain('due');
  });

  it('a rolling task gives only its next due date', () => {
    const task = createItem({
      kind: 'maintenance',
      name: 'Car inspection',
      schedule: { type: 'rolling', every: 6, unit: 'months' },
    });
    const done = [planEntry(task, [], { type: 'done', date: '2027-02-10' }).entry];
    const events = plannedEvents(task, done, { today: '2027-03-01', ...UTC });
    expect(dates(events)).toEqual(['2027-08-10']);
    expect(events[0].summary).toContain('Car inspection');
    expect(events[0].summary).toContain('due');
  });

  it('an overdue fixed task keeps its event on the due date, then the later dates', () => {
    const task = createItem({
      kind: 'maintenance',
      name: 'Car inspection',
      schedule: { type: 'fixed', every: 12, unit: 'months', anchor: '2027-02-01' },
    });
    expect(dates(plannedEvents(task, [], { today: '2027-03-01', ...UTC }))).toEqual(['2027-02-01', '2028-02-01']);
  });

  it('an item without reminders still gets events, with no alerts', () => {
    const credit = quarterlyCredit({ reminders: undefined });
    const events = plannedEvents(credit, [], { today: '2027-03-01', ...UTC });
    expect(events.length).toBeGreaterThan(0);
    for (const event of events) expect(event.reminderMinutes).toEqual([]);
  });
});
