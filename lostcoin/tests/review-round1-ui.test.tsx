// Review round 1 screen tests for issue #4 — renewal never loops, the app ID is locked while connected,
// disconnect still deletes the calendar after the access ran out, coming back online renews, and Settings
// offers Reconnect.
//
// Contract additions:
// - A silent renewal is tried at most once per app session: if the app comes back from it without a usable
//   reply (no reply at all, a refused reply, or an error), it shows "Reconnect Google" and does not try again.
// - While connected, the "Google app ID" field cannot be changed.
// - Disconnect with access that ran out: the device stops syncing at once and goes to Google to get access
//   (navigate); on return it deletes the LostCoin calendar and revokes the access, and stays disconnected.
//   If the person cancels at Google, it stays disconnected and says the calendar "could not be deleted".
// - Coming back online on the home screen with access that ran out tries the silent renewal.
// - Settings shows a "Reconnect Google" button when connected but the access is missing or ran out.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FakeGoogle } from './fake-google';
import { App } from '../src/ui/App';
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
const stateOf = (url: string) => new URL(url).searchParams.get('state')!;
function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => value });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 2, 1, 12));
  store = await openStore(`lostcoin-round1-ui-${Date.now()}-${n++}`);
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

describe('silent renewal never loops', () => {
  it('coming back with no Google reply shows Reconnect Google and does not go to Google again', async () => {
    await connectWithCalendar({ accessExpiresAt: Date.now() - 1000 });
    const first = vi.fn();
    render(<App store={store} navigate={first} />);
    await waitFor(() => expect(first).toHaveBeenCalledTimes(1));
    cleanup();

    // The person pressed Back on a Google error page: the app opens again with nothing in the address.
    const second = vi.fn();
    render(<App store={store} navigate={second} />);
    expect(await screen.findByRole('button', { name: 'Reconnect Google' })).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(second).not.toHaveBeenCalled();
  });

  it('a refused reply to a silent renewal shows Reconnect Google and does not go to Google again', async () => {
    await connectWithCalendar({ accessExpiresAt: Date.now() - 1000 });
    const first = vi.fn();
    render(<App store={store} navigate={first} />);
    await waitFor(() => expect(first).toHaveBeenCalledTimes(1));
    cleanup();

    window.history.replaceState(null, '', '/#access_token=x&token_type=Bearer&expires_in=3599&state=wrong');
    const second = vi.fn();
    render(<App store={store} navigate={second} />);
    expect(await screen.findByRole('button', { name: 'Reconnect Google' })).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(second).not.toHaveBeenCalled();
  });
});

describe('Settings while connected', () => {
  it('the Google app ID cannot be changed while connected', async () => {
    await connectWithCalendar();
    const user = userEvent.setup();
    render(<App store={store} navigate={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    await screen.findByRole('button', { name: 'Disconnect Google' });
    expect(screen.getByLabelText('Google app ID')).toBeDisabled();
  });

  it('offers Reconnect Google when the access is missing', async () => {
    await connectWithCalendar({ accessToken: undefined, accessExpiresAt: undefined });
    const navigate = vi.fn();
    const user = userEvent.setup();
    render(<App store={store} navigate={navigate} />);
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    const settings = await screen.findByRole('button', { name: 'Disconnect Google' });
    expect(settings).toBeInTheDocument();
    const reconnects = await screen.findAllByRole('button', { name: 'Reconnect Google' });
    expect(reconnects.length).toBeGreaterThan(0);
  });
});

describe('disconnect after the access ran out', () => {
  async function startDisconnect(navigate: ReturnType<typeof vi.fn>) {
    const user = userEvent.setup();
    render(<App store={store} navigate={navigate} />);
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('button', { name: 'Disconnect Google' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Disconnect' }));
  }

  it('gets access from Google, then deletes the LostCoin calendar and stays disconnected', async () => {
    // Expired access, and the silent renewal already failed this session, so the app is showing Reconnect.
    await connectWithCalendar({ accessExpiresAt: Date.now() - 1000 });
    const renew = vi.fn();
    render(<App store={store} navigate={renew} />);
    await waitFor(() => expect(renew).toHaveBeenCalledTimes(1));
    cleanup();

    const navigate = vi.fn();
    await startDisconnect(navigate);
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    expect((await store.getSettings()).connected).toBe(false);
    cleanup();

    window.history.replaceState(null, '', `/#access_token=good&token_type=Bearer&expires_in=3599&state=${stateOf(navigate.mock.calls[0][0])}`);
    render(<App store={store} navigate={vi.fn()} />);
    await waitFor(() => expect(google.calendars.has('cal1')).toBe(false));
    await waitFor(() => expect(google.revoked).toEqual(['good']));
    const settings = await store.getSettings();
    expect(settings.connected).toBe(false);
    expect(settings.accessToken).toBeUndefined();
  });

  it('if the person cancels at Google, it stays disconnected and says the calendar could not be deleted', async () => {
    await connectWithCalendar({ accessExpiresAt: Date.now() - 1000 });
    const renew = vi.fn();
    render(<App store={store} navigate={renew} />);
    await waitFor(() => expect(renew).toHaveBeenCalledTimes(1));
    cleanup();

    const navigate = vi.fn();
    await startDisconnect(navigate);
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    cleanup();

    window.history.replaceState(null, '', `/#error=access_denied&state=${stateOf(navigate.mock.calls[0][0])}`);
    render(<App store={store} navigate={vi.fn()} />);
    expect(await screen.findByText(/could not be deleted/i)).toBeInTheDocument();
    expect((await store.getSettings()).connected).toBe(false);
    expect(google.calendars.has('cal1')).toBe(true);
  });
});

describe('coming back online', () => {
  it('on the home screen, access that ran out while offline is renewed silently', async () => {
    await connectWithCalendar({ accessExpiresAt: Date.now() - 1000 });
    setOnline(false);
    const navigate = vi.fn();
    render(<App store={store} navigate={navigate} />);
    await screen.findByRole('button', { name: 'Add item' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Reconnect Google' })).not.toBeInTheDocument();

    setOnline(true);
    window.dispatchEvent(new Event('online'));
    await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    expect(new URL(navigate.mock.calls[0][0] as string).searchParams.get('prompt')).toBe('none');
  });
});
