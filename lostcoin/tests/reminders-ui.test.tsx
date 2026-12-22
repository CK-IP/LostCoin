// Acceptance tests for issue #10, milestone 1 — reminders on screen, saved settings, and keeping the phone's
// pending notifications in step (plan criteria 8, 10, 11, 12, 13, 14, 16).
//
// Contract:
// - src/native/native.ts exports `type Permission = 'granted' | 'denied' | 'prompt'` and `interface Native`:
//     replaceAlerts(alerts: PlannedAlert[]): Promise<void>   — replaces every pending phone alert with this set
//     notificationPermission(): Promise<Permission>; requestNotificationPermission(): Promise<Permission>
//     exactAlarms(): Promise<'granted' | 'denied'>; openExactAlarmSetting(): Promise<void>
//     onBackButton(handler: () => void): () => void; onResume(handler: () => void): () => void; exitApp(): void
// - <App store native?>: `native` is given only inside the Android app. Without it (the web version) there is
//   no Settings button and no Reminders group, and nothing is scheduled.
// - With `native`, the pending set after start, after coming back to the front, and after every change equals
//   plannedAlerts(all items and entries, { now: Date.now(), alertTime from settings, timeZone: the phone's zone }).
//   Updates never overlap: a later update is applied after an earlier one finishes. If an update fails, the
//   change is still saved and the screen shows "Reminders could not be updated".
// - Item form: a group "Reminders" with checkboxes "1 day before" … "14 days before", "1 month before"; a new item has none.
//   Saving an item with reminders asks for notification permission when it is still 'prompt'.
// - Home: button "Settings" → heading "Settings", time field "Alert time" (default 09:00), button "Save settings".
//   Notifications denied → text "Notifications are off", button "Ask again", and the steps
//   "In your phone's Settings, open Apps › LostCoin › Notifications and turn them on."
//   Exact alarms denied → text "Alerts may come late" and button "Open Alarms & reminders".
// - Phone Back button: from a form, item or Settings screen it goes back as the Back button does; on home it
//   leaves the app (exitApp).
// - Store: getSettings() → { alertTime: '09:00', appearance: 'system' } by default, saveSettings(changes); the database moves to
//   version 2 with a settings store and keeps version 1 data.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openDB } from 'idb';
import { App } from '../src/ui/App';
import { openStore, type Store } from '../src/storage/store';
import { createItem, planEntry, type Item } from '../src/domain/items';
import { plannedAlerts, type PlannedAlert } from '../src/domain/reminders';
import type { Native, Permission } from '../src/native/native';

const DAYS = ['1 day before', '3 days before', '7 days before', '14 days before', '1 month before'];
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
let n = 0;
let store: Store;
let fetchSpy: ReturnType<typeof vi.fn>;

interface Fake {
  native: Native;
  pending: PlannedAlert[];
  calls: number;
  perm: Permission;
  grantOnRequest?: Permission;
  exact: 'granted' | 'denied';
  requests: number;
  openedExact: number;
  exited: number;
  back?: () => void;
  resume?: () => void;
  gates: Promise<void>[];
  fail: boolean;
}

function fakeNative(extra: Partial<Fake> = {}): Fake {
  const f: Fake = {
    pending: [], calls: 0, perm: 'granted', exact: 'granted', requests: 0, openedExact: 0, exited: 0,
    gates: [], fail: false, ...extra,
  } as Fake;
  f.native = {
    async replaceAlerts(alerts) {
      f.calls++;
      const gate = f.gates.shift();
      if (gate) await gate;
      if (f.fail) throw new Error('scheduling failed');
      f.pending = alerts.map((a) => ({ ...a }));
    },
    async notificationPermission() { return f.perm; },
    async requestNotificationPermission() {
      f.requests++;
      if (f.grantOnRequest) f.perm = f.grantOnRequest;
      return f.perm;
    },
    async exactAlarms() { return f.exact; },
    async openExactAlarmSetting() { f.openedExact++; },
    onBackButton(handler) { f.back = handler; return () => { if (f.back === handler) f.back = undefined; }; },
    onResume(handler) { f.resume = handler; return () => { if (f.resume === handler) f.resume = undefined; }; },
    exitApp() { f.exited++; },
  };
  return f;
}

async function expected(): Promise<string[]> {
  const items = await store.listItems();
  const all = await store.listAllEntries();
  const list = items.map((item) => ({ item, entries: all.filter((e) => e.itemId === item.id) }));
  const { alertTime } = await store.getSettings();
  return plannedAlerts(list, { now: Date.now(), alertTime, timeZone: zone() }).map(show);
}
const show = (a: PlannedAlert) => `${a.id}|${new Date(a.at).toISOString()}|${a.title}|${a.itemId}`;

async function inStep(f: Fake) {
  await waitFor(async () => expect(f.pending.map(show)).toEqual(await expected()));
}

function credit(extra: Partial<Item> = {}): Item {
  return createItem({
    kind: 'credit',
    name: 'Amex dining',
    start: 10000,
    schedule: { type: 'fixed', every: 1, unit: 'months', anchor: '2000-01-01' },
    reminders: [14, 3],
    ...extra,
  });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 2, 1, 8));
  store = await openStore(`lostcoin-reminders-ui-${Date.now()}-${n++}`);
  fetchSpy = vi.fn(() => { throw new Error('network call'); });
  vi.stubGlobal('fetch', fetchSpy);
});
afterEach(() => {
  expect(fetchSpy).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  store.close();
  vi.useRealTimers();
});

describe('saved settings (criterion 8)', () => {
  it('a new store has alert time 09:00 and appearance system', async () => {
    expect(await store.getSettings()).toEqual({ alertTime: '09:00', appearance: 'system' });
  });

  it('a saved alert time is kept by a fresh store', async () => {
    const name = `lostcoin-settings-persist-${Date.now()}`;
    const first = await openStore(name);
    await first.saveSettings({ alertTime: '08:30' });
    first.close();
    const second = await openStore(name);
    expect((await second.getSettings()).alertTime).toBe('08:30');
    second.close();
  });

  it('items and entries saved by the previous database version are still there', async () => {
    const name = `lostcoin-upgrade-${Date.now()}`;
    const old = await openDB(name, 1, {
      upgrade(db) {
        db.createObjectStore('items', { keyPath: 'id' });
        const entries = db.createObjectStore('entries', { autoIncrement: true });
        entries.createIndex('itemId', 'itemId');
        entries.createIndex('id', 'id', { unique: true });
      },
    });
    const card = createItem({ kind: 'balance', name: 'Home Depot', start: 15000 });
    const spend = planEntry(card, [], { type: 'spend', amount: 3000, date: '2027-02-10' }).entry;
    await old.put('items', card);
    await old.add('entries', spend);
    old.close();
    const upgraded = await openStore(name);
    expect(await upgraded.listItems()).toEqual([card]);
    expect(await upgraded.listEntries(card.id)).toEqual([spend]);
    expect((await upgraded.getSettings()).alertTime).toBe('09:00');
    upgraded.close();
  });
});

describe('the web version (criterion 14)', () => {
  it('shows no Settings button and no Reminders group', async () => {
    const user = userEvent.setup();
    render(<App store={store} />);
    await user.click(await screen.findByRole('button', { name: 'New Coin' }));
    expect(screen.queryByRole('group', { name: 'Reminders' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Settings' })).not.toBeInTheDocument();
  });
});

describe('reminders on the item form (criterion 8)', () => {
  it('a new item has none ticked; ticked reminders are saved, shown on edit, and asked permission for', async () => {
    const f = fakeNative({ perm: 'prompt', grantOnRequest: 'granted' });
    const user = userEvent.setup();
    render(<App store={store} native={f.native} />);
    await user.click(await screen.findByRole('button', { name: 'New Coin' }));
    const group = screen.getByRole('group', { name: 'Reminders' });
    for (const label of DAYS) expect(within(group).getByRole('checkbox', { name: label })).not.toBeChecked();

    await user.selectOptions(screen.getByLabelText('Type'), 'credit');
    await user.type(screen.getByLabelText('Name'), 'Amex dining');
    await user.type(screen.getByLabelText('Amount'), '100');
    await user.selectOptions(screen.getByLabelText('Repeats'), 'monthly');
    await user.click(within(group).getByRole('checkbox', { name: '14 days before' }));
    await user.click(within(group).getByRole('checkbox', { name: '3 days before' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(async () => expect((await store.listItems())[0]?.reminders).toEqual([3, 14]));
    await waitFor(() => expect(f.requests).toBe(1));
    await inStep(f);
    expect(f.pending.length).toBeGreaterThan(0);

    await user.click(await screen.findByRole('button', { name: /Amex dining/ }));
    await user.click(screen.getByRole('button', { name: 'Edit item' }));
    const editGroup = screen.getByRole('group', { name: 'Reminders' });
    expect(within(editGroup).getByRole('checkbox', { name: '14 days before' })).toBeChecked();
    expect(within(editGroup).getByRole('checkbox', { name: '3 days before' })).toBeChecked();
    expect(within(editGroup).getByRole('checkbox', { name: '7 days before' })).not.toBeChecked();
  });
});

describe('keeping pending notifications in step (criteria 10, 11)', () => {
  it('schedules at start, and again when the app comes back to the front', async () => {
    await store.saveItem(credit());
    const f = fakeNative();
    render(<App store={store} native={f.native} />);
    await inStep(f);
    expect(f.pending[0].title).toBe('⚠️ Amex dining resets: $100 left');
    expect(f.pending.some((a) => a.date === '2027-04-01')).toBe(true);

    vi.setSystemTime(new Date(2027, 3, 2, 8));
    f.resume!();
    await inStep(f);
    expect(f.pending.some((a) => a.date === '2027-04-01')).toBe(false);
  });

  it('a spend, an edit, a reminder change and a delete each leave exactly the newly planned set', async () => {
    const item = credit();
    await store.saveItem(item);
    await store.saveItem(credit({ name: 'Uber credit', reminders: [7] }));
    const f = fakeNative();
    const user = userEvent.setup();
    render(<App store={store} native={f.native} />);
    await inStep(f);

    // spend
    await user.click(await screen.findByRole('button', { name: /Amex dining/ }));
    await user.click(screen.getByRole('button', { name: 'Spend' }));
    await user.type(screen.getByLabelText('Amount'), '60');
    await user.click(screen.getByRole('button', { name: 'Save entry' }));
    await waitFor(() => expect(f.pending.some((a) => a.title === '⚠️ Amex dining resets: $40 left')).toBe(true));
    await inStep(f);

    // edit: rename and drop the 14-day reminder
    await user.click(screen.getByRole('button', { name: 'Edit item' }));
    const name = screen.getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Amex dining credit');
    await user.click(within(screen.getByRole('group', { name: 'Reminders' })).getByRole('checkbox', { name: '14 days before' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(f.pending.some((a) => a.title.startsWith('⚠️ Amex dining credit'))).toBe(true));
    await inStep(f);
    expect(f.pending.filter((a) => a.itemId === item.id).every((a) => a.daysBefore === 3)).toBe(true);
    expect(f.pending.some((a) => a.title.startsWith('⚠️ Amex dining resets'))).toBe(false);

    // delete
    await user.click(screen.getByRole('button', { name: 'Delete item' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(f.pending.some((a) => a.itemId === item.id)).toBe(false));
    await inStep(f);
    expect(f.pending.length).toBeGreaterThan(0);
    expect(new Set(f.pending.map((a) => a.id)).size).toBe(f.pending.length);
  });

  it('a later update is applied after an earlier slow one, so the newest set wins', async () => {
    await store.saveItem(credit());
    let release!: () => void;
    const f = fakeNative({ gates: [new Promise<void>((r) => { release = r; })] });
    render(<App store={store} native={f.native} />);
    await waitFor(() => expect(f.calls).toBe(1));

    vi.setSystemTime(new Date(2027, 3, 2, 8));
    f.resume!();
    release();
    await inStep(f);
    expect(f.pending.some((a) => a.date === '2027-04-01')).toBe(false);
  });

  it('a failed update keeps the change and says so', async () => {
    const item = credit();
    await store.saveItem(item);
    const f = fakeNative();
    const user = userEvent.setup();
    render(<App store={store} native={f.native} />);
    await inStep(f);
    f.fail = true;
    await user.click(await screen.findByRole('button', { name: /Amex dining/ }));
    await user.click(screen.getByRole('button', { name: 'Spend' }));
    await user.type(screen.getByLabelText('Amount'), '60');
    await user.click(screen.getByRole('button', { name: 'Save entry' }));
    expect(await screen.findByText(/Reminders could not be updated/)).toBeInTheDocument();
    expect(await store.listEntries(item.id)).toHaveLength(1);
  });
});

describe('the Settings screen (criteria 8, 10, 12, 13)', () => {
  async function openSettings(f: Fake) {
    const user = userEvent.setup();
    render(<App store={store} native={f.native} />);
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    await screen.findByRole('heading', { name: 'Settings' });
    return user;
  }

  it('shows alert time 09:00; a new time is saved and moves every pending alert', async () => {
    await store.saveItem(credit());
    const f = fakeNative();
    const user = await openSettings(f);
    await inStep(f);
    const time = screen.getByLabelText('Alert time') as HTMLInputElement;
    expect(time.type).toBe('time');
    expect(time.value).toBe('09:00');
    fireEvent.change(time, { target: { value: '07:30' } });
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(async () => expect((await store.getSettings()).alertTime).toBe('07:30'));
    await inStep(f);
    const first = new Date(f.pending[0].at);
    expect([first.getHours(), first.getMinutes()]).toEqual([7, 30]);
  });

  it('notifications off: says so, offers Ask again, and gives the phone steps', async () => {
    const f = fakeNative({ perm: 'denied' });
    const user = await openSettings(f);
    expect(await screen.findByText(/Notifications are off/)).toBeInTheDocument();
    expect(screen.getByText(/Apps › LostCoin › Notifications/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ask again' }));
    expect(f.requests).toBe(1);
  });

  it('notifications on: no warning', async () => {
    const f = fakeNative();
    await openSettings(f);
    await screen.findByLabelText('Alert time');
    expect(screen.queryByText(/Notifications are off/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Alerts may come late/)).not.toBeInTheDocument();
  });

  it('exact alarms off: warns that alerts may come late and opens the phone setting', async () => {
    const f = fakeNative({ exact: 'denied' });
    const user = await openSettings(f);
    expect(await screen.findByText(/Alerts may come late/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Open Alarms & reminders' }));
    expect(f.openedExact).toBe(1);
  });
});

describe('the phone Back button (criterion 16)', () => {
  it('goes back from a form, an item and Settings, and leaves the app from home', async () => {
    await store.saveItem(credit());
    const f = fakeNative();
    const user = userEvent.setup();
    render(<App store={store} native={f.native} />);
    await screen.findByRole('button', { name: /Amex dining/ });
    const home = () => screen.findByRole('button', { name: 'New Coin' });

    await user.click(await home());
    expect(screen.getByRole('form', { name: 'New Coin' })).toBeInTheDocument();
    f.back!();
    await home();
    expect(screen.queryByRole('form', { name: 'New Coin' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Amex dining/ }));
    await screen.findByRole('button', { name: 'Edit item' });
    f.back!();
    await home();

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await screen.findByRole('heading', { name: 'Settings' });
    f.back!();
    await home();
    expect(f.exited).toBe(0);

    f.back!();
    expect(f.exited).toBe(1);
  });
});

