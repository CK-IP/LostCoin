// Acceptance tests for issue #4, milestone 2 — connecting Google and the app's sync triggers
// (criteria 7, 14, 16, 17 on screen, and syncing after changes).
//
// Contract:
// - src/calendar/google.ts exports
//   redirectUri(href = location.href): this page's address without file name, query or fragment;
//   startConnect(store, navigate, { silent? }): sends the browser to Google's sign-in page
//     https://accounts.google.com/o/oauth2/v2/auth with the saved app ID, redirect_uri, response_type=token,
//     only the scope https://www.googleapis.com/auth/calendar.app.created, and a new random state
//     (silent adds prompt=none);
//   finishConnect(store, hash): Promise<'connected' | 'refused' | 'reconnect' | 'none'> — reads Google's reply
//     from the address fragment; saves the access only when the state matches the one this device sent
//     (each state works once); 'none' when the fragment holds no reply.
// - App accepts an optional prop navigate(url) (default: go to that address). On start it handles a reply in
//   location.hash and then removes it from the address bar. When connected with expired access and online, it
//   renews silently (prompt=none) unless a silent try just failed; then it shows a "Reconnect Google" button.
// - App syncs on start, after every saved change, when the browser goes online, and when the app comes back
//   to the foreground. Settings, when connected: button "Disconnect Google" -> dialog with "Disconnect";
//   if the calendar could not be deleted the app says it "could not be deleted".
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FakeGoogle } from './fake-google';
import { App } from '../src/ui/App';
import { finishConnect, redirectUri, startConnect } from '../src/calendar/google';
import { openStore, type Store } from '../src/storage/store';
import { createItem } from '../src/domain/items';

const SCOPE = 'https://www.googleapis.com/auth/calendar.app.created';
let n = 0;
let store: Store;
let google: FakeGoogle;

async function connectWithCalendar(extra: Record<string, unknown> = {}) {
  google.addCalendar('cal1', 'UTC');
  await store.saveSettings({
    googleClientId: 'test-client',
    connected: true,
    accessToken: 'good',
    accessExpiresAt: Date.now() + 3600_000,
    calendarId: 'cal1',
    calendarTimeZone: 'UTC',
    ...extra,
  });
}
const quarterlyCredit = (name = 'Amex dining') =>
  createItem({
    kind: 'credit',
    name,
    start: 10000,
    schedule: { type: 'fixed', every: 3, unit: 'months', anchor: '2000-01-01' },
    reminders: [14, 3],
  });
async function sentState(silent = false) {
  const navigate = vi.fn();
  await startConnect(store, navigate, { silent });
  return new URL(navigate.mock.calls[0][0] as string).searchParams.get('state')!;
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 2, 1, 12));
  store = await openStore(`lostcoin-connect-${Date.now()}-${n++}`);
  google = new FakeGoogle();
  vi.stubGlobal('fetch', google.fetch);
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});
afterEach(() => {
  expect(google.forbidden).toEqual([]);
  store.close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  window.history.replaceState(null, '', '/');
});

describe('criterion 7 — connecting Google', () => {
  it("sends the browser to Google's sign-in with the app ID, this address, a token reply, only the LostCoin-calendar access, and a random state", async () => {
    await store.saveSettings({ googleClientId: 'test-client' });
    const navigate = vi.fn();
    await startConnect(store, navigate);
    expect(navigate).toHaveBeenCalledTimes(1);
    const url = new URL(navigate.mock.calls[0][0] as string);
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('client_id')).toBe('test-client');
    expect(url.searchParams.get('redirect_uri')).toBe(redirectUri());
    expect(url.searchParams.get('response_type')).toBe('token');
    expect(url.searchParams.get('scope')).toBe(SCOPE);
    expect(url.searchParams.get('prompt')).toBeNull();
    const state = url.searchParams.get('state')!;
    expect(state.length).toBeGreaterThanOrEqual(16);
    expect(await sentState()).not.toBe(state);
  });

  it('the return address is this page without file name, query or fragment', () => {
    expect(redirectUri('https://ck-ip.github.io/LostCoin/index.html?x=1#y')).toBe('https://ck-ip.github.io/LostCoin/');
    expect(redirectUri('https://ck-ip.github.io/LostCoin/')).toBe('https://ck-ip.github.io/LostCoin/');
  });

  it("Google's reply with the right state saves the access; the same state works only once", async () => {
    await store.saveSettings({ googleClientId: 'test-client' });
    const state = await sentState();
    const reply = `#access_token=tok123&token_type=Bearer&expires_in=3599&scope=${encodeURIComponent(SCOPE)}&state=${state}`;
    expect(await finishConnect(store, reply)).toBe('connected');
    const settings = await store.getSettings();
    expect(settings.connected).toBe(true);
    expect(settings.accessToken).toBe('tok123');
    expect(settings.accessExpiresAt).toBeGreaterThan(Date.now() + 3500_000);
    expect(settings.accessExpiresAt).toBeLessThanOrEqual(Date.now() + 3599_000);

    await store.saveSettings({ accessToken: 'kept' });
    expect(await finishConnect(store, reply.replace('tok123', 'replayed'))).toBe('refused');
    expect((await store.getSettings()).accessToken).toBe('kept');
  });

  it('a reply with a state this device did not send is refused and saves nothing', async () => {
    await store.saveSettings({ googleClientId: 'test-client' });
    await sentState();
    expect(await finishConnect(store, '#access_token=evil&token_type=Bearer&expires_in=3599&state=not-ours')).toBe('refused');
    const settings = await store.getSettings();
    expect(settings.connected).toBe(false);
    expect(settings.accessToken).toBeUndefined();
  });

  it('cancelling at Google leaves the app not connected', async () => {
    await store.saveSettings({ googleClientId: 'test-client' });
    const state = await sentState();
    expect(await finishConnect(store, `#error=access_denied&state=${state}`)).not.toBe('connected');
    expect((await store.getSettings()).connected).toBe(false);
  });

  it('an address with no Google reply is ignored', async () => {
    expect(await finishConnect(store, '')).toBe('none');
  });

  it('the Connect Google button starts the sign-in', async () => {
    await store.saveSettings({ googleClientId: 'test-client' });
    const navigate = vi.fn();
    const user = userEvent.setup();
    render(<App store={store} navigate={navigate} />);
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('button', { name: 'Connect Google' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    expect(navigate.mock.calls[0][0]).toMatch(/^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
  });

  it("on return from Google the app saves the access, clears the address bar, and syncs", async () => {
    await store.saveSettings({ googleClientId: 'test-client' });
    await store.saveItem(quarterlyCredit());
    const state = await sentState();
    window.history.replaceState(null, '', `/#access_token=good&token_type=Bearer&expires_in=3599&state=${state}`);
    render(<App store={store} navigate={vi.fn()} />);
    await waitFor(async () => expect((await store.getSettings()).connected).toBe(true));
    expect(window.location.hash).toBe('');
    await waitFor(() => expect(google.calendars.size).toBe(1));
    const id = [...google.calendars.keys()][0];
    await waitFor(() => expect(google.events(id)).toHaveLength(4));
  });
});

describe('criterion 16 — renewing access', () => {
  it('expired access is renewed silently when the app opens', async () => {
    await connectWithCalendar({ accessExpiresAt: Date.now() - 1000 });
    const navigate = vi.fn();
    render(<App store={store} navigate={navigate} />);
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    const url = new URL(navigate.mock.calls[0][0] as string);
    expect(url.searchParams.get('prompt')).toBe('none');
  });

  it('when the silent try fails, the app shows Reconnect Google instead of trying again; changes are still saved', async () => {
    await connectWithCalendar({ accessExpiresAt: Date.now() - 1000 });
    const state = await sentState(true);
    window.history.replaceState(null, '', `/#error=interaction_required&state=${state}`);
    const navigate = vi.fn();
    const user = userEvent.setup();
    render(<App store={store} navigate={navigate} />);
    const reconnect = await screen.findByRole('button', { name: 'Reconnect Google' });
    expect(navigate).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Add item' }));
    await user.selectOptions(screen.getByLabelText('Kind'), 'balance');
    await user.type(screen.getByLabelText('Name'), 'Gift card');
    await user.type(screen.getByLabelText('Starting amount'), '50');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect(await store.listItems()).toHaveLength(1));

    await user.click(await screen.findByRole('button', { name: 'Reconnect Google' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    expect(new URL(navigate.mock.calls[0][0] as string).searchParams.get('prompt')).toBeNull();
    expect(reconnect).toBeTruthy();
  });
});

describe('sync triggers (criteria 12, 14)', () => {
  it('saving an item with reminders puts its events on the calendar', async () => {
    await connectWithCalendar();
    const user = userEvent.setup();
    render(<App store={store} navigate={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: 'Add item' }));
    await user.selectOptions(screen.getByLabelText('Kind'), 'credit');
    await user.type(screen.getByLabelText('Name'), 'Amex dining');
    await user.type(screen.getByLabelText('Starting amount'), '100');
    await user.selectOptions(screen.getByLabelText('Repeats'), 'quarterly');
    const group = screen.getByRole('group', { name: 'Reminders' });
    await user.click(within(group).getByRole('checkbox', { name: '14 days before' }));
    await user.click(within(group).getByRole('checkbox', { name: '3 days before' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(google.events('cal1')).toHaveLength(4));
    expect(google.events('cal1')[0].start).toEqual({ date: '2027-04-01' });
  });

  it('changes made offline reach the calendar when the browser is back online', async () => {
    await connectWithCalendar();
    await store.saveItem(quarterlyCredit());
    google.offline = true;
    render(<App store={store} navigate={vi.fn()} />);
    await waitFor(() => expect(google.requests.length).toBeGreaterThan(0));
    google.offline = false;
    window.dispatchEvent(new Event('online'));
    await waitFor(() => expect(google.events('cal1')).toHaveLength(4));
  });

  it('changes reach the calendar when the app comes back to the foreground', async () => {
    await connectWithCalendar();
    await store.saveItem(quarterlyCredit());
    google.offline = true;
    render(<App store={store} navigate={vi.fn()} />);
    await waitFor(() => expect(google.requests.length).toBeGreaterThan(0));
    google.offline = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(google.events('cal1')).toHaveLength(4));
  });
});

describe('criterion 17 — disconnecting on screen', () => {
  async function disconnect() {
    const user = userEvent.setup();
    render(<App store={store} navigate={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('button', { name: 'Disconnect Google' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Disconnect' }));
    return user;
  }

  it('deletes the LostCoin calendar, stops syncing, and the app keeps working', async () => {
    await connectWithCalendar();
    await store.saveItem(quarterlyCredit());
    const user = await disconnect();
    await waitFor(() => expect(google.calendars.has('cal1')).toBe(false));
    expect(await screen.findByRole('button', { name: 'Connect Google' })).toBeInTheDocument();
    await waitFor(async () => expect((await store.getSettings()).connected).toBe(false));

    const mark = google.requests.length;
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(await screen.findByRole('button', { name: 'Add item' }));
    await user.selectOptions(screen.getByLabelText('Kind'), 'balance');
    await user.type(screen.getByLabelText('Name'), 'Gift card');
    await user.type(screen.getByLabelText('Starting amount'), '50');
    await user.type(screen.getByLabelText('Expiration'), '2027-06-01');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect(await store.listItems()).toHaveLength(2));
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(google.requests.length).toBe(mark);
  });

  it('offline: disconnects anyway and says the calendar could not be deleted', async () => {
    await connectWithCalendar();
    google.offline = true;
    await disconnect();
    expect(await screen.findByText(/could not be deleted/i)).toBeInTheDocument();
    await waitFor(async () => expect((await store.getSettings()).connected).toBe(false));
  });
});
