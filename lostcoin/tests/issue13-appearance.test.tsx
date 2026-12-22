// Acceptance tests for issue #13 — the Appearance setting (plan criteria 1–4, 11).
//
// Contract:
// - Settings (src/storage/store.ts) gain `appearance: 'system' | 'light' | 'dark'`, default 'system';
//   saveSettings refuses any other value.
// - Settings screen (phone): a group named "Appearance" with radios "System", "Light", "Dark". Choosing one applies
//   at once and saves at once (no Save button): Dark/Light set `data-theme="dark"|"light"` on <html>; System removes
//   the attribute. Each choice is also written to localStorage key "lostcoin-appearance".
// - On start the app applies the saved appearance (and copies it to localStorage).
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/ui/App';
import type { Native } from '../src/native/native';
import { openStore, type Store } from '../src/storage/store';

let store: Store;
let n = 0;
const html = () => document.documentElement;

beforeEach(async () => {
  store = await openStore(`issue13-appearance-${Date.now()}-${n++}`);
  html().removeAttribute('data-theme');
  localStorage.clear();
});

afterEach(() => {
  store.close();
  html().removeAttribute('data-theme');
  localStorage.clear();
});

function phone(): Native {
  return {
    replaceAlerts: vi.fn(async () => {}),
    notificationPermission: async () => 'granted',
    requestNotificationPermission: async () => 'granted',
    exactAlarms: async () => 'granted',
    openExactAlarmSetting: async () => {},
    onBackButton() { return () => {}; },
    onResume() { return () => {}; },
    exitApp: vi.fn(),
  };
}

describe('criterion 1 — the saved setting', () => {
  it('defaults to System', async () => {
    expect((await store.getSettings()).appearance).toBe('system');
  });

  it.each(['light', 'dark', 'system'] as const)('keeps %s and the alert time', async (appearance) => {
    await store.saveSettings({ alertTime: '07:30' });
    await store.saveSettings({ appearance });
    expect(await store.getSettings()).toMatchObject({ appearance, alertTime: '07:30' });
  });

  it('refuses any other value', async () => {
    await expect(store.saveSettings({ appearance: 'blue' as never })).rejects.toThrow();
    expect((await store.getSettings()).appearance).toBe('system');
  });
});

describe('criteria 2, 3, 11 — the Appearance switch in Settings', () => {
  async function openSettings() {
    const user = userEvent.setup();
    render(<App store={store} native={phone()} />);
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    const group = await screen.findByRole('group', { name: 'Appearance' });
    return { user, group };
  }

  it('offers System, Light and Dark, with System chosen for a new user', async () => {
    const { group } = await openSettings();
    expect(within(group).getAllByRole('radio')).toEqual(
      ['System', 'Light', 'Dark'].map((name) => within(group).getByRole('radio', { name })));
    expect(within(group).getByRole('radio', { name: 'System' })).toBeChecked();
    expect(html()).not.toHaveAttribute('data-theme');
  });

  it('applies and saves each choice at once', async () => {
    const { user, group } = await openSettings();

    await user.click(within(group).getByRole('radio', { name: 'Dark' }));
    expect(html()).toHaveAttribute('data-theme', 'dark');
    await waitFor(async () => expect((await store.getSettings()).appearance).toBe('dark'));
    expect(localStorage.getItem('lostcoin-appearance')).toBe('dark');

    await user.click(within(group).getByRole('radio', { name: 'Light' }));
    expect(html()).toHaveAttribute('data-theme', 'light');
    await waitFor(async () => expect((await store.getSettings()).appearance).toBe('light'));
    expect(localStorage.getItem('lostcoin-appearance')).toBe('light');

    await user.click(within(group).getByRole('radio', { name: 'System' }));
    expect(html()).not.toHaveAttribute('data-theme');
    await waitFor(async () => expect((await store.getSettings()).appearance).toBe('system'));
    expect(localStorage.getItem('lostcoin-appearance')).toBe('system');
  });

  it('does not change the alert time', async () => {
    await store.saveSettings({ alertTime: '07:30' });
    const { user, group } = await openSettings();
    await user.click(within(group).getByRole('radio', { name: 'Dark' }));
    await waitFor(async () => expect(await store.getSettings()).toMatchObject({ appearance: 'dark', alertTime: '07:30' }));
  });
});

describe('criterion 4 — the saved choice applies when the app opens', () => {
  it.each([['dark', 'dark'], ['light', 'light']] as const)('saved %s', async (appearance, attr) => {
    await store.saveSettings({ appearance });
    render(<App store={store} />);
    await waitFor(() => expect(html()).toHaveAttribute('data-theme', attr));
    expect(localStorage.getItem('lostcoin-appearance')).toBe(appearance);
  });

  it('saved System sets no attribute and clears a stale one', async () => {
    html().setAttribute('data-theme', 'dark');
    localStorage.setItem('lostcoin-appearance', 'dark');
    render(<App store={store} />);
    await waitFor(() => expect(html()).not.toHaveAttribute('data-theme'));
    expect(localStorage.getItem('lostcoin-appearance')).toBe('system');
  });
});
