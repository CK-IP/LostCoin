// Review round 3 tests for issue #4 — the person's two-account fix.
//
// Person's ruling: Settings gets an optional "Google account email" field that the person types in. It is saved on
// the device only (settings.googleAccountEmail) and sent to Google as login_hint on every sign-in request, silent or
// not, so Google picks that account when several are signed in. Nothing reads the email automatically. Clearing the
// field removes it. It can be changed while connected (it is only a hint).
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/ui/App';
import { startConnect } from '../src/calendar/google';
import { openStore, type Store } from '../src/storage/store';

let n = 0;
let store: Store;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 2, 1, 12));
  store = await openStore(`lostcoin-round3-${Date.now()}-${n++}`);
  vi.stubGlobal('fetch', vi.fn(() => {
    throw new Error('network call');
  }));
  sessionStorage.clear();
});
afterEach(() => {
  store.close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const hintOf = (navigate: ReturnType<typeof vi.fn>) => new URL(navigate.mock.calls[0][0] as string).searchParams.get('login_hint');

describe('the Google account email is sent as a hint', () => {
  it('on a normal sign-in and on a silent renewal', async () => {
    await store.saveSettings({ googleClientId: 'test-client', googleAccountEmail: 'chris.personal@example.com' });
    const normal = vi.fn();
    await startConnect(store, normal);
    expect(hintOf(normal)).toBe('chris.personal@example.com');
    const silent = vi.fn();
    await startConnect(store, silent, { silent: true });
    expect(hintOf(silent)).toBe('chris.personal@example.com');
    expect(new URL(silent.mock.calls[0][0] as string).searchParams.get('prompt')).toBe('none');
  });

  it('is left out when no email is saved', async () => {
    await store.saveSettings({ googleClientId: 'test-client' });
    const navigate = vi.fn();
    await startConnect(store, navigate);
    expect(new URL(navigate.mock.calls[0][0] as string).searchParams.has('login_hint')).toBe(false);
  });
});

describe('Settings', () => {
  async function openSettings() {
    const user = userEvent.setup();
    render(<App store={store} navigate={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    await screen.findByRole('heading', { name: 'Settings' });
    return user;
  }

  it('has an optional Google account email field that is saved on the device', async () => {
    const user = await openSettings();
    const email = screen.getByLabelText('Google account email') as HTMLInputElement;
    expect(email.type).toBe('email');
    expect(email.required).toBe(false);
    await user.type(email, 'chris.personal@example.com');
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(async () => expect((await store.getSettings()).googleAccountEmail).toBe('chris.personal@example.com'));
  });

  it('can be changed while connected, and clearing it removes it', async () => {
    await store.saveSettings({
      googleClientId: 'test-client',
      googleAccountEmail: 'old@example.com',
      connected: true,
      accessToken: 'good',
      accessExpiresAt: Date.now() + 3600_000,
      calendarId: 'cal1',
      calendarTimeZone: 'UTC',
    });
    const user = await openSettings();
    await screen.findByRole('button', { name: 'Disconnect Google' });
    const email = screen.getByLabelText('Google account email') as HTMLInputElement;
    expect(email).not.toBeDisabled();
    expect(email.value).toBe('old@example.com');
    fireEvent.change(email, { target: { value: '' } });
    await user.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(async () => expect((await store.getSettings()).googleAccountEmail).toBeFalsy());
    expect((await store.getSettings()).googleClientId).toBe('test-client');
  });
});
