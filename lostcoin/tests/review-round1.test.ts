// Review round 1 tests for issue #4 — event planning edges, sync safety, and the storage upgrade.
//
// Contract additions:
// - plannedEvents: later occurrences of an overdue fixed task are after today; an expiration inside the
//   12 months is always kept (also over a full set of 12 and also without a fixed schedule).
// - syncCalendar: returns 'offline' (not 'reconnect') when access has run out while the device is offline;
//   returns 'blocked' when Google refuses with 403 (setup problem); never deletes events it did not make
//   (ids not starting with "lc"); keeps a calendar it created even if the access changed meanwhile.
// - openStore(name, { onBlocked }): calls onBlocked while an older open copy of the app holds the database;
//   an open store closes itself when a newer version of the app needs to upgrade.
// - finishConnect: a reply without expires_in counts as one hour.
import { openDB } from 'idb';
import { FakeGoogle } from './fake-google';
import { plannedEvents } from '../src/domain/calendar';
import { syncCalendar } from '../src/calendar/sync';
import { finishConnect, startConnect } from '../src/calendar/google';
import { openStore, type Store } from '../src/storage/store';
import { createItem, dueDate, planEntry } from '../src/domain/items';

const UTC = { alertTime: '09:00', timeZone: 'UTC' };
let n = 0;
let store: Store;
let google: FakeGoogle;

async function connect(extra: Record<string, unknown> = {}) {
  await store.saveSettings({
    googleClientId: 'test-client',
    connected: true,
    accessToken: 'good',
    accessExpiresAt: Date.now() + 3600_000,
    ...extra,
  });
}
const quarterlyCredit = () =>
  createItem({
    kind: 'credit',
    name: 'Amex dining',
    start: 10000,
    schedule: { type: 'fixed', every: 3, unit: 'months', anchor: '2000-01-01' },
    reminders: [14, 3],
  });
function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => value });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 2, 1, 12));
  store = await openStore(`lostcoin-round1-${Date.now()}-${n++}`);
  google = new FakeGoogle();
  vi.stubGlobal('fetch', google.fetch);
  sessionStorage.clear();
});
afterEach(() => {
  setOnline(true);
  store.close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('planning edges', () => {
  it('an overdue fixed task keeps its overdue event, and every later event is today or later', () => {
    const task = createItem({
      kind: 'maintenance',
      name: 'Change filter',
      schedule: { type: 'fixed', every: 1, unit: 'months', anchor: '2024-12-01' },
    });
    const done = [planEntry(task, [], { type: 'done', date: '2025-01-15' }).entry];
    const due = dueDate(task, done, '2027-03-01')!;
    expect(due < '2027-03-01').toBe(true);
    const events = plannedEvents(task, done, { today: '2027-03-01', ...UTC });
    expect(events[0].date).toBe(due);
    expect(events.length).toBe(12);
    for (const event of events.slice(1)) expect(event.date >= '2027-03-01').toBe(true);
  });

  it('an expiration inside the 12 months is kept even when the repeats fill every slot', () => {
    const credit = createItem({
      kind: 'credit',
      name: 'Weekly perk',
      start: 1000,
      schedule: { type: 'fixed', every: 1, unit: 'weeks', anchor: '2027-03-03' },
      expiration: '2027-07-01',
    });
    const events = plannedEvents(credit, [], { today: '2027-03-01', ...UTC });
    expect(events.length).toBeLessThanOrEqual(12);
    expect(events.at(-1)?.date).toBe('2027-07-01');
    expect(events.at(-1)?.summary).toContain('expires');
  });

  it('an item without a fixed schedule also gets its later expiration', () => {
    const filters = createItem({
      kind: 'inventory',
      name: 'Water filters',
      start: 3,
      unitLabel: 'filters',
      schedule: { type: 'rolling', every: 2, unit: 'months' },
      nextDue: '2027-04-10',
      expiration: '2027-06-01',
    });
    expect(plannedEvents(filters, [], { today: '2027-03-01', ...UTC }).map((e) => e.date)).toEqual(['2027-04-10', '2027-06-01']);
  });
});

describe('sync safety', () => {
  it('access that ran out while offline means waiting for a connection, not reconnecting', async () => {
    google.addCalendar('cal1', 'UTC');
    await connect({ calendarId: 'cal1', calendarTimeZone: 'UTC', accessExpiresAt: Date.now() - 1000 });
    setOnline(false);
    expect(await syncCalendar(store)).toBe('offline');
  });

  it('a Google refusal (403) is reported as a setup problem', async () => {
    google.addCalendar('cal1', 'UTC');
    await connect({ calendarId: 'cal1', calendarTimeZone: 'UTC' });
    await store.saveItem(quarterlyCredit());
    vi.stubGlobal('fetch', async () =>
      new Response(JSON.stringify({ error: { code: 403, message: 'Calendar API has not been used in project' } }), {
        status: 403,
        headers: { 'content-type': 'application/json' },
      }),
    );
    expect(await syncCalendar(store)).toBe('blocked');
  });

  it('events the person added to the LostCoin calendar are left alone', async () => {
    google.addCalendar('cal1', 'UTC');
    await connect({ calendarId: 'cal1', calendarTimeZone: 'UTC' });
    google.calendars.get('cal1')!.events.set('mine12345', {
      id: 'mine12345',
      status: 'confirmed',
      summary: 'My own note',
      start: { date: '2027-05-05' },
      end: { date: '2027-05-06' },
    });
    await store.saveItem(quarterlyCredit());
    expect(await syncCalendar(store)).toBe('synced');
    expect(google.events('cal1').map((e) => e.id)).toContain('mine12345');
  });

  it('a calendar it created is kept even when the access was renewed during the sync', async () => {
    await connect();
    await store.saveItem(quarterlyCredit());
    const fake = google.fetch;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await fake(input, init);
      if ((init?.method ?? 'GET') === 'POST' && String(input).endsWith('/calendar/v3/calendars')) {
        google.token = 'renewed';
        await store.saveSettings({ accessToken: 'renewed', accessExpiresAt: Date.now() + 3600_000 });
      }
      return response;
    });
    await syncCalendar(store);
    expect(google.calendars.size).toBe(1);
    const [id] = [...google.calendars.keys()];
    expect((await store.getSettings()).calendarId).toBe(id);
    await syncCalendar(store);
    expect(google.calendars.size).toBe(1);
    expect(google.events(id)).toHaveLength(4);
  });
});

describe('connect reply', () => {
  it('a reply without expires_in counts as one hour', async () => {
    await store.saveSettings({ googleClientId: 'test-client' });
    const navigate = vi.fn();
    await startConnect(store, navigate);
    const state = new URL(navigate.mock.calls[0][0] as string).searchParams.get('state');
    expect(await finishConnect(store, `#access_token=tok&token_type=Bearer&state=${state}`)).toBe('connected');
    expect((await store.getSettings()).accessExpiresAt).toBe(Date.now() + 3600_000);
  });
});

describe('storage upgrade with another copy of the app open', () => {
  const v1 = (name: string) =>
    openDB(name, 1, {
      upgrade(db) {
        db.createObjectStore('items', { keyPath: 'id' });
        const entries = db.createObjectStore('entries', { autoIncrement: true });
        entries.createIndex('itemId', 'itemId');
        entries.createIndex('id', 'id', { unique: true });
      },
    });

  it('tells the person when an older open copy blocks the upgrade, then opens once it closes', async () => {
    const name = `lostcoin-blocked-${Date.now()}`;
    const old = await v1(name);
    const onBlocked = vi.fn(() => old.close());
    const upgraded = await openStore(name, { onBlocked });
    expect(onBlocked).toHaveBeenCalled();
    expect((await upgraded.getSettings()).alertTime).toBe('09:00');
    upgraded.close();
  });

  it('an open store steps aside when a newer version of the app upgrades', async () => {
    const name = `lostcoin-blocking-${Date.now()}`;
    const current = await openStore(name);
    const newer = await openDB(name, 3);
    expect(newer.version).toBe(3);
    newer.close();
    current.close();
  });
});
