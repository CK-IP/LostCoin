// Review round 1 tests for issue #2. Written before the fixes. Clock: 2026-12-21 (local).
// New domain helper: afterEntry(item, entry) returns the item as it should be saved after an entry
// (a done/spend on a task item with no schedule clears its one-time "Next due").
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/ui/App';
import { openStore, type Store } from '../src/storage/store';
import {
  afterEntry,
  createItem,
  dueDate,
  overdueSince,
  planEntry,
  scheduleFromChoice,
  statusText,
  type ScheduleChoice,
} from '../src/domain/items';

let n = 0;
let store: Store;
const ON = '2026-12-21';

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 21, 12, 0, 0));
  store = await openStore(`lostcoin-s-r1-${Date.now()}-${n++}`);
});
afterEach(() => {
  store.close();
  vi.useRealTimers();
});

const choice = (repeat: ScheduleChoice['repeat'], extra: Partial<ScheduleChoice> = {}): ScheduleChoice => ({
  repeat,
  rolling: false,
  yearlyReset: 'calendar',
  interval: 'months',
  ...extra,
});

describe('round 1 — a new fixed maintenance/inventory item is not overdue on day one', () => {
  it('monthly fixed maintenance saved today is due on the next 1st, not overdue', () => {
    const item = createItem({ kind: 'maintenance', name: 'HVAC check', schedule: scheduleFromChoice('maintenance', choice('monthly')) });
    expect(overdueSince(item, [], ON)).toBeNull();
    expect(dueDate(item, [], ON)).toBe('2027-01-01');
  });

  it('quarterly fixed inventory saved today is due on the next quarter start', () => {
    const item = createItem({
      kind: 'inventory',
      name: 'Filters',
      start: 2,
      unitLabel: 'filters',
      schedule: scheduleFromChoice('inventory', choice('quarterly')),
    });
    expect(overdueSince(item, [], ON)).toBeNull();
    expect(dueDate(item, [], ON)).toBe('2027-01-01');
  });

  it('credits keep calendar presets anchored on Jan 1 (resets unchanged)', () => {
    const credit = createItem({ kind: 'credit', name: 'Dining', start: 10000, schedule: scheduleFromChoice('credit', choice('quarterly')) });
    expect(credit.schedule?.anchor?.slice(5)).toBe('01-01');
    expect(dueDate(credit, [], ON)).toBe('2027-01-01');
  });

  it('a typed anchor years in the past, never done, is overdue only since its latest date', () => {
    const item = createItem({
      kind: 'maintenance',
      name: 'Boiler service',
      schedule: { type: 'fixed', every: 12, unit: 'months', anchor: '2020-03-01' },
    });
    expect(overdueSince(item, [], ON)).toBe('2026-03-01');
  });
});

describe('round 1 — marking a one-time due item done clears it', () => {
  it('maintenance with no schedule: done clears Next due, so it is no longer overdue', () => {
    const item = createItem({ kind: 'maintenance', name: 'Smoke detector', nextDue: '2026-11-01' });
    expect(overdueSince(item, [], ON)).toBe('2026-11-01');
    const entry = planEntry(item, [], { type: 'done', date: '2026-11-05' }).entry;
    const saved = afterEntry(item, entry);
    expect(saved.nextDue).toBeUndefined();
    expect(overdueSince(saved, [entry], ON)).toBeNull();
    expect(statusText(saved, [entry], ON)).not.toMatch(/Overdue/);
  });

  it('inventory with no schedule: a spend clears the change date; replenish does not', () => {
    const item = createItem({ kind: 'inventory', name: 'Filters', start: 3, unitLabel: 'filters', nextDue: '2026-12-01' });
    const top = planEntry(item, [], { type: 'replenish', amount: 1, date: '2026-12-10' }).entry;
    expect(afterEntry(item, top).nextDue).toBe('2026-12-01');
    const used = planEntry(item, [top], { type: 'spend', amount: 1, date: '2026-12-15' }).entry;
    expect(afterEntry(item, used).nextDue).toBeUndefined();
  });

  it('items with a schedule are returned unchanged', () => {
    const item = createItem({
      kind: 'maintenance',
      name: 'Car',
      nextDue: '2027-05-01',
      schedule: { type: 'rolling', every: 12, unit: 'months' },
    });
    const entry = planEntry(item, [], { type: 'done', date: '2026-12-01' }).entry;
    expect(afterEntry(item, entry)).toEqual(item);
  });

  it('on screen: marking done saves the cleared item and the row is no longer Overdue', async () => {
    const item = createItem({ kind: 'maintenance', name: 'Smoke detector', nextDue: '2026-11-01' });
    await store.saveItem(item);
    const user = userEvent.setup();
    render(<App store={store} />);
    await user.click(await screen.findByRole('button', { name: /Smoke detector/ }));
    await user.click(screen.getByRole('button', { name: 'Mark done' }));
    await user.click(screen.getByRole('button', { name: 'Save entry' }));
    await waitFor(async () => expect((await store.listItems())[0].nextDue).toBeUndefined());
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('button', { name: /Smoke detector/ })).not.toHaveTextContent(/Overdue/);
  });
});

describe('round 1 — the item screen shows one, computed date', () => {
  it('subscription shows the computed next charge and not the stale stored date', async () => {
    await store.saveItem(createItem({ kind: 'subscription', name: 'Streaming', price: 1599, nextChargeDate: '2026-01-05' }));
    const user = userEvent.setup();
    render(<App store={store} />);
    await user.click(await screen.findByRole('button', { name: /Streaming/ }));
    expect(screen.getByText(/Next charge 2027-01-05/)).toBeInTheDocument();
    expect(screen.queryByText(/2026-01-05/)).not.toBeInTheDocument();
  });

  it('rolling maintenance after a done does not show the old typed first due', async () => {
    const item = createItem({
      kind: 'maintenance',
      name: 'Car inspection',
      nextDue: '2027-05-01',
      schedule: { type: 'rolling', every: 12, unit: 'months' },
    });
    await store.saveItem(item);
    await store.addEntry(planEntry(item, [], { type: 'done', date: '2026-12-01' }).entry);
    const user = userEvent.setup();
    render(<App store={store} />);
    await user.click(await screen.findByRole('button', { name: /Car inspection/ }));
    expect(screen.getByText(/Due 2027-12-01/)).toBeInTheDocument();
    expect(screen.queryByText(/2027-05-01/)).not.toBeInTheDocument();
  });
});

describe('round 1 — "Every" has a sensible limit', () => {
  it('createItem refuses Every above 1000 and accepts 1000', () => {
    expect(() =>
      createItem({ kind: 'credit', name: 'C', start: 100, schedule: { type: 'fixed', every: 5000000, unit: 'months', anchor: '2026-12-21' } }),
    ).toThrow();
    expect(
      createItem({ kind: 'credit', name: 'C', start: 100, schedule: { type: 'fixed', every: 1000, unit: 'days', anchor: '2026-12-21' } })
        .schedule?.every,
    ).toBe(1000);
  });

  it('the Every field says its maximum', async () => {
    const user = userEvent.setup();
    render(<App store={store} />);
    await user.click(await screen.findByRole('button', { name: 'New Coin' }));
    await user.selectOptions(screen.getByLabelText('Repeats'), 'custom');
    expect(screen.getByLabelText('Every')).toHaveAttribute('max', '1000');
  });
});
