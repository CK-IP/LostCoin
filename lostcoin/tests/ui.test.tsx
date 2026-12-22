// Acceptance tests for issue #1 — screens (criteria 9, 11, 13, 15, 17, 18, 19).
//
// Screen contract the app must follow (accessible names):
// - Home: button "Add item"; each item is a button whose name includes the item's name.
// - Add form: select "Kind" (values credit|pack|balance|subscription|inventory|maintenance), text "Name",
//   and per kind: "Starting amount", "Unit", "Price", "Next charge date", "Expiration", "Next due", "Notes";
//   button "Save".
// - Item screen: the remaining amount in an element with data-testid="remaining"
//   (data-negative="true" when below zero); action buttons "Spend", "Replenish", "Adjust", "Mark done";
//   entry form with "Amount" (not for Mark done), "Date", "Note" and button "Save entry";
//   button "Delete item"; button "Back".
// - Confirmations use a dialog (role "dialog") with buttons "Confirm"/"Cancel" (below zero)
//   or "Delete"/"Cancel" (delete item).
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/ui/App';
import { openStore, type Store } from '../src/storage/store';
import { createItem, type Kind } from '../src/domain/items';

let n = 0;
let store: Store;
let fetchSpy: ReturnType<typeof vi.fn>;
let xhrSpy: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 1, 12));
  store = await openStore(`lostcoin-ui-${Date.now()}-${n++}`);
  // criterion 17: any network use fails the test
  fetchSpy = vi.fn(() => {
    throw new Error('network call');
  });
  xhrSpy = vi.fn(() => {
    throw new Error('network call');
  });
  vi.stubGlobal('fetch', fetchSpy);
  vi.stubGlobal('XMLHttpRequest', xhrSpy);
});

afterEach(() => {
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(xhrSpy).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  store.close();
  vi.useRealTimers();
});

async function openItem(name: string) {
  const user = userEvent.setup();
  render(<App store={store} />);
  await user.click(await screen.findByRole('button', { name: new RegExp(name) }));
  return user;
}

describe('criterion 9 — below-zero warning on screen', () => {
  async function spend(user: ReturnType<typeof userEvent.setup>, amount: string) {
    await user.click(screen.getByRole('button', { name: 'Spend' }));
    const field = screen.getByLabelText('Amount');
    await user.clear(field);
    await user.type(field, amount);
    await user.click(screen.getByRole('button', { name: 'Save entry' }));
  }

  it('spending exactly what is left gives no warning and $0.00', async () => {
    await store.saveItem(createItem({ kind: 'balance', name: 'Gift card', start: 2000 }));
    const user = await openItem('Gift card');
    await spend(user, '20');
    await waitFor(() => expect(screen.getByTestId('remaining')).toHaveTextContent('$0.00'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('cancel keeps $20 and adds nothing', async () => {
    const card = createItem({ kind: 'balance', name: 'Gift card', start: 2000 });
    await store.saveItem(card);
    const user = await openItem('Gift card');
    await spend(user, '25');
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByTestId('remaining')).toHaveTextContent('$20.00');
    expect(await store.listEntries(card.id)).toEqual([]);
  });

  it('confirm shows the true -$5.00, marked negative', async () => {
    const card = createItem({ kind: 'balance', name: 'Gift card', start: 2000 });
    await store.saveItem(card);
    const user = await openItem('Gift card');
    await spend(user, '25');
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(screen.getByTestId('remaining')).toHaveTextContent(/[-−]\$5\.00/));
    expect(screen.getByTestId('remaining')).toHaveAttribute('data-negative', 'true');
    expect(await store.listEntries(card.id)).toHaveLength(1);
  });
});

describe('criterion 11 — subscription screen has no spend actions', () => {
  it('shows price and next charge, without Spend/Replenish/Adjust', async () => {
    await store.saveItem(
      createItem({ kind: 'subscription', name: 'Streaming', price: 1599, nextChargeDate: '2027-01-05' }),
    );
    await openItem('Streaming');
    expect(screen.getByText(/\$15\.99/)).toBeInTheDocument();
    for (const name of ['Spend', 'Replenish', 'Adjust', 'Mark done']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });
});

describe('criterion 10 — maintenance screen', () => {
  it('has "Mark done" and no amount field', async () => {
    await store.saveItem(createItem({ kind: 'maintenance', name: 'Car inspection' }));
    const user = await openItem('Car inspection');
    expect(screen.queryByRole('button', { name: 'Spend' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Mark done' }));
    expect(screen.queryByLabelText('Amount')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Date')).toBeInTheDocument();
  });
});

describe('criterion 13 — home list order', () => {
  it('lists B, A, then C, D', async () => {
    await store.saveItem(createItem({ kind: 'balance', name: 'Alpha', start: 1, nextDue: '2027-01-05' }));
    await store.saveItem(createItem({ kind: 'balance', name: 'Bravo', start: 1, expiration: '2027-01-02' }));
    await store.saveItem(createItem({ kind: 'balance', name: 'Delta', start: 1 }));
    await store.saveItem(createItem({ kind: 'maintenance', name: 'Charlie' }));
    render(<App store={store} />);
    await screen.findByRole('button', { name: /Alpha/ });
    const names = screen
      .getAllByRole('button')
      .map((b) => b.textContent ?? '')
      .map((t) => ['Alpha', 'Bravo', 'Charlie', 'Delta'].find((x) => t.includes(x)))
      .filter(Boolean);
    expect(names).toEqual(['Bravo', 'Alpha', 'Charlie', 'Delta']);
  });
});

describe('criterion 15 — delete needs confirmation', () => {
  it('cancel keeps the item; delete removes it and its log', async () => {
    const card = createItem({ kind: 'balance', name: 'Old card', start: 1000 });
    await store.saveItem(card);
    const user = await openItem('Old card');

    await user.click(screen.getByRole('button', { name: 'Delete item' }));
    let dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(await store.listItems()).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Delete item' }));
    dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(async () => expect(await store.listItems()).toHaveLength(0));
    expect(screen.queryByRole('button', { name: /Old card/ })).not.toBeInTheDocument();
  });
});

describe('criteria 1, 12, 18, 19 — add form for each kind', () => {
  const kinds: Kind[] = ['credit', 'pack', 'balance', 'subscription', 'inventory', 'maintenance'];
  const forbidden = /card.?number|account|password|login|cvv|\bpin\b/i;

  it.each(kinds)('%s form: every field labelled, no secret fields, expiration only where allowed', async (kind) => {
    const user = userEvent.setup();
    const { container } = render(<App store={store} />);
    await user.click(await screen.findByRole('button', { name: 'Add item' }));
    await user.selectOptions(screen.getByLabelText('Kind'), kind);

    const controls = container.querySelectorAll('input, select, textarea');
    expect(controls.length).toBeGreaterThan(1);
    for (const el of controls) {
      const id = el.getAttribute('id');
      const label = id ? container.querySelector(`label[for="${id}"]`) : null;
      expect(label, `control ${el.outerHTML} needs a label tied with for/id`).not.toBeNull();
      expect(label!.textContent ?? '').not.toMatch(forbidden);
      expect(el.getAttribute('name') ?? '').not.toMatch(forbidden);
    }

    const hasExpiration = screen.queryByLabelText('Expiration') !== null;
    expect(hasExpiration).toBe(['credit', 'pack', 'balance', 'inventory'].includes(kind));
    const hasNextDue = screen.queryByLabelText('Next due') !== null;
    expect(hasNextDue).toBe(kind !== 'subscription');
    expect(screen.queryByLabelText('Next charge date') !== null).toBe(kind === 'subscription');
  });

  it('adding a pack through the form saves it and shows "10 classes"', async () => {
    const user = userEvent.setup();
    render(<App store={store} />);
    await user.click(await screen.findByRole('button', { name: 'Add item' }));
    await user.selectOptions(screen.getByLabelText('Kind'), 'pack');
    await user.type(screen.getByLabelText('Name'), 'Tennis');
    await user.type(screen.getByLabelText('Starting amount'), '10');
    await user.type(screen.getByLabelText('Unit'), 'classes');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect(await store.listItems()).toHaveLength(1));
    const [saved] = await store.listItems();
    expect(saved).toMatchObject({ kind: 'pack', name: 'Tennis', start: 10, unitLabel: 'classes' });
    expect(await screen.findByRole('button', { name: /Tennis/ })).toHaveTextContent('10 classes');
  });
});
