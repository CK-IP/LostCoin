// Acceptance tests for issue #4, milestone 1 — reminders on the form, the Settings screen, saved settings,
// and the storage upgrade (criteria 1, 2, 3, 6, 6a).
//
// Screen contract additions (accessible names):
// - Item form: a group (fieldset) named "Reminders" with checkboxes "1 day before", "3 days before",
//   "7 days before", "14 days before", "28 days before". A new item has none ticked.
// - Home: button "Settings". Settings screen: heading "Settings", time field "Alert time" (default 09:00),
//   text field "Google app ID", button "Save settings". Without a saved app ID it shows the text
//   "Google setup not finished" and no "Connect Google" button; with one, a "Connect Google" button.
//   It always shows the web address to give Google during setup (this page's address without file name,
//   query or fragment).
// - Store: getSettings() (defaults: alertTime '09:00', connected false) and saveSettings(partial changes).
//   The database moves to version 2 with a settings store; version 1 data is kept.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openDB } from 'idb';
import { App } from '../src/ui/App';
import { openStore, type Store } from '../src/storage/store';
import { createItem, planEntry } from '../src/domain/items';

const DAYS = ['1 day before', '3 days before', '7 days before', '14 days before', '28 days before'];
let n = 0;
let store: Store;
let fetchSpy: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 2, 1, 12));
  store = await openStore(`lostcoin-settings-${Date.now()}-${n++}`);
  // criterion 6: without a Google connection the app makes no network requests
  fetchSpy = vi.fn(() => {
    throw new Error('network call');
  });
  vi.stubGlobal('fetch', fetchSpy);
});
afterEach(() => {
  store.close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('criteria 2, 3 — saved settings', () => {
  it('a new store has alert time 09:00, no app ID and no connection', async () => {
    const settings = await store.getSettings();
    expect(settings.alertTime).toBe('09:00');
    expect(settings.googleClientId).toBeUndefined();
    expect(settings.connected).toBe(false);
  });

  it('saved changes are kept by a fresh store and leave other settings alone', async () => {
    const name = `lostcoin-settings-persist-${Date.now()}`;
    const first = await openStore(name);
    await first.saveSettings({ alertTime: '08:30' });
    await first.saveSettings({ googleClientId: 'my-app-id' });
    first.close();
    const second = await openStore(name);
    const settings = await second.getSettings();
    expect(settings.alertTime).toBe('08:30');
    expect(settings.googleClientId).toBe('my-app-id');
    second.close();
  });
});

describe('criterion 6a — upgrading the saved data', () => {
  it('items and entries saved by the previous version are still there', async () => {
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

describe('criterion 1 — reminders on the item form', () => {
  it('a new item has no reminders ticked; ticked reminders are saved and shown on edit', async () => {
    const user = userEvent.setup();
    render(<App store={store} />);
    await user.click(await screen.findByRole('button', { name: 'Add item' }));
    const group = screen.getByRole('group', { name: 'Reminders' });
    for (const label of DAYS) expect(within(group).getByRole('checkbox', { name: label })).not.toBeChecked();

    await user.selectOptions(screen.getByLabelText('Kind'), 'credit');
    await user.type(screen.getByLabelText('Name'), 'Amex dining');
    await user.type(screen.getByLabelText('Starting amount'), '100');
    await user.selectOptions(screen.getByLabelText('Repeats'), 'quarterly');
    await user.click(within(group).getByRole('checkbox', { name: '14 days before' }));
    await user.click(within(group).getByRole('checkbox', { name: '3 days before' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(async () => expect((await store.listItems())[0]?.reminders).toEqual([3, 14]));
    await user.click(await screen.findByRole('button', { name: /Amex dining/ }));
    await user.click(screen.getByRole('button', { name: 'Edit item' }));
    const editGroup = screen.getByRole('group', { name: 'Reminders' });
    expect(within(editGroup).getByRole('checkbox', { name: '14 days before' })).toBeChecked();
    expect(within(editGroup).getByRole('checkbox', { name: '3 days before' })).toBeChecked();
    expect(within(editGroup).getByRole('checkbox', { name: '7 days before' })).not.toBeChecked();

    await user.click(within(editGroup).getByRole('checkbox', { name: '14 days before' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect((await store.listItems())[0]?.reminders).toEqual([3]));
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('criteria 2, 3 — the Settings screen', () => {
  async function openSettings() {
    const user = userEvent.setup();
    render(<App store={store} />);
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    await screen.findByRole('heading', { name: 'Settings' });
    return user;
  }

  it('shows alert time 09:00 and saves a new one', async () => {
    const user = await openSettings();
    const time = screen.getByLabelText('Alert time') as HTMLInputElement;
    expect(time.type).toBe('time');
    expect(time.value).toBe('09:00');
    fireEvent.change(time, { target: { value: '08:15' } });
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(async () => expect((await store.getSettings()).alertTime).toBe('08:15'));
  });

  it('without an app ID says Google setup is not finished and offers no Connect button', async () => {
    await openSettings();
    expect(screen.getByText(/Google setup not finished/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Connect Google' })).not.toBeInTheDocument();
  });

  it('shows the web address to give Google during setup', async () => {
    await openSettings();
    const expected = new URL('./', window.location.href);
    expected.search = '';
    expected.hash = '';
    expect(screen.getAllByText(expected.href, { exact: false }).length).toBeGreaterThan(0);
  });

  it('a saved app ID stays on the device and makes Connect available', async () => {
    const user = await openSettings();
    await user.type(screen.getByLabelText('Google app ID'), 'my-app-id.example');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(async () => expect((await store.getSettings()).googleClientId).toBe('my-app-id.example'));
    expect(await screen.findByRole('button', { name: 'Connect Google' })).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
