// Acceptance tests for issue #1 — criterion 16 (saved on the device) and criterion 15 (delete removes the log).
import { openStore } from '../src/storage/store';
import { createItem, planEntry } from '../src/domain/items';

let dbCounter = 0;
const freshName = () => `lostcoin-test-${Date.now()}-${dbCounter++}`;

describe('criterion 16 — data is still there after reopening', () => {
  it('items and entries written by one store are read by a fresh one', async () => {
    const name = freshName();
    const first = await openStore(name);
    const card = createItem({ kind: 'balance', name: 'Home Depot', start: 15000, expiration: '2027-06-01' });
    const pack = createItem({ kind: 'pack', name: 'Tennis', start: 10, unitLabel: 'classes' });
    await first.saveItem(card);
    await first.saveItem(pack);
    const spend = planEntry(card, [], { type: 'spend', amount: 3000, date: '2027-01-10' }).entry;
    await first.addEntry(spend);
    const top = planEntry(card, [spend], { type: 'replenish', amount: 5000, date: '2027-01-11' }).entry;
    await first.addEntry(top);
    first.close();

    const second = await openStore(name);
    const items = await second.listItems();
    expect(items.map((i) => i.name).sort()).toEqual(['Home Depot', 'Tennis']);
    expect(items.find((i) => i.id === card.id)).toEqual(card);
    const entries = await second.listEntries(card.id);
    expect(entries.map((e) => e.remainingAfter)).toEqual([12000, 17000]);
    expect(await second.listEntries(pack.id)).toEqual([]);
    second.close();
  });

  it('saving an edited item replaces it instead of duplicating it', async () => {
    const store = await openStore(freshName());
    const card = createItem({ kind: 'balance', name: 'Old', start: 100 });
    await store.saveItem(card);
    await store.saveItem({ ...card, name: 'New' });
    const items = await store.listItems();
    expect(items).toHaveLength(1);
    expect(items[0].name).toBe('New');
    store.close();
  });
});

describe('criterion 15 — deleting an item removes its log', () => {
  it('deleteItem removes the item and only its entries', async () => {
    const store = await openStore(freshName());
    const a = createItem({ kind: 'balance', name: 'A', start: 1000 });
    const b = createItem({ kind: 'balance', name: 'B', start: 1000 });
    await store.saveItem(a);
    await store.saveItem(b);
    await store.addEntry(planEntry(a, [], { type: 'spend', amount: 100, date: '2027-01-10' }).entry);
    await store.addEntry(planEntry(b, [], { type: 'spend', amount: 200, date: '2027-01-10' }).entry);

    await store.deleteItem(a.id);

    expect((await store.listItems()).map((i) => i.name)).toEqual(['B']);
    expect(await store.listEntries(a.id)).toEqual([]);
    expect(await store.listEntries(b.id)).toHaveLength(1);
    store.close();
  });
});
