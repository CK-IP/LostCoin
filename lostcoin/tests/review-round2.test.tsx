// Review round 2 tests for issue #4 — the fix review of round 1.
//
// Contract additions:
// - openStore(name, { onClosed }): calls onClosed when the store closes itself so a newer version of the app
//   can upgrade (main.tsx then reloads the page).
// - A disconnect that went to Google and came back with no reply (the person pressed Back) ends the pending
//   disconnect: the device stays disconnected, the app says the calendar "could not be deleted", and a later
//   Connect connects normally.
// - Several wake-up events at once (online + back to the foreground) start at most one silent renewal.
// - Settings shows "Reconnect Google" as soon as Google refuses the access, while Settings is open.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openDB } from 'idb';
import { FakeGoogle } from './fake-google';
import { App } from '../src/ui/App';
import { finishConnect, startConnect } from '../src/calendar/google';
import { openStore, type Store } from '../src/storage/store';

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
function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => value });
}
const pause = () => new Promise((resolve) => setTimeout(resolve, 50));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 2, 1, 12));
  store = await openStore(`lostcoin-round2-${Date.now()}-${n++}`);
  google = new FakeGoogle();
  vi.stubGlobal('fetch', google.fetch);
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});
afterEach(() => {
  expect(google.forbidden).toEqual([]);
  setOnline(true);
  store.close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  window.history.replaceState(null, '', '/');
});

describe('storage upgrade', () => {
  it('a store that steps aside for a newer version says so, so the page can reload', async () => {
    const name = `lostcoin-closed-${Date.now()}`;
    const onClosed = vi.fn();
    const current = await openStore(name, { onClosed });
    const newer = await openDB(name, 3);
    expect(onClosed).toHaveBeenCalled();
    newer.close();
    current.close();
  });
});

describe('Back pressed during a disconnect', () => {
  it('ends the disconnect with the could-not-delete message; a later Connect connects normally', async () => {
    await connectWithCalendar({ accessExpiresAt: Date.now() - 1000 });
    const renew = vi.fn();
    render(<App store={store} navigate={renew} />);
    await waitFor(() => expect(renew).toHaveBeenCalledTimes(1));
    cleanup();

    const navigate = vi.fn();
    const user = userEvent.setup();
    render(<App store={store} navigate={navigate} />);
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('button', { name: 'Disconnect Google' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    cleanup();

    render(<App store={store} navigate={vi.fn()} />);
    expect(await screen.findByText(/could not be deleted/i)).toBeInTheDocument();
    expect((await store.getSettings()).connected).toBe(false);
    cleanup();

    const connect = vi.fn();
    await startConnect(store, connect);
    const state = new URL(connect.mock.calls[0][0] as string).searchParams.get('state');
    expect(await finishConnect(store, `#access_token=good&token_type=Bearer&expires_in=3599&state=${state}`)).toBe('connected');
    expect((await store.getSettings()).connected).toBe(true);
  });
});

describe('wake-up events', () => {
  it('online and back-to-foreground together start only one silent renewal', async () => {
    await connectWithCalendar({ accessExpiresAt: Date.now() - 1000 });
    setOnline(false);
    const navigate = vi.fn();
    render(<App store={store} navigate={navigate} />);
    await screen.findByRole('button', { name: 'Add item' });
    await pause();
    setOnline(true);
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('online'));
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    await pause();
    expect(navigate).toHaveBeenCalledTimes(1);
  });
});

describe('Settings after Google refuses the access', () => {
  it('shows Reconnect Google without leaving Settings', async () => {
    await connectWithCalendar();
    const user = userEvent.setup();
    render(<App store={store} navigate={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    await screen.findByRole('button', { name: 'Disconnect Google' });
    expect(screen.queryByRole('button', { name: 'Reconnect Google' })).not.toBeInTheDocument();

    google.token = 'someone-else'; // Google now refuses the saved access (401)
    window.dispatchEvent(new Event('online'));
    expect(await screen.findByRole('button', { name: 'Reconnect Google' })).toBeInTheDocument();
  });
});
