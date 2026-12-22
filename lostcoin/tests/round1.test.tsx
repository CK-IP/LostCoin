// Review round 1 tests (issue #1). Written before the fixes.
// Screen contract additions:
// - Adjust entry form has a select labelled "Direction" with options "decrease" and "increase";
//   the Amount is typed without a sign.
// - Saving an edited item whose current total would drop below zero opens the
//   "This takes it below zero" dialog (Confirm / Cancel) before saving.
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/ui/App';
import { openStore, type Store } from '../src/storage/store';
import { createItem, planEntry } from '../src/domain/items';

let n = 0;
let store: Store;

beforeEach(async () => {
  store = await openStore(`lostcoin-r1-${Date.now()}-${n++}`);
});
afterEach(() => store.close());

async function seedCard() {
  const card = createItem({ kind: 'balance', name: 'Home Depot', start: 15000 });
  await store.saveItem(card);
  await store.addEntry(planEntry(card, [], { type: 'spend', amount: 3000, date: '2027-01-10' }).entry);
  return card;
}

async function open(name: string, s: Store = store) {
  const user = userEvent.setup();
  render(<App store={s} />);
  await user.click(await screen.findByRole('button', { name: new RegExp(name) }));
  return user;
}

describe('round 1 — a negative starting amount is refused', () => {
  it('createItem rejects start below zero', () => {
    expect(() => createItem({ kind: 'balance', name: 'Gift', start: -5000 })).toThrow();
    expect(() => createItem({ kind: 'pack', name: 'Tennis', start: -3, unitLabel: 'classes' })).toThrow();
  });

  it('the add form shows an error and saves nothing', async () => {
    const user = userEvent.setup();
    render(<App store={store} />);
    await user.click(await screen.findByRole('button', { name: 'Add item' }));
    await user.selectOptions(screen.getByLabelText('Kind'), 'balance');
    await user.type(screen.getByLabelText('Name'), 'Gift');
    await user.type(screen.getByLabelText('Starting amount'), '-50');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(await store.listItems()).toEqual([]);
  });
});

describe('round 1 — editing the starting amount below what was spent warns first', () => {
  it('cancel keeps the old amount; confirm saves and shows the true negative', async () => {
    const card = await seedCard(); // $150, spent $30 -> $120
    const user = await open('Home Depot');
    const edit = async () => {
      await user.click(screen.getByRole('button', { name: 'Edit item' }));
      const field = screen.getByLabelText('Starting amount');
      await user.clear(field);
      await user.type(field, '10');
      await user.click(screen.getByRole('button', { name: 'Save' }));
    };

    await edit();
    let dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect((await store.listItems())[0].start).toBe(15000);

    if (!screen.queryByLabelText('Starting amount')) await user.click(screen.getByRole('button', { name: 'Edit item' }));
    const field = screen.getByLabelText('Starting amount');
    await user.clear(field);
    await user.type(field, '10');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    await waitFor(async () => expect((await store.listItems())[0].start).toBe(1000));
    expect(await screen.findByTestId('remaining')).toHaveTextContent(/[-−]\$20\.00/);
    expect(card.id).toBe((await store.listItems())[0].id);
  });

  it('editing to an amount that stays at or above zero saves with no dialog', async () => {
    await seedCard();
    const user = await open('Home Depot');
    await user.click(screen.getByRole('button', { name: 'Edit item' }));
    const field = screen.getByLabelText('Starting amount');
    await user.clear(field);
    await user.type(field, '30');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect((await store.listItems())[0].start).toBe(3000));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('round 1 — adjust direction does not depend on typing a minus sign', () => {
  it('Decrease $5 on $120 gives $115; Increase $10 then gives $125', async () => {
    const card = await seedCard();
    const user = await open('Home Depot');
    const adjust = async (direction: 'decrease' | 'increase', amount: string) => {
      await user.click(screen.getByRole('button', { name: 'Adjust' }));
      await user.selectOptions(screen.getByLabelText('Direction'), direction);
      await user.type(screen.getByLabelText('Amount'), amount);
      await user.click(screen.getByRole('button', { name: 'Save entry' }));
    };
    await adjust('decrease', '5');
    await waitFor(() => expect(screen.getByTestId('remaining')).toHaveTextContent('$115.00'));
    await adjust('increase', '10');
    await waitFor(() => expect(screen.getByTestId('remaining')).toHaveTextContent('$125.00'));
    const amounts = (await store.listEntries(card.id)).map((e) => e.amount);
    expect(amounts).toEqual([3000, -500, 1000]);
  });
});

describe('round 1 — a failed screen refresh after a save does not invite a duplicate', () => {
  it('the entry form closes once the entry is saved, even if reloading the list fails', async () => {
    const card = await seedCard();
    let calls = 0;
    const flaky: Store = {
      ...store,
      listAllEntries: async () => {
        calls += 1;
        if (calls === 2) throw new Error('temporary read failure');
        return store.listAllEntries();
      },
    };
    const user = await open('Home Depot', flaky);
    await user.click(screen.getByRole('button', { name: 'Spend' }));
    await user.type(screen.getByLabelText('Amount'), '10');
    await user.click(screen.getByRole('button', { name: 'Save entry' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save entry' })).not.toBeInTheDocument());
    expect(await store.listEntries(card.id)).toHaveLength(2);
  });
});
