// Acceptance tests for issue #2 — schedules (domain rules).
// Dates are YYYY-MM-DD calendar dates; functions take an explicit "on" date so results never depend on the real clock.
import {
  createItem,
  updateItem,
  planEntry,
  remaining,
  dueDate,
  currentPeriod,
  isExpired,
  overdueSince,
  sortForHome,
  allowedActions,
  ITEM_FIELDS,
  type Entry,
  type Item,
  type Schedule,
} from '../src/domain/items';

const quarterly: Schedule = { type: 'fixed', every: 3, unit: 'months', anchor: '2000-01-01' };
const monthly: Schedule = { type: 'fixed', every: 1, unit: 'months', anchor: '2000-01-01' };
const twiceAYear: Schedule = { type: 'fixed', every: 6, unit: 'months', anchor: '2000-01-01' };
const yearlyCalendar: Schedule = { type: 'fixed', every: 12, unit: 'months', anchor: '2000-01-01' };

function add(item: Item, entries: Entry[], type: Entry['type'], date: string, amount?: number) {
  return [...entries, planEntry(item, entries, { type, amount, date }).entry];
}

describe('criterion 1 — which kinds take which schedules', () => {
  it('credit takes a fixed schedule and refuses rolling', () => {
    expect(createItem({ kind: 'credit', name: 'Dining', start: 10000, schedule: quarterly }).schedule).toEqual(quarterly);
    expect(() =>
      createItem({ kind: 'credit', name: 'Dining', start: 10000, schedule: { type: 'rolling', every: 3, unit: 'months' } }),
    ).toThrow();
  });

  it('pack and balance refuse any schedule', () => {
    expect(() => createItem({ kind: 'pack', name: 'Tennis', start: 10, unitLabel: 'classes', schedule: yearlyCalendar })).toThrow();
    expect(() => createItem({ kind: 'balance', name: 'Gift', start: 100, schedule: monthly })).toThrow();
  });

  it('inventory and maintenance take fixed or rolling', () => {
    const rolling: Schedule = { type: 'rolling', every: 3, unit: 'months' };
    expect(createItem({ kind: 'inventory', name: 'Filter', start: 4, unitLabel: 'filters', schedule: rolling }).schedule).toEqual(rolling);
    expect(createItem({ kind: 'maintenance', name: 'Car', schedule: yearlyCalendar }).schedule).toEqual(yearlyCalendar);
  });

  it('a subscription without a schedule defaults to monthly from its next charge date; rolling is refused', () => {
    const sub = createItem({ kind: 'subscription', name: 'Streaming', price: 1599, nextChargeDate: '2027-01-05' });
    expect(sub.schedule).toEqual({ type: 'fixed', every: 1, unit: 'months', anchor: '2027-01-05' });
    expect(() =>
      createItem({
        kind: 'subscription',
        name: 'S',
        price: 100,
        nextChargeDate: '2027-01-05',
        schedule: { type: 'rolling', every: 1, unit: 'months' },
      }),
    ).toThrow();
  });

  it('"every" must be a whole number of at least 1, and fixed schedules need an anchor', () => {
    expect(() => createItem({ kind: 'maintenance', name: 'M', schedule: { type: 'rolling', every: 0, unit: 'days' } })).toThrow();
    expect(() => createItem({ kind: 'maintenance', name: 'M', schedule: { type: 'rolling', every: 1.5, unit: 'days' } })).toThrow();
    expect(() => createItem({ kind: 'maintenance', name: 'M', schedule: { type: 'fixed', every: 1, unit: 'months' } })).toThrow();
  });

  it('schedule is the only new stored item field', () => {
    expect(ITEM_FIELDS).toContain('schedule');
  });
});

describe('criteria 2 and 3 — quarterly credit resets', () => {
  const credit = createItem({ kind: 'credit', name: 'Dining', start: 10000, schedule: quarterly });

  it('$100, spend $60 Mar 10 -> $40 until Apr 1, then $100; due moves from Apr 1 to Jul 1', () => {
    let entries = add(credit, [], 'spend', '2027-03-10', 6000);
    expect(remaining(credit, entries, '2027-03-10')).toBe(4000);
    expect(dueDate(credit, entries, '2027-03-10')).toBe('2027-04-01');
    expect(remaining(credit, entries, '2027-04-01')).toBe(10000);
    expect(dueDate(credit, entries, '2027-04-01')).toBe('2027-07-01');
    expect(entries[0].remainingAfter).toBe(4000);

    entries = add(credit, entries, 'spend', '2027-04-05', 2000);
    expect(entries[1].remainingAfter).toBe(8000);
    expect(entries[0].remainingAfter).toBe(4000);
  });

  it('a spend on the reset day counts toward the new period', () => {
    const entries = add(credit, add(credit, [], 'spend', '2027-03-10', 6000), 'spend', '2027-04-01', 2500);
    expect(remaining(credit, entries, '2027-04-01')).toBe(7500);
    expect(remaining(credit, entries, '2027-03-31')).toBe(4000);
  });
});

describe('criterion 4 — yearly credit on a card anniversary', () => {
  it('resets on Aug 15, never on Jan 1', () => {
    const credit = createItem({
      kind: 'credit',
      name: 'Travel',
      start: 30000,
      schedule: { type: 'fixed', every: 12, unit: 'months', anchor: '2020-08-15' },
    });
    let entries = add(credit, [], 'spend', '2027-08-10', 5000);
    expect(remaining(credit, entries, '2027-08-14')).toBe(25000);
    expect(dueDate(credit, entries, '2027-08-14')).toBe('2027-08-15');
    expect(remaining(credit, entries, '2027-08-15')).toBe(30000);
    expect(dueDate(credit, entries, '2027-08-15')).toBe('2028-08-15');
    entries = add(credit, entries, 'spend', '2027-10-01', 10000);
    expect(remaining(credit, entries, '2028-01-01')).toBe(20000);
    expect(dueDate(credit, entries, '2028-01-01')).toBe('2028-08-15');
  });
});

describe('criterion 5 — yearly calendar credit', () => {
  it('resets on Jan 1', () => {
    const credit = createItem({ kind: 'credit', name: 'Hotel', start: 20000, schedule: yearlyCalendar });
    const entries = add(credit, [], 'spend', '2027-12-20', 5000);
    expect(remaining(credit, entries, '2027-12-31')).toBe(15000);
    expect(remaining(credit, entries, '2028-01-01')).toBe(20000);
  });
});

describe('criteria 6 and 7 — period boundaries', () => {
  it('twice a year: Jan 1–Jun 30 and Jul 1–Dec 31', () => {
    const credit = createItem({ kind: 'credit', name: 'Saks', start: 5000, schedule: twiceAYear });
    expect(currentPeriod(credit, '2027-03-01')).toEqual({ start: '2027-01-01', end: '2027-06-30', resets: '2027-07-01' });
    expect(dueDate(credit, [], '2027-03-01')).toBe('2027-07-01');
    expect(currentPeriod(credit, '2027-07-01')).toEqual({ start: '2027-07-01', end: '2027-12-31', resets: '2028-01-01' });
    expect(dueDate(credit, [], '2027-07-01')).toBe('2028-01-01');
  });

  it('monthly on the 1st', () => {
    const credit = createItem({ kind: 'credit', name: 'Uber', start: 1500, schedule: monthly });
    expect(currentPeriod(credit, '2027-02-15')).toEqual({ start: '2027-02-01', end: '2027-02-28', resets: '2027-03-01' });
    expect(dueDate(credit, [], '2027-02-15')).toBe('2027-03-01');
  });
});

describe('criterion 8 — the anchor day is kept when months are short', () => {
  it('monthly from Jan 31: Feb 28, Mar 31, Apr 30', () => {
    const credit = createItem({
      kind: 'credit',
      name: 'C',
      start: 100,
      schedule: { type: 'fixed', every: 1, unit: 'months', anchor: '2027-01-31' },
    });
    expect(dueDate(credit, [], '2027-02-01')).toBe('2027-02-28');
    expect(dueDate(credit, [], '2027-02-28')).toBe('2027-03-31');
    expect(dueDate(credit, [], '2027-03-31')).toBe('2027-04-30');
    expect(currentPeriod(credit, '2027-03-15')).toEqual({ start: '2027-02-28', end: '2027-03-30', resets: '2027-03-31' });
  });

  it('yearly from Feb 29: Feb 28 in common years, Feb 29 again in 2032', () => {
    const credit = createItem({
      kind: 'credit',
      name: 'C',
      start: 100,
      schedule: { type: 'fixed', every: 12, unit: 'months', anchor: '2028-02-29' },
    });
    expect(dueDate(credit, [], '2028-03-01')).toBe('2029-02-28');
    expect(dueDate(credit, [], '2029-02-28')).toBe('2030-02-28');
    expect(dueDate(credit, [], '2030-02-28')).toBe('2031-02-28');
    expect(dueDate(credit, [], '2031-02-28')).toBe('2032-02-29');
  });
});

describe('criterion 9 — custom intervals', () => {
  const credit = (schedule: Schedule) => createItem({ kind: 'credit', name: 'C', start: 100, schedule });

  it('every 10 days from Jan 1', () => {
    expect(dueDate(credit({ type: 'fixed', every: 10, unit: 'days', anchor: '2027-01-01' }), [], '2027-01-05')).toBe('2027-01-11');
  });
  it('every 2 weeks from Jan 4', () => {
    expect(dueDate(credit({ type: 'fixed', every: 2, unit: 'weeks', anchor: '2027-01-04' }), [], '2027-01-20')).toBe('2027-02-01');
  });
  it('every 4 months from Jan 15', () => {
    expect(dueDate(credit({ type: 'fixed', every: 4, unit: 'months', anchor: '2027-01-15' }), [], '2027-06-01')).toBe('2027-09-15');
  });
});

describe('criterion 10 — rolling maintenance', () => {
  it('car inspection every 12 months from the latest done', () => {
    const car = createItem({ kind: 'maintenance', name: 'Car inspection', schedule: { type: 'rolling', every: 12, unit: 'months' } });
    let entries = add(car, [], 'done', '2027-03-05');
    expect(dueDate(car, entries, '2027-03-05')).toBe('2028-03-05');
    entries = add(car, entries, 'done', '2026-11-01');
    expect(dueDate(car, entries, '2027-03-05')).toBe('2028-03-05');
  });

  it('never done: uses the typed first due date, or has no due', () => {
    const withFirst = createItem({
      kind: 'maintenance',
      name: 'A',
      nextDue: '2027-05-01',
      schedule: { type: 'rolling', every: 12, unit: 'months' },
    });
    expect(dueDate(withFirst, [], '2027-01-01')).toBe('2027-05-01');
    const without = createItem({ kind: 'maintenance', name: 'B', schedule: { type: 'rolling', every: 12, unit: 'months' } });
    expect(dueDate(without, [], '2027-01-01')).toBeNull();
  });
});

describe('criterion 11 — rolling inventory', () => {
  it('a spend moves the change date; replenish does not; stock never resets', () => {
    const filters = createItem({
      kind: 'inventory',
      name: 'Water filter',
      start: 4,
      unitLabel: 'filters',
      schedule: { type: 'rolling', every: 3, unit: 'months' },
    });
    let entries = add(filters, [], 'spend', '2027-02-10', 1);
    expect(remaining(filters, entries, '2027-02-10')).toBe(3);
    expect(dueDate(filters, entries, '2027-02-10')).toBe('2027-05-10');
    entries = add(filters, entries, 'replenish', '2027-03-01', 2);
    expect(remaining(filters, entries, '2027-03-01')).toBe(5);
    expect(dueDate(filters, entries, '2027-03-01')).toBe('2027-05-10');
    expect(remaining(filters, entries, '2027-06-01')).toBe(5);
  });
});

describe('criterion 12 — subscriptions roll forward', () => {
  it('monthly from Jan 5: due that day, then Feb 5 the day after', () => {
    const sub = createItem({ kind: 'subscription', name: 'Streaming', price: 1599, nextChargeDate: '2027-01-05' });
    expect(dueDate(sub, [], '2027-01-04')).toBe('2027-01-05');
    expect(dueDate(sub, [], '2027-01-05')).toBe('2027-01-05');
    expect(dueDate(sub, [], '2027-01-06')).toBe('2027-02-05');
  });

  it('yearly from Mar 1', () => {
    const sub = createItem({
      kind: 'subscription',
      name: 'Membership',
      price: 9900,
      nextChargeDate: '2027-03-01',
      schedule: { type: 'fixed', every: 12, unit: 'months', anchor: '2027-03-01' },
    });
    expect(dueDate(sub, [], '2027-03-02')).toBe('2028-03-01');
    expect(overdueSince(sub, [], '2027-03-02')).toBeNull();
  });
});

describe('criterion 13 — overdue', () => {
  it('rolling: due day is not overdue, the day after is', () => {
    const m = createItem({ kind: 'maintenance', name: 'Gutter', schedule: { type: 'rolling', every: 12, unit: 'months' } });
    const entries = add(m, [], 'done', '2026-01-10');
    expect(overdueSince(m, entries, '2027-01-10')).toBeNull();
    expect(overdueSince(m, entries, '2027-01-11')).toBe('2027-01-10');
  });

  it('fixed yearly maintenance from Mar 1: never done -> overdue; done late -> next year; done early counts', () => {
    const schedule: Schedule = { type: 'fixed', every: 12, unit: 'months', anchor: '2027-03-01' };
    const m = createItem({ kind: 'maintenance', name: 'Registration', schedule });
    expect(overdueSince(m, [], '2027-03-05')).toBe('2027-03-01');

    const late = add(m, [], 'done', '2027-03-05');
    expect(overdueSince(m, late, '2027-03-05')).toBeNull();
    expect(dueDate(m, late, '2027-03-05')).toBe('2028-03-01');

    const early = add(m, [], 'done', '2027-02-20');
    expect(dueDate(m, early, '2027-02-20')).toBe('2028-03-01');
    expect(overdueSince(m, early, '2027-03-05')).toBeNull();
  });

  it('inventory follows the same rule; credits and subscriptions are never overdue', () => {
    const filters = createItem({
      kind: 'inventory',
      name: 'Filter',
      start: 3,
      unitLabel: 'filters',
      schedule: { type: 'rolling', every: 3, unit: 'months' },
    });
    const entries = add(filters, [], 'spend', '2027-01-10', 1);
    expect(overdueSince(filters, entries, '2027-04-11')).toBe('2027-04-10');

    const credit = createItem({ kind: 'credit', name: 'C', start: 100, schedule: quarterly });
    expect(overdueSince(credit, [], '2027-05-01')).toBeNull();
  });
});

describe('criterion 14 — expiration', () => {
  const card = createItem({ kind: 'balance', name: 'Home Depot', start: 15000, expiration: '2027-06-01' });

  it('usable on the expiration day; expired the day after, showing 0', () => {
    expect(isExpired(card, '2027-06-01')).toBe(false);
    expect(remaining(card, [], '2027-06-01')).toBe(15000);
    expect(isExpired(card, '2027-06-02')).toBe(true);
    expect(remaining(card, [], '2027-06-02')).toBe(0);
  });

  it('an entry dated after expiry is refused; one dated before it is still allowed', () => {
    expect(() => planEntry(card, [], { type: 'spend', amount: 1000, date: '2027-06-02' })).toThrow();
    expect(planEntry(card, [], { type: 'spend', amount: 1000, date: '2027-05-30' }).entry.remainingAfter).toBe(14000);
  });

  it('expired items still list the normal actions for their kind', () => {
    expect(allowedActions('balance')).toEqual(['spend', 'replenish', 'adjust']);
  });
});

describe('criterion 15 — due is the earliest date', () => {
  it('expiration before the next reset wins', () => {
    const credit = createItem({ kind: 'credit', name: 'C', start: 10000, schedule: quarterly, expiration: '2027-05-15' });
    expect(dueDate(credit, [], '2027-03-10')).toBe('2027-04-01');
    expect(dueDate(credit, [], '2027-04-10')).toBe('2027-05-15');
  });

  it('a typed next due is ignored when a fixed schedule decides the date', () => {
    const credit = createItem({ kind: 'credit', name: 'C', start: 10000, schedule: quarterly, nextDue: '2027-12-01' });
    expect(dueDate(credit, [], '2027-03-10')).toBe('2027-04-01');
    expect(dueDate(credit, [], '2027-05-10')).toBe('2027-07-01');
  });
});

describe('criterion 16 — home order', () => {
  it('overdue first, then by due date, then no due (A–Z), then expired', () => {
    const on = '2027-03-05';
    const overdue = createItem({
      kind: 'maintenance',
      name: 'Registration',
      schedule: { type: 'fixed', every: 12, unit: 'months', anchor: '2027-03-01' },
    });
    const credit = createItem({ kind: 'credit', name: 'Dining', start: 10000, schedule: quarterly });
    const balance = createItem({ kind: 'balance', name: 'Gift', start: 100, expiration: '2027-06-01' });
    const zeta = createItem({ kind: 'balance', name: 'Zeta', start: 100 });
    const alpha = createItem({ kind: 'pack', name: 'Alpha', start: 5, unitLabel: 'classes' });
    const expired = createItem({ kind: 'balance', name: 'Old card', start: 100, expiration: '2027-01-31' });
    const order = sortForHome([expired, zeta, balance, alpha, credit, overdue], {}, on).map((i) => i.name);
    expect(order).toEqual(['Registration', 'Dining', 'Gift', 'Alpha', 'Zeta', 'Old card']);
    expect(dueDate(zeta, [], on)).toBeNull();
  });
});

describe('criterion 17 — changing a schedule applies going forward', () => {
  it('quarterly -> monthly on Feb 10 counts only February spends', () => {
    const credit = createItem({ kind: 'credit', name: 'C', start: 10000, schedule: quarterly });
    let entries = add(credit, [], 'spend', '2027-01-20', 3000);
    entries = add(credit, entries, 'spend', '2027-02-05', 1000);
    expect(remaining(credit, entries, '2027-02-10')).toBe(6000);
    const changed = updateItem(credit, { schedule: monthly });
    expect(remaining(changed, entries, '2027-02-10')).toBe(9000);
    expect(dueDate(changed, entries, '2027-02-10')).toBe('2027-03-01');
    expect(entries.map((e) => e.remainingAfter)).toEqual([7000, 6000]);
  });
});
