// Acceptance tests for issue #12 — item rules: the optional group and the "1 month" reminder
// (plan criteria 8, 8b, 9, 11).
//
// Contract:
// - Item gains `group?: string`, stored through ITEM_FIELDS. createItem/updateItem trim it; a blank group is not stored.
// - Reminder choices are REMINDER_OPTIONS = [1, 3, 7, 14, 'month'] (exported from src/domain/items and
//   src/domain/reminders); `Item.reminders` holds these values, unique, days ascending, 'month' last.
//   A legacy stored value 28 means 'month': createItem/updateItem save it as 'month', and plannedAlerts treats a
//   stored 28 as 'month' too. Any other value is refused with an error naming "1, 3, 7, 14 days or 1 month".
// - plannedAlerts: a 'month' reminder alerts on the same calendar date one month before the due date
//   (overflow constrained: Mar 31 → Feb 28), at the alert time; its PlannedAlert.daysBefore is 'month';
//   body "In 1 month (YYYY-MM-DD)". Alerts stay in time order and keep stable ids.
import { createItem, updateItem, ITEM_FIELDS, REMINDER_OPTIONS, type Item } from '../src/domain/items';
import { plannedAlerts, REMINDER_OPTIONS as FROM_REMINDERS, type PlannedAlert } from '../src/domain/reminders';
import { openStore } from '../src/storage/store';

const NY = 'America/New_York';
// 2027-01-04 08:00 in New York (EST, UTC−5).
const NOW = Date.UTC(2027, 0, 4, 13);
const opts = { now: NOW, alertTime: '09:00', timeZone: NY };
const nineAmNY = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  const utcNine = Date.UTC(y, m - 1, d, 9);
  const hourInNY = Number(new Intl.DateTimeFormat('en-US', {
    timeZone: NY,
    hour: 'numeric',
    hourCycle: 'h23',
  }).format(utcNine));
  return utcNine + (9 - hourInNY) * 3_600_000;
};

function task(nextDue: string, reminders: Item['reminders']): Item {
  return createItem({ kind: 'maintenance', name: 'Car inspection', nextDue, reminders });
}

describe('reminder choices', () => {
  it('are 1, 3, 7, 14 days and 1 month', () => {
    expect([...REMINDER_OPTIONS]).toEqual([1, 3, 7, 14, 'month']);
    expect([...FROM_REMINDERS]).toEqual([1, 3, 7, 14, 'month']);
  });

  it('saves several, unique, days ascending and month last', () => {
    expect(task('2027-03-15', ['month', 14, 1, 14]).reminders).toEqual([1, 14, 'month']);
  });

  it('saves a legacy 28 as 1 month', () => {
    expect(task('2027-03-15', [28, 3] as unknown as Item['reminders']).reminders).toEqual([3, 'month']);
    const legacy = { ...task('2027-03-15', [3]), reminders: [28] } as unknown as Item;
    expect(updateItem(legacy, { name: 'Car inspection 2' }).reminders).toEqual(['month']);
  });

  it.each([[[30]], [[2]], [['week']]])('refuses %j and names the real choices', (reminders) => {
    expect(() => task('2027-03-15', reminders as Item['reminders'])).toThrow(/1, 3, 7, 14 days or 1 month/);
  });
});

describe('criterion 8 — a 1 month reminder is the same date one month before', () => {
  it.each([
    ['2027-03-15', '2027-02-15'], // a "30 days" rule would give 2027-02-13
    ['2027-03-31', '2027-02-28'], // no Feb 31: the last day of February
    ['2027-05-15', '2027-04-15'],
  ])('due %s alerts on %s at 9:00 AM', (due, alertDay) => {
    const alerts = plannedAlerts([{ item: task(due, ['month']), entries: [] }], opts);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].at).toBe(nineAmNY(alertDay));
    expect(alerts[0].daysBefore).toBe('month');
    expect(alerts[0].date).toBe(due);
    expect(alerts[0].body).toBe(`In 1 month (${due})`);
  });

  it('leaves out a month alert that is already in the past', () => {
    // due 2027-01-20: one month before is 2026-12-20, before now.
    expect(plannedAlerts([{ item: task('2027-01-20', ['month']), entries: [] }], opts)).toEqual([]);
  });
});

describe('criterion 8b — mixed day and month reminders', () => {
  const item = task('2027-03-15', [14, 'month', 1]);
  const key = (a: PlannedAlert) => `${a.itemId}|${a.date}|${a.daysBefore}`;

  it('plans the alerts in time order, month first', () => {
    const alerts = plannedAlerts([{ item, entries: [] }], opts);
    expect(alerts.map((a) => a.daysBefore)).toEqual(['month', 14, 1]);
    expect(alerts.map((a) => a.at)).toEqual([nineAmNY('2027-02-15'), nineAmNY('2027-03-01'), nineAmNY('2027-03-14')]);
  });

  it('gives each alert the same unique id in every plan', () => {
    const first = plannedAlerts([{ item, entries: [] }], opts);
    const later = plannedAlerts([{ item, entries: [] }], { ...opts, now: NOW + 86_400_000 });
    expect(new Set(first.map((a) => a.id)).size).toBe(first.length);
    const ids = new Map(first.map((a) => [key(a), a.id]));
    for (const a of later) expect(a.id).toBe(ids.get(key(a)));
  });
});

describe('criterion 9 — an item stored with the old 28-day reminder', () => {
  it('plans 1 month alerts', () => {
    const stored = { ...task('2027-03-31', [1]), reminders: [28] } as unknown as Item;
    const alerts = plannedAlerts([{ item: stored, entries: [] }], opts);
    expect(alerts.map((a) => [a.daysBefore, a.at])).toEqual([
      ['month', nineAmNY('2027-02-28')],
    ]);
  });
});

describe('criterion 11 — the optional group', () => {
  it('is stored, trimmed; a blank group is not stored', () => {
    expect(ITEM_FIELDS).toContain('group');
    expect(createItem({ kind: 'balance', name: 'Gift card', start: 100, group: '  AMEX ' }).group).toBe('AMEX');
    expect(createItem({ kind: 'balance', name: 'Gift card', start: 100, group: '   ' }).group).toBeUndefined();
    const grouped = createItem({ kind: 'balance', name: 'Gift card', start: 100, group: 'AMEX' });
    expect(updateItem(grouped, { group: '' }).group).toBeUndefined();
    expect(updateItem(grouped, { name: 'Gift' }).group).toBe('AMEX');
  });

  it('survives saving to the phone storage and reading back', async () => {
    const store = await openStore(`issue12-group-${Date.now()}`);
    const item = createItem({ kind: 'balance', name: 'Gift card', start: 100, group: 'AMEX', reminders: ['month'] });
    await store.saveItem(item);
    const [saved] = await store.listItems();
    expect(saved.group).toBe('AMEX');
    expect(saved.reminders).toEqual(['month']);
    store.close();
  });
});
