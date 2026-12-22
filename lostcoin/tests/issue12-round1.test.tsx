// Review round 1 for issue #12 — editing an item's group spelling.
//
// Contract: the Group field keeps the spelling already used by OTHER items in that group. The item being edited
// does not count, so an item alone in its group can change the group's capital letters; an item in a group with
// others still takes the others' spelling.
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/ui/App';
import { createItem, type Item } from '../src/domain/items';
import { openStore, type Store } from '../src/storage/store';

let store: Store;
let n = 0;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 1, 12));
  store = await openStore(`issue12-round1-${Date.now()}-${n++}`);
});

afterEach(() => {
  store.close();
  vi.useRealTimers();
});

const card = (name: string, group: string) => createItem({ kind: 'balance', name, start: 100, group });

async function editGroup(open: RegExp, typed: string) {
  const user = userEvent.setup();
  render(<App store={store} />);
  await user.click(await screen.findByRole('button', { name: open }));
  await user.click(screen.getByRole('button', { name: 'Edit item' }));
  const field = screen.getByLabelText('Group');
  await user.clear(field);
  await user.type(field, typed);
  await user.click(screen.getByRole('button', { name: 'Save' }));
}

const groupOf = async (name: string) => (await store.listItems()).find((i: Item) => i.name === name)?.group;

it('an item alone in its group can change the group spelling', async () => {
  await store.saveItem(card('Uber credit', 'amex'));
  await editGroup(/^Uber credit/, 'AMEX');
  await waitFor(async () => expect(await groupOf('Uber credit')).toBe('AMEX'));
});

it('an item in a group with others still takes their spelling', async () => {
  await store.saveItem(card('Uber credit', 'AMEX'));
  await store.saveItem(card('Airline credit', 'AMEX'));
  const user = userEvent.setup();
  render(<App store={store} />);
  await user.click(await screen.findByRole('button', { name: /^AMEX/ }));
  await user.click(screen.getByRole('button', { name: /^Uber credit/ }));
  await user.click(screen.getByRole('button', { name: 'Edit item' }));
  const field = screen.getByLabelText('Group');
  await user.clear(field);
  await user.type(field, 'amex');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(async () => expect(await groupOf('Uber credit')).toBe('AMEX'));
});
