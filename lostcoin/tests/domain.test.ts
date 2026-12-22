// Acceptance tests for issue #1 — domain rules (items, entries, remaining, due).
// Amounts: dollars are integer cents; packs/inventory are integer counts.
import {
  createItem,
  updateItem,
  planEntry,
  remaining,
  allowedActions,
  lastDone,
  dueDate,
  sortForHome,
  parseMoney,
  formatRemaining,
  ITEM_FIELDS,
  ENTRY_FIELDS,
  type Item,
  type Entry,
  type Kind,
} from '../src/domain/items';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 1, 12));
});

afterEach(() => {
  vi.useRealTimers();
});

// Logs entries the way the app does: plan, then keep the entry.
function log(item: Item, entries: Entry[], type: Entry['type'], amount: number, date = '2027-01-10', note?: string) {
  const plan = planEntry(item, entries, { type, amount, date, note });
  return [...entries, plan.entry];
}

describe('criterion 1 — six kinds with the right unit', () => {
  it('creates each kind with its unit', () => {
    const credit = createItem({ kind: 'credit', name: 'Amex dining', start: 10000 });
    const pack = createItem({ kind: 'pack', name: 'Tennis', start: 10, unitLabel: 'classes' });
    const balance = createItem({ kind: 'balance', name: 'Home Depot', start: 15000 });
    const sub = createItem({ kind: 'subscription', name: 'Streaming', price: 1599, nextChargeDate: '2027-01-05' });
    const inv = createItem({ kind: 'inventory', name: 'Water filter', start: 2, unitLabel: 'filters' });
    const maint = createItem({ kind: 'maintenance', name: 'Car inspection' });

    expect(credit.kind).toBe('credit');
    expect(formatRemaining(credit, 10000)).toBe('$100.00');
    expect(formatRemaining(balance, 15000)).toBe('$150.00');
    expect(formatRemaining(pack, 10)).toBe('10 classes');
    expect(formatRemaining(inv, 2)).toBe('2 filters');
    expect(sub.price).toBe(1599);
    expect(sub.nextChargeDate).toBe('2027-01-05');
    expect(maint.kind).toBe('maintenance');
    expect(maint.start).toBeUndefined();
  });

  it('gives every created item a unique id', () => {
    const a = createItem({ kind: 'balance', name: 'A', start: 100 });
    const b = createItem({ kind: 'balance', name: 'B', start: 100 });
    expect(a.id).toBeTruthy();
    expect(a.id).not.toBe(b.id);
  });

  it('rejects an item without a name', () => {
    expect(() => createItem({ kind: 'balance', name: '  ', start: 100 })).toThrow();
  });
});

describe('criterion 2 — balance: $150, spend $30, replenish $50', () => {
  it('ends at $170 and each row keeps its remaining-after', () => {
    const card = createItem({ kind: 'balance', name: 'Home Depot', start: parseMoney('150') });
    let entries: Entry[] = [];
    entries = log(card, entries, 'spend', parseMoney('30'));
    entries = log(card, entries, 'replenish', parseMoney('50'));
    expect(remaining(card, entries)).toBe(17000);
    expect(entries.map((e) => e.remainingAfter)).toEqual([12000, 17000]);
    expect(entries.map((e) => e.type)).toEqual(['spend', 'replenish']);
    expect(entries.every((e) => e.itemId === card.id)).toBe(true);
    expect(formatRemaining(card, remaining(card, entries))).toBe('$170.00');
  });
});

describe('criterion 3 — pack: 10 classes, spend 1', () => {
  it('shows "9 classes"', () => {
    const pack = createItem({ kind: 'pack', name: 'Tennis', start: 10, unitLabel: 'classes' });
    const entries = log(pack, [], 'spend', 1);
    expect(remaining(pack, entries)).toBe(9);
    expect(formatRemaining(pack, 9)).toBe('9 classes');
  });
});

describe('criterion 4 — inventory: 2 filters, +4, -1', () => {
  it('has 5 on hand', () => {
    const inv = createItem({ kind: 'inventory', name: 'Water filter', start: 2, unitLabel: 'filters' });
    let entries = log(inv, [], 'replenish', 4);
    entries = log(inv, entries, 'spend', 1);
    expect(remaining(inv, entries)).toBe(5);
  });
});

describe('criterion 5 — recurring credit: $100, spend $60', () => {
  it('has $40 left', () => {
    const credit = createItem({ kind: 'credit', name: 'Dining', start: 10000 });
    const entries = log(credit, [], 'spend', 6000);
    expect(remaining(credit, entries)).toBe(4000);
  });
});

describe('criterion 6 — exact money math', () => {
  it('$100 minus $19.99 three times is $40.03', () => {
    const card = createItem({ kind: 'balance', name: 'Gift', start: parseMoney('100') });
    let entries: Entry[] = [];
    for (let i = 0; i < 3; i++) entries = log(card, entries, 'spend', parseMoney('19.99'));
    expect(remaining(card, entries)).toBe(4003);
    expect(formatRemaining(card, 4003)).toBe('$40.03');
  });

  it('parses money text to integer cents', () => {
    expect(parseMoney('19.99')).toBe(1999);
    expect(parseMoney('0.1')).toBe(10);
    expect(parseMoney('150')).toBe(15000);
    expect(parseMoney('$1,234.50')).toBe(123450);
  });
});

describe('criterion 7 — adjust', () => {
  it('$150, spend $30, adjust -$5 -> $115; refund +$10 -> $125; the $30 row is unchanged', () => {
    const card = createItem({ kind: 'balance', name: 'Home Depot', start: 15000 });
    let entries = log(card, [], 'spend', 3000);
    const original = { ...entries[0] };
    entries = log(card, entries, 'adjust', -500);
    expect(remaining(card, entries)).toBe(11500);
    entries = log(card, entries, 'adjust', 1000);
    expect(remaining(card, entries)).toBe(12500);
    expect(entries[0]).toEqual(original);
    expect(entries[0].amount).toBe(3000);
  });
});

describe('criterion 8 — entries are append-only', () => {
  it('planEntry never changes earlier entries', () => {
    const card = createItem({ kind: 'balance', name: 'Gift', start: 5000 });
    const entries = log(card, [], 'spend', 1000);
    const frozen = Object.freeze(entries.map((e) => Object.freeze({ ...e })));
    expect(() => planEntry(card, frozen as Entry[], { type: 'spend', amount: 100, date: '2027-01-11' })).not.toThrow();
  });
});

describe('criterion 9 — below zero', () => {
  it('$20 left, spend $20 -> no warning, $0', () => {
    const card = createItem({ kind: 'balance', name: 'Gift', start: 2000 });
    const plan = planEntry(card, [], { type: 'spend', amount: 2000, date: '2027-01-10' });
    expect(plan.goesNegative).toBe(false);
    expect(plan.remainingAfter).toBe(0);
  });

  it('$20 left, spend $25 -> warning; if kept, remaining is the true -$5', () => {
    const card = createItem({ kind: 'balance', name: 'Gift', start: 2000 });
    const plan = planEntry(card, [], { type: 'spend', amount: 2500, date: '2027-01-10' });
    expect(plan.goesNegative).toBe(true);
    expect(plan.remainingAfter).toBe(-500);
    expect(remaining(card, [plan.entry])).toBe(-500);
    expect(formatRemaining(card, -500)).toMatch(/^[-−]\$5\.00$/);
  });
});

describe('criterion 10 — maintenance "mark done"', () => {
  it('only allows "done"; last done is the latest date, not the latest typed', () => {
    const car = createItem({ kind: 'maintenance', name: 'Car inspection', nextDue: '2027-03-05' });
    expect(allowedActions('maintenance')).toEqual(['done']);
    let entries: Entry[] = [];
    entries = [...entries, planEntry(car, entries, { type: 'done', date: '2026-12-15', note: 'passed' }).entry];
    entries = [...entries, planEntry(car, entries, { type: 'done', date: '2026-11-01' }).entry];
    expect(lastDone(entries)).toBe('2026-12-15');
    expect(entries[0].note).toBe('passed');
    expect(entries[0].amount).toBeUndefined();
    // a typed next due stays until changed
    expect(car.nextDue).toBe('2027-03-05');
    expect(dueDate(car)).toBe('2027-03-05');
  });

  it('"done" defaults to today when no date is given', () => {
    const car = createItem({ kind: 'maintenance', name: 'Car inspection' });
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const plan = planEntry(car, [], { type: 'done' });
    expect(plan.entry.date).toBe(today);
  });

  it('rejects an amount-based action on maintenance', () => {
    const car = createItem({ kind: 'maintenance', name: 'Car inspection' });
    expect(() => planEntry(car, [], { type: 'spend', amount: 100, date: '2027-01-10' })).toThrow();
  });

  it('has no last done when never done', () => {
    expect(lastDone([])).toBeNull();
  });
});

describe('criterion 11 — subscription', () => {
  it('$15.99 next charge Jan 5 -> price changed to $17.99; no spend actions', () => {
    const sub = createItem({ kind: 'subscription', name: 'Streaming', price: 1599, nextChargeDate: '2027-01-05' });
    expect(allowedActions('subscription')).toEqual([]);
    const changed = updateItem(sub, { price: 1799 });
    expect(changed.price).toBe(1799);
    expect(changed.nextChargeDate).toBe('2027-01-05');
    expect(dueDate(changed)).toBe('2027-01-05');
    expect(() => planEntry(sub, [], { type: 'spend', amount: 100, date: '2027-01-10' })).toThrow();
  });

  it('rejects expiration or manual next due on a subscription', () => {
    expect(() =>
      createItem({ kind: 'subscription', name: 'S', price: 100, nextChargeDate: '2027-01-05', expiration: '2027-06-01' }),
    ).toThrow();
    expect(() =>
      createItem({ kind: 'subscription', name: 'S', price: 100, nextChargeDate: '2027-01-05', nextDue: '2027-02-01' }),
    ).toThrow();
  });
});

describe('criterion 12 — which kinds take an expiration', () => {
  const withExpiration: Kind[] = ['credit', 'pack', 'balance', 'inventory'];
  it.each(withExpiration)('%s accepts an expiration', (kind) => {
    const item = createItem({ kind, name: 'X', start: 10, unitLabel: 'things', expiration: '2027-06-01' });
    expect(item.expiration).toBe('2027-06-01');
  });

  it('maintenance rejects an expiration', () => {
    expect(() => createItem({ kind: 'maintenance', name: 'M', expiration: '2027-06-01' })).toThrow();
  });

  it('amount-based actions are the same for credit, pack, balance, inventory', () => {
    for (const kind of withExpiration) expect(allowedActions(kind)).toEqual(['spend', 'replenish', 'adjust']);
  });
});

describe('criterion 13 — due date and home order', () => {
  it('due is the earliest of expiration and next due', () => {
    const item = createItem({ kind: 'balance', name: 'X', start: 100, expiration: '2027-03-01', nextDue: '2027-02-01' });
    expect(dueDate(item)).toBe('2027-02-01');
  });

  it('no dates -> no due', () => {
    expect(dueDate(createItem({ kind: 'balance', name: 'X', start: 100 }))).toBeNull();
  });

  it('A Jan 5, B Jan 2, C and D none -> B, A, C, D', () => {
    const a = createItem({ kind: 'balance', name: 'A', start: 1, nextDue: '2027-01-05' });
    const b = createItem({ kind: 'balance', name: 'B', start: 1, expiration: '2027-01-02' });
    const d = createItem({ kind: 'balance', name: 'D', start: 1 });
    const c = createItem({ kind: 'maintenance', name: 'C' });
    expect(sortForHome([d, a, c, b]).map((i) => i.name)).toEqual(['B', 'A', 'C', 'D']);
  });

  it('compares dates as calendar dates across years', () => {
    const late = createItem({ kind: 'balance', name: 'Late', start: 1, nextDue: '2028-01-01' });
    const early = createItem({ kind: 'balance', name: 'Early', start: 1, nextDue: '2027-12-31' });
    expect(sortForHome([late, early]).map((i) => i.name)).toEqual(['Early', 'Late']);
  });
});

describe('criterion 14 — editing affects only the current total', () => {
  it('start $150, spend $30, change start to $200 -> $170; the old row still shows $120', () => {
    const card = createItem({ kind: 'balance', name: 'Home Depot', start: 15000 });
    const entries = log(card, [], 'spend', 3000);
    const edited = updateItem(card, { start: 20000 });
    expect(remaining(edited, entries)).toBe(17000);
    expect(entries[0].remainingAfter).toBe(12000);
    expect(edited.id).toBe(card.id);
  });

  it('editing the name keeps everything else', () => {
    const card = createItem({ kind: 'balance', name: 'Old', start: 15000, notes: 'n' });
    const edited = updateItem(card, { name: 'New' });
    expect(edited.name).toBe('New');
    expect(edited.start).toBe(15000);
    expect(edited.notes).toBe('n');
  });
});

describe('criterion 18 — only allowed fields are stored', () => {
  it('item and entry records contain only allow-listed fields', () => {
    const forbidden = /card.?number|account|password|login|cvv|pin/i;
    for (const f of [...ITEM_FIELDS, ...ENTRY_FIELDS]) expect(f).not.toMatch(forbidden);

    const input = { kind: 'balance', name: 'Gift', start: 100, cardNumber: '4111111111111111', password: 'x' };
    const item = createItem(input as unknown as Parameters<typeof createItem>[0]);
    for (const key of Object.keys(item)) expect(ITEM_FIELDS).toContain(key);
    expect(JSON.stringify(item)).not.toContain('4111111111111111');

    const plan = planEntry(item, [], { type: 'spend', amount: 10, date: '2027-01-10' });
    for (const key of Object.keys(plan.entry)) expect(ENTRY_FIELDS).toContain(key);
  });
});
