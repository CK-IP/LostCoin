// Acceptance tests for issue #14 — a tap outside a confirmation box cancels it (plan criteria C1, C2, C2b, C3).
//
// Contract (src/ui/App.tsx, Confirmation):
// - The confirmation <dialog> has closedby="any" while idle and closedby="closerequest" while its action runs.
// - When 'closedBy' is not in HTMLDialogElement.prototype (as in jsdom), a click whose target is the dialog
//   element itself and whose point lies outside dialog.getBoundingClientRect() closes it with dialog.close(),
//   so the usual close path runs. Clicks on children, or inside the box, do not close it.
// - While the action runs, such a click is ignored.
// - When the browser supports closedBy, the app adds no outside-click behaviour of its own.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/ui/App';
import { openStore, type Store } from '../src/storage/store';
import { createItem } from '../src/domain/items';

let n = 0;
let store: Store;

const BOX = { top: 100, left: 100, right: 300, bottom: 250, width: 200, height: 150, x: 100, y: 100 };
const OUTSIDE = { clientX: 500, clientY: 500 };
const INSIDE = { clientX: 150, clientY: 150 };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 1, 12));
  store = await openStore(`lostcoin-issue14-${Date.now()}-${n++}`);
});

afterEach(() => {
  delete (HTMLDialogElement.prototype as { closedBy?: unknown }).closedBy;
  vi.restoreAllMocks();
  store.close();
  vi.useRealTimers();
});

function placeBox(dialog: HTMLElement) {
  vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue({ ...BOX, toJSON: () => BOX } as DOMRect);
}

async function openItem(name: string) {
  const user = userEvent.setup();
  render(<App store={store} />);
  await user.click(await screen.findByRole('button', { name: new RegExp(name) }));
  return user;
}

async function openDelete(name = 'Old card') {
  const card = createItem({ kind: 'balance', name, start: 1000 });
  await store.saveItem(card);
  const user = await openItem(name);
  await user.click(screen.getByRole('button', { name: 'Delete item' }));
  const dialog = await screen.findByRole('dialog');
  placeBox(dialog);
  return { user, dialog, card };
}

describe('C1 — a tap outside cancels and changes nothing', () => {
  it('delete confirmation: tap outside closes it and keeps the item', async () => {
    const deleteSpy = vi.spyOn(store, 'deleteItem');
    const { dialog } = await openDelete();
    expect(dialog).toHaveAttribute('closedby', 'any');
    fireEvent.click(dialog, OUTSIDE);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(deleteSpy).not.toHaveBeenCalled();
    expect(await store.listItems()).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Delete item' })).toBeInTheDocument();
  });

  it('below-zero confirmation: tap outside closes it and saves no entry', async () => {
    const card = createItem({ kind: 'balance', name: 'Gift card', start: 2000 });
    await store.saveItem(card);
    const addSpy = vi.spyOn(store, 'addEntry');
    const user = await openItem('Gift card');
    await user.click(screen.getByRole('button', { name: 'Spend' }));
    await user.type(screen.getByLabelText('Amount'), '25');
    await user.click(screen.getByRole('button', { name: 'Save entry' }));
    const dialog = await screen.findByRole('dialog');
    placeBox(dialog);
    fireEvent.click(dialog, OUTSIDE);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(addSpy).not.toHaveBeenCalled();
    expect(await store.listEntries(card.id)).toEqual([]);
    expect(screen.getByTestId('remaining')).toHaveTextContent('$20.00');
  });
});

describe('C2 — a tap inside is not a cancel', () => {
  it('a tap on the text stays open, even at a point outside the box', async () => {
    const { dialog } = await openDelete();
    fireEvent.click(within(dialog).getByText(/permanently removed/), OUTSIDE);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('a tap on the box padding stays open', async () => {
    const { dialog } = await openDelete();
    fireEvent.click(dialog, INSIDE);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('Delete pressed from the keyboard (a click at 0,0 on the button) still deletes', async () => {
    const { dialog } = await openDelete();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }), { clientX: 0, clientY: 0 });
    await waitFor(async () => expect(await store.listItems()).toHaveLength(0));
  });
});

describe('C2b — the browser handles it when it can', () => {
  it('adds no outside-click behaviour when closedBy is supported', async () => {
    Object.defineProperty(HTMLDialogElement.prototype, 'closedBy', {
      configurable: true,
      get(this: HTMLDialogElement) { return this.getAttribute('closedby') ?? 'auto'; },
    });
    const { dialog } = await openDelete();
    expect(dialog).toHaveAttribute('closedby', 'any');
    fireEvent.click(dialog, OUTSIDE);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

describe('C3 — while the delete runs, a tap outside does nothing', () => {
  it('stays open and switches to closedby="closerequest"', async () => {
    vi.spyOn(store, 'deleteItem').mockReturnValue(new Promise<void>(() => {}));
    const { dialog } = await openDelete();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveAttribute('closedby', 'closerequest'));
    fireEvent.click(screen.getByRole('dialog'), OUTSIDE);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
