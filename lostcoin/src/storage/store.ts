import { openDB, type DBSchema } from 'idb';
import { ITEM_FIELDS, ENTRY_FIELDS, type Item, type Entry } from '../domain/items';
interface Schema extends DBSchema {
  items: { key: string; value: Item };
  entries: { key: number; value: Entry; indexes: { itemId: string; id: string } };
}
export interface Store {
  saveItem(item: Item): Promise<void>;
  listItems(): Promise<Item[]>;
  deleteItem(id: string): Promise<void>;
  addEntry(entry: Entry): Promise<void>;
  listEntries(itemId: string): Promise<Entry[]>;
  listAllEntries(): Promise<Entry[]>;
  close(): void;
}
function pick<T extends object>(record: T, fields: readonly (keyof T)[]): T {
  return Object.fromEntries(fields.filter(key => record[key] !== undefined).map(key => [key, record[key]])) as T;
}
export async function openStore(dbName = 'lostcoin'): Promise<Store> {
  const db = await openDB<Schema>(dbName, 1, {
    upgrade(db) {
      db.createObjectStore('items', { keyPath: 'id' });
      const entries = db.createObjectStore('entries', { autoIncrement: true });
      entries.createIndex('itemId', 'itemId');
      entries.createIndex('id', 'id', { unique: true });
    },
  });
  return {
    async saveItem(item) { await db.put('items', pick(item, ITEM_FIELDS)); },
    listItems: () => db.getAll('items'),
    async deleteItem(id) {
      const tx = db.transaction(['items', 'entries'], 'readwrite');
      await tx.objectStore('items').delete(id);
      let cursor = await tx.objectStore('entries').index('itemId').openCursor(id);
      while (cursor) { await cursor.delete(); cursor = await cursor.continue(); }
      await tx.done;
    },
    async addEntry(entry) { await db.add('entries', pick(entry, ENTRY_FIELDS)); },
    listEntries: itemId => db.getAllFromIndex('entries', 'itemId', itemId),
    listAllEntries: () => db.getAll('entries'),
    close: () => db.close(),
  };
}
