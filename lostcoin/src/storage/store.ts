import { openDB, type DBSchema } from 'idb';
import { ITEM_FIELDS, ENTRY_FIELDS, type Item, type Entry } from '../domain/items';
export const APPEARANCES = ['system', 'light', 'dark'] as const;
export interface Settings {
  alertTime: string;
  appearance: (typeof APPEARANCES)[number];
}
const defaultSettings: Settings = { alertTime: '09:00', appearance: 'system' };
const settingsKey = 'settings';
interface Schema extends DBSchema {
  settings: { key: string; value: Settings };
  items: { key: string; value: Item };
  entries: { key: number; value: Entry; indexes: { itemId: string; id: string } };
}
export interface Store {
  getSettings(): Promise<Settings>;
  saveSettings(changes: Partial<Settings>): Promise<void>;
  saveItem(item: Item): Promise<void>;
  saveItems(items: readonly Item[]): Promise<void>; // all or nothing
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
export async function openStore(dbName = 'lostcoin', { onBlocked, onClosed }: { onBlocked?: () => void; onClosed?: () => void } = {}): Promise<Store> {
  const db = await openDB<Schema>(dbName, 2, {
    blocked() { onBlocked?.(); },
    // Step aside so a newer version of the app can upgrade the database.
    blocking() { db.close(); onClosed?.(); },
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        db.createObjectStore('items', { keyPath: 'id' });
        const entries = db.createObjectStore('entries', { autoIncrement: true });
        entries.createIndex('itemId', 'itemId');
        entries.createIndex('id', 'id', { unique: true });
      }
      if (oldVersion < 2) db.createObjectStore('settings');
    },
  });
  return {
    async getSettings() { return { ...defaultSettings, ...await db.get('settings', settingsKey) }; },
    async saveSettings(changes) {
      const tx = db.transaction('settings', 'readwrite');
      const settings: Settings = { ...defaultSettings, ...await tx.store.get(settingsKey), ...changes };
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(settings.alertTime)) throw new Error('Choose a valid alert time.');
      if (!APPEARANCES.includes(settings.appearance)) throw new Error('Choose a valid appearance.');
      await tx.store.put(settings, settingsKey);
      await tx.done;
    },
    async saveItem(item) { await db.put('items', pick(item, ITEM_FIELDS)); },
    async saveItems(items) {
      const tx = db.transaction('items', 'readwrite');
      await Promise.all([...items.map(item => tx.store.put(pick(item, ITEM_FIELDS))), tx.done]);
    },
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
