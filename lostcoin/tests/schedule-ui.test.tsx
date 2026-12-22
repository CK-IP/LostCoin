// Acceptance tests for issue #2 — schedules on screen (criteria 18–21).
// The clock is set to 2027-03-10 (local time) so "today" is fixed.
//
// Screen contract additions (labels / options):
// - "Repeats" select (values: none, monthly, quarterly, twice-a-year, yearly, custom) — only for credit,
//   subscription, inventory, maintenance. Subscription has no "none" option and defaults to monthly.
// - yearly -> "Yearly reset" select (calendar | anniversary); anniversary -> "Anniversary date".
// - custom -> "Every" (whole number), "Interval" select (days | weeks | months), "Starts on" (date).
// - inventory / maintenance -> "Counts from" select (fixed | rolling) once Repeats is not none.
// - With a fixed schedule "Next due" is hidden; with none or rolling it is shown.
// - Status text: credit "Resets YYYY-MM-DD"; overdue "Overdue since YYYY-MM-DD"; expired "Expired".
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/ui/App';
import { openStore, type Store } from '../src/storage/store';
import { createItem, planEntry, type Kind } from '../src/domain/items';

let n = 0;
let store: Store;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 2, 10, 12, 0, 0));
  store = await openStore(`lostcoin-sched-${Date.now()}-${n++}`);
});
afterEach(() => {
  store.close();
  vi.useRealTimers();
});

async function openAddForm(kind: Kind) {
  const user = userEvent.setup();
  const view = render(<App store={store} />);
  await user.click(await screen.findByRole('button', { name: 'Add item' }));
  await user.selectOptions(screen.getByLabelText('Kind'), kind);
  return { user, ...view };
}

const optionValues = (label: string) =>
  [...(screen.getByLabelText(label) as HTMLSelectElement).options].map((o) => o.value);

describe('criterion 18 — a schedule is saved and read back', () => {
  it('a fresh store returns the same schedule', async () => {
    const name = `lostcoin-sched-persist-${Date.now()}`;
    const first = await openStore(name);
    const credit = createItem({
      kind: 'credit',
      name: 'Travel',
      start: 30000,
      schedule: { type: 'fixed', every: 12, unit: 'months', anchor: '2020-08-15' },
    });
    await first.saveItem(credit);
    first.close();
    const second = await openStore(name);
    expect((await second.listItems())[0]).toEqual(credit);
    second.close();
  });
});

describe('criterion 19 — schedule fields on the form', () => {
  it.each(['pack', 'balance'] as Kind[])('%s has no Repeats field', async (kind) => {
    await openAddForm(kind);
    expect(screen.queryByLabelText('Repeats')).not.toBeInTheDocument();
  });

  it('credit: Repeats options; yearly asks calendar or anniversary; anniversary asks the date', async () => {
    const { user } = await openAddForm('credit');
    expect(optionValues('Repeats')).toEqual(['none', 'monthly', 'quarterly', 'twice-a-year', 'yearly', 'custom']);
    expect(screen.queryByLabelText('Counts from')).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Repeats'), 'yearly');
    expect(optionValues('Yearly reset')).toEqual(['calendar', 'anniversary']);
    await user.selectOptions(screen.getByLabelText('Yearly reset'), 'anniversary');
    expect(screen.getByLabelText('Anniversary date')).toBeInTheDocument();
    expect(screen.queryByLabelText('Next due')).not.toBeInTheDocument();
  });

  it('custom asks Every, Interval and Starts on', async () => {
    const { user } = await openAddForm('credit');
    await user.selectOptions(screen.getByLabelText('Repeats'), 'custom');
    expect(screen.getByLabelText('Every')).toBeInTheDocument();
    expect(optionValues('Interval')).toEqual(['days', 'weeks', 'months']);
    expect(screen.getByLabelText('Starts on')).toBeInTheDocument();
  });

  it('subscription defaults to monthly and cannot be "none"', async () => {
    await openAddForm('subscription');
    expect((screen.getByLabelText('Repeats') as HTMLSelectElement).value).toBe('monthly');
    expect(optionValues('Repeats')).not.toContain('none');
  });

  it('maintenance: Counts from appears; rolling shows Next due, fixed hides it', async () => {
    const { user } = await openAddForm('maintenance');
    expect(screen.queryByLabelText('Counts from')).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Repeats'), 'yearly');
    expect(optionValues('Counts from')).toEqual(['fixed', 'rolling']);
    await user.selectOptions(screen.getByLabelText('Counts from'), 'rolling');
    expect(screen.getByLabelText('Next due')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Counts from'), 'fixed');
    expect(screen.queryByLabelText('Next due')).not.toBeInTheDocument();
  });

  it('saving a quarterly credit through the form stores the schedule', async () => {
    const { user } = await openAddForm('credit');
    await user.type(screen.getByLabelText('Name'), 'Dining');
    await user.type(screen.getByLabelText('Starting amount'), '100');
    await user.selectOptions(screen.getByLabelText('Repeats'), 'quarterly');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect(await store.listItems()).toHaveLength(1));
    const [saved] = await store.listItems();
    expect(saved.schedule).toMatchObject({ type: 'fixed', every: 3, unit: 'months' });
    expect(saved.schedule?.anchor?.slice(5)).toBe('01-01');
  });

  it('saving a rolling 12-month maintenance item through the form', async () => {
    const { user } = await openAddForm('maintenance');
    await user.type(screen.getByLabelText('Name'), 'Car inspection');
    await user.selectOptions(screen.getByLabelText('Repeats'), 'yearly');
    await user.selectOptions(screen.getByLabelText('Counts from'), 'rolling');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect(await store.listItems()).toHaveLength(1));
    expect((await store.listItems())[0].schedule).toEqual({ type: 'rolling', every: 12, unit: 'months' });
  });

  it('every control on the schedule form has a label', async () => {
    const { user, container } = await openAddForm('credit');
    await user.selectOptions(screen.getByLabelText('Repeats'), 'custom');
    for (const el of container.querySelectorAll('input, select, textarea')) {
      const id = el.getAttribute('id');
      expect(id && container.querySelector(`label[for="${id}"]`), el.outerHTML).toBeTruthy();
    }
  });
});

describe('criterion 20 — status on screen (today is 2027-03-10)', () => {
  it('quarterly credit shows what is left this period and when it resets', async () => {
    const credit = createItem({
      kind: 'credit',
      name: 'Dining',
      start: 10000,
      schedule: { type: 'fixed', every: 3, unit: 'months', anchor: '2000-01-01' },
    });
    await store.saveItem(credit);
    await store.addEntry(planEntry(credit, [], { type: 'spend', amount: 6000, date: '2027-03-01' }).entry);
    await store.addEntry(planEntry(credit, [], { type: 'spend', amount: 1000, date: '2026-12-15' }).entry);
    const user = userEvent.setup();
    render(<App store={store} />);
    await user.click(await screen.findByRole('button', { name: /Dining/ }));
    expect(screen.getByTestId('remaining')).toHaveTextContent('$40.00');
    expect(screen.getByText(/Resets 2027-04-01/)).toBeInTheDocument();
  });

  it('overdue maintenance is first and expired balance is last', async () => {
    await store.saveItem(createItem({ kind: 'balance', name: 'Old card', start: 5000, expiration: '2027-02-01' }));
    await store.saveItem(createItem({ kind: 'balance', name: 'Gift', start: 5000, expiration: '2027-06-01' }));
    await store.saveItem(
      createItem({
        kind: 'maintenance',
        name: 'Registration',
        schedule: { type: 'fixed', every: 12, unit: 'months', anchor: '2027-03-01' },
      }),
    );
    render(<App store={store} />);
    await screen.findByRole('button', { name: /Registration/ });
    const rows = screen
      .getAllByRole('button')
      .map((b) => b.textContent ?? '')
      .filter((t) => /Registration|Gift|Old card/.test(t));
    expect(rows[0]).toMatch(/Registration/);
    expect(rows[0]).toMatch(/Overdue since 2027-03-01/);
    expect(rows[2]).toMatch(/Old card/);
    expect(rows[2]).toMatch(/Expired/);
  });

  it('an expired item shows Expired and $0.00; a spend dated today is refused, one dated before expiry is kept', async () => {
    const card = createItem({ kind: 'balance', name: 'Old card', start: 5000, expiration: '2027-02-01' });
    await store.saveItem(card);
    const user = userEvent.setup();
    render(<App store={store} />);
    await user.click(await screen.findByRole('button', { name: /Old card/ }));
    expect(screen.getAllByText(/Expired/).length).toBeGreaterThan(0);
    expect(screen.getByTestId('remaining')).toHaveTextContent('$0.00');

    await user.click(screen.getByRole('button', { name: 'Spend' }));
    await user.type(screen.getByLabelText('Amount'), '10');
    await user.click(screen.getByRole('button', { name: 'Save entry' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(await store.listEntries(card.id)).toEqual([]);

    const date = screen.getByLabelText('Date');
    await user.clear(date);
    await user.type(date, '2027-01-20');
    await user.click(screen.getByRole('button', { name: 'Save entry' }));
    await waitFor(async () => expect(await store.listEntries(card.id)).toHaveLength(1));
    expect((await store.listEntries(card.id))[0].remainingAfter).toBe(4000);
  });
});
