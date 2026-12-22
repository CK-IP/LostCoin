// Review round 3 tests for issue #2 (redesign: lossless schedule editing).
// scheduleFromChoice(kind, choice, nextChargeDate, previous?) keeps previous.schedule exactly
// when the choices describe the same schedule; it builds a new one only when the schedule is changed.
// Clock: 2026-12-21 (local).
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/ui/App';
import { openStore, type Store } from '../src/storage/store';
import { choiceFromSchedule, createItem, scheduleFromChoice, type Item, type Schedule } from '../src/domain/items';

let n = 0;
let store: Store;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 21, 12, 0, 0));
  store = await openStore(`lostcoin-s-r3-${Date.now()}-${n++}`);
});
afterEach(() => {
  store.close();
  vi.useRealTimers();
});

const monthlyDec1: Schedule = { type: 'fixed', every: 1, unit: 'months', anchor: '2026-12-01' };

describe('round 3 — saving without changing the schedule keeps it exactly', () => {
  const cases: [string, Item][] = [
    ['monthly maintenance anchored Dec 1', createItem({ kind: 'maintenance', name: 'HVAC', schedule: monthlyDec1 })],
    [
      'quarterly inventory anchored Oct 1',
      createItem({
        kind: 'inventory',
        name: 'Filters',
        start: 2,
        unitLabel: 'filters',
        schedule: { type: 'fixed', every: 3, unit: 'months', anchor: '2026-10-01' },
      }),
    ],
    [
      'yearly anniversary credit',
      createItem({ kind: 'credit', name: 'Travel', start: 100, schedule: { type: 'fixed', every: 12, unit: 'months', anchor: '2020-08-15' } }),
    ],
    [
      'custom every 10 days',
      createItem({ kind: 'credit', name: 'C', start: 100, schedule: { type: 'fixed', every: 10, unit: 'days', anchor: '2026-11-03' } }),
    ],
    [
      'rolling maintenance',
      createItem({ kind: 'maintenance', name: 'Car', schedule: { type: 'rolling', every: 12, unit: 'months' } }),
    ],
  ];

  it.each(cases)('%s', (_label, item) => {
    const same = scheduleFromChoice(item.kind, choiceFromSchedule(item), item.nextChargeDate, item);
    expect(same).toEqual(item.schedule);
  });

  it('changing the schedule builds a new one: monthly -> quarterly starts at the next quarter', () => {
    const item = createItem({ kind: 'maintenance', name: 'HVAC', schedule: monthlyDec1 });
    const changed = scheduleFromChoice('maintenance', { ...choiceFromSchedule(item), repeat: 'quarterly' }, undefined, item);
    expect(changed).toEqual({ type: 'fixed', every: 3, unit: 'months', anchor: '2027-01-01' });
  });

  it('switching fixed -> rolling is a change', () => {
    const item = createItem({ kind: 'maintenance', name: 'HVAC', schedule: monthlyDec1 });
    const changed = scheduleFromChoice('maintenance', { ...choiceFromSchedule(item), rolling: true }, undefined, item);
    expect(changed).toEqual({ type: 'rolling', every: 1, unit: 'months' });
  });
});

describe('round 3 — on screen: editing only the notes leaves the schedule and overdue status alone', () => {
  it('monthly maintenance anchored Dec 1 stays "Overdue since 2026-12-01" after a notes-only edit', async () => {
    const item = createItem({ kind: 'maintenance', name: 'HVAC check', schedule: monthlyDec1 });
    await store.saveItem(item);
    const user = userEvent.setup();
    render(<App store={store} />);
    await user.click(await screen.findByRole('button', { name: /HVAC check/ }));
    await user.click(screen.getByRole('button', { name: 'Edit item' }));
    await user.type(screen.getByLabelText('Notes'), 'filter in garage');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect((await store.listItems())[0].notes).toBe('filter in garage'));
    expect((await store.listItems())[0].schedule).toEqual(monthlyDec1);
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('button', { name: /HVAC check/ })).toHaveTextContent('Overdue since 2026-12-01');
  });
});
