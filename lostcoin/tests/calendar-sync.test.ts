// Acceptance tests for issue #4, milestone 2 — syncing items to the LostCoin calendar
// (criteria 8, 9, 10, 11, 12, 13, 14, 15, 16, 17). Google is the strict fake in ./fake-google.
//
// Contract:
// - src/calendar/sync.ts exports
//   syncCalendar(store): Promise<'synced' | 'offline' | 'reconnect' | 'not-connected'>
//     uses the global fetch, local today and Date.now(); 'reconnect' when the saved access is missing,
//     expired, or refused by Google (401); 'offline' when Google cannot be reached.
//   disconnectGoogle(store): Promise<{ calendarDeleted: boolean }>
//     clears the access on the device whatever happens, deletes this device's LostCoin calendar,
//     and revokes the access at https://oauth2.googleapis.com/revoke.
// - Settings used: googleClientId, connected, accessToken, accessExpiresAt (ms), calendarId, calendarTimeZone.
// - Each event is all-day: start.date = the date, end.date = the next day; reminders.useDefault is false and
//   overrides are popup alerts with the planned minutes.
import { FakeGoogle } from './fake-google';
import { syncCalendar, disconnectGoogle } from '../src/calendar/sync';
import { openStore, type Store } from '../src/storage/store';
import { createItem, planEntry, updateItem, type Item } from '../src/domain/items';

let n = 0;
let store: Store;
let google: FakeGoogle;
const sortNum = (values: number[]) => [...values].sort((a, b) => a - b);
const minutesOf = (event: { reminders?: { overrides?: { minutes: number }[] } }) =>
  sortNum((event.reminders?.overrides ?? []).map((o) => o.minutes));
const dates = (events: { start?: { date?: string } }[]) => events.map((e) => e.start?.date);

async function connect(extra: Record<string, unknown> = {}) {
  await store.saveSettings({
    googleClientId: 'test-client',
    connected: true,
    accessToken: 'good',
    accessExpiresAt: Date.now() + 3600_000,
    ...extra,
  });
}
async function connectWithCalendar() {
  google.addCalendar('cal1', 'UTC');
  await connect({ calendarId: 'cal1', calendarTimeZone: 'UTC' });
}
function quarterlyCredit(extra: Partial<Item> = {}): Item {
  return createItem({
    kind: 'credit',
    name: 'Amex dining',
    start: 10000,
    schedule: { type: 'fixed', every: 3, unit: 'months', anchor: '2000-01-01' },
    reminders: [14, 3],
    ...extra,
  });
}
async function addSpend(item: Item, amount: number, date: string) {
  const prior = await store.listEntries(item.id);
  await store.addEntry(planEntry(item, prior, { type: 'spend', amount, date }).entry);
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 2, 1, 12));
  store = await openStore(`lostcoin-sync-${Date.now()}-${n++}`);
  google = new FakeGoogle();
  vi.stubGlobal('fetch', google.fetch);
});
afterEach(() => {
  // criterion 15: never the main calendar, never the calendar list, never anywhere but Google
  expect(google.forbidden).toEqual([]);
  store.close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('not connected', () => {
  it('does nothing and sends no request', async () => {
    await store.saveItem(quarterlyCredit());
    expect(await syncCalendar(store)).toBe('not-connected');
    expect(google.requests).toEqual([]);
  });
});

describe('criterion 8 — the LostCoin calendar', () => {
  it('the first sync creates one calendar named "LostCoin" in the device time zone, and later syncs reuse it', async () => {
    await connect();
    await store.saveItem(quarterlyCredit());
    expect(await syncCalendar(store)).toBe('synced');
    expect(google.calendars.size).toBe(1);
    const [[id, calendar]] = [...google.calendars];
    expect(calendar.summary).toBe('LostCoin');
    expect(calendar.timeZone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
    expect((await store.getSettings()).calendarId).toBe(id);
    expect(google.events(id)).toHaveLength(4);

    expect(await syncCalendar(store)).toBe('synced');
    expect(google.calendars.size).toBe(1);
  });

  it('a calendar deleted in Google is made again', async () => {
    await connect({ calendarId: 'gone@group.calendar.google.com', calendarTimeZone: 'UTC' });
    await store.saveItem(quarterlyCredit());
    expect(await syncCalendar(store)).toBe('synced');
    expect(google.calendars.size).toBe(1);
    const id = (await store.getSettings()).calendarId!;
    expect(id).not.toBe('gone@group.calendar.google.com');
    expect(google.events(id)).toHaveLength(4);
  });
});

describe('criteria 9, 10, 11 — a quarterly credit due Apr 1 with reminders at 14 and 3 days', () => {
  let credit: Item;
  beforeEach(async () => {
    await connectWithCalendar();
    credit = quarterlyCredit();
    await store.saveItem(credit);
    await addSpend(credit, 6000, '2027-01-15');
    expect(await syncCalendar(store)).toBe('synced');
  });

  it('shows an all-day Apr 1 event with those two alerts, and the later resets', () => {
    const events = google.events('cal1');
    expect(dates(events)).toEqual(['2027-04-01', '2027-07-01', '2027-10-01', '2028-01-01']);
    const apr = events[0];
    expect(apr.start).toEqual({ date: '2027-04-01' });
    expect(apr.end).toEqual({ date: '2027-04-02' });
    expect(apr.summary).toContain('Amex dining');
    expect(apr.summary).toContain('$40 left');
    expect(apr.reminders?.useDefault).toBe(false);
    expect(apr.reminders?.overrides?.every((o) => o.method === 'popup')).toBe(true);
    for (const event of events) expect(minutesOf(event)).toEqual([3780, 19620]);
  });

  it('spending some of the credit updates the "left" amount on the same event', async () => {
    const before = google.events('cal1')[0];
    await addSpend(credit, 725, '2027-02-20');
    expect(await syncCalendar(store)).toBe('synced');
    const events = google.events('cal1');
    expect(events).toHaveLength(4);
    expect(events[0].id).toBe(before.id);
    expect(events[0].summary).toContain('$32.75 left');
  });

  it('on the reset day the events move to the next due date, with no duplicate', async () => {
    vi.setSystemTime(new Date(2027, 3, 1, 12));
    // Supply valid access at the new clock time; the March token has expired.
    await store.saveSettings({ accessToken: 'good', accessExpiresAt: Date.now() + 3600_000 });
    expect(await syncCalendar(store)).toBe('synced');
    const events = google.events('cal1');
    expect(dates(events)).toEqual(['2027-07-01', '2027-10-01', '2028-01-01', '2028-04-01']);
    expect(events[0].summary).toContain('$100 left');
  });
});

describe('criterion 12 — changes update or remove events', () => {
  beforeEach(connectWithCalendar);

  it('deleting an item removes its events', async () => {
    const credit = quarterlyCredit();
    await store.saveItem(credit);
    await syncCalendar(store);
    expect(google.events('cal1')).toHaveLength(4);
    await store.deleteItem(credit.id);
    expect(await syncCalendar(store)).toBe('synced');
    expect(google.events('cal1')).toEqual([]);
  });

  it('fewer reminders leave only the remaining alert', async () => {
    const credit = quarterlyCredit();
    await store.saveItem(credit);
    await syncCalendar(store);
    await store.saveItem(updateItem(credit, { reminders: [3] }));
    await syncCalendar(store);
    for (const event of google.events('cal1')) expect(minutesOf(event)).toEqual([3780]);
  });

  it('clearing every reminder leaves no alerts, not Google default alerts', async () => {
    const credit = quarterlyCredit();
    await store.saveItem(credit);
    await syncCalendar(store);
    await store.saveItem(updateItem(credit, { reminders: [] }));
    await syncCalendar(store);
    for (const event of google.events('cal1')) {
      expect(event.reminders?.useDefault).toBe(false);
      expect(minutesOf(event)).toEqual([]);
    }
  });

  it('a new alert time updates every event', async () => {
    await store.saveItem(quarterlyCredit());
    await syncCalendar(store);
    await store.saveSettings({ alertTime: '08:00' });
    await syncCalendar(store);
    for (const event of google.events('cal1')) expect(minutesOf(event)).toEqual([3840, 19680]);
  });

  it('removing a due date removes the event; restoring it brings the event back', async () => {
    const card = createItem({ kind: 'balance', name: 'Gift card', start: 5000, expiration: '2027-06-01', reminders: [7] });
    await store.saveItem(card);
    await syncCalendar(store);
    expect(dates(google.events('cal1'))).toEqual(['2027-06-01']);

    await store.saveItem(updateItem(card, { expiration: undefined }));
    expect(await syncCalendar(store)).toBe('synced');
    expect(google.events('cal1')).toEqual([]);

    await store.saveItem(updateItem(card, { expiration: '2027-06-01' }));
    expect(await syncCalendar(store)).toBe('synced');
    const events = google.events('cal1');
    expect(dates(events)).toEqual(['2027-06-01']);
    expect(events[0].summary).toContain('expires');
  });

  it('an item with no due date creates no event', async () => {
    await store.saveItem(createItem({ kind: 'pack', name: 'Yoga', start: 10, unitLabel: 'classes', reminders: [3] }));
    expect(await syncCalendar(store)).toBe('synced');
    expect(google.events('cal1')).toEqual([]);
  });
});

describe('criterion 13 — no duplicates and no needless writes', () => {
  beforeEach(connectWithCalendar);

  it('a sync with nothing changed writes nothing, also when the events fill several pages', async () => {
    for (const name of ['A', 'B', 'C']) await store.saveItem(quarterlyCredit({ name }));
    await syncCalendar(store);
    expect(google.events('cal1')).toHaveLength(12);
    const mark = google.requests.length;
    expect(await syncCalendar(store)).toBe('synced');
    expect(google.writesSince(mark)).toEqual([]);
    expect(google.events('cal1')).toHaveLength(12);
  });

  it('Google saves an event but its reply is lost: the retry still ends with one event per date', async () => {
    await store.saveItem(quarterlyCredit());
    google.loseNextInsertResponse = true;
    await syncCalendar(store);
    expect(await syncCalendar(store)).toBe('synced');
    const events = google.events('cal1');
    expect(dates(events)).toEqual(['2027-04-01', '2027-07-01', '2027-10-01', '2028-01-01']);
    for (const event of events) expect(minutesOf(event)).toEqual([3780, 19620]);
  });
});

describe('criterion 14 — changes made offline', () => {
  it('are kept and written once Google can be reached', async () => {
    await connectWithCalendar();
    await store.saveItem(quarterlyCredit());
    google.offline = true;
    expect(await syncCalendar(store)).toBe('offline');
    google.offline = false;
    expect(await syncCalendar(store)).toBe('synced');
    expect(google.events('cal1')).toHaveLength(4);
  });
});

describe('criterion 16 — expired or refused access', () => {
  it('expired access asks to reconnect without calling Google; nothing is lost', async () => {
    await connectWithCalendar();
    await store.saveSettings({ accessExpiresAt: Date.now() - 1000 });
    await store.saveItem(quarterlyCredit());
    expect(await syncCalendar(store)).toBe('reconnect');
    expect(google.requests.filter((r) => r.url.includes('/calendar/v3/'))).toEqual([]);

    await store.saveSettings({ accessToken: 'good', accessExpiresAt: Date.now() + 3600_000 });
    expect(await syncCalendar(store)).toBe('synced');
    expect(google.events('cal1')).toHaveLength(4);
  });

  it('access refused by Google asks to reconnect', async () => {
    await connectWithCalendar();
    google.token = 'renewed';
    await store.saveItem(quarterlyCredit());
    expect(await syncCalendar(store)).toBe('reconnect');
    expect(google.events('cal1')).toEqual([]);
  });
});

describe('criterion 17 — disconnecting', () => {
  it('deletes the LostCoin calendar, revokes access, and stops all syncing', async () => {
    await connectWithCalendar();
    await store.saveItem(quarterlyCredit());
    await syncCalendar(store);
    expect(await disconnectGoogle(store)).toEqual({ calendarDeleted: true });
    expect(google.calendars.has('cal1')).toBe(false);
    expect(google.revoked).toEqual(['good']);
    const settings = await store.getSettings();
    expect(settings.connected).toBe(false);
    expect(settings.accessToken).toBeUndefined();
    expect(settings.calendarId).toBeUndefined();
    expect(settings.googleClientId).toBe('test-client');

    const mark = google.requests.length;
    await store.saveItem(quarterlyCredit({ name: 'Later' }));
    expect(await syncCalendar(store)).toBe('not-connected');
    expect(google.requests.length).toBe(mark);
  });

  it('offline: the device is still disconnected and reports the calendar was not deleted', async () => {
    await connectWithCalendar();
    google.offline = true;
    expect(await disconnectGoogle(store)).toEqual({ calendarDeleted: false });
    const settings = await store.getSettings();
    expect(settings.connected).toBe(false);
    expect(settings.accessToken).toBeUndefined();
    google.offline = false;
    expect(google.calendars.has('cal1')).toBe(true);
  });
});
