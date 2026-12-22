// Review round 1 for issue #13.
//
// Contract:
// - capacitor.config.ts sets `android.backgroundColor: '#083B30'` (the splash colour), so the Android WebView shows
//   no white frame before the page paints, in either look.
// - If saving the Appearance choice fails, the screen goes back to the previous choice: the radio, the `data-theme`
//   attribute on <html> and localStorage "lostcoin-appearance" all match what is still saved, and an alert explains.
// - The app's start-up read of the saved appearance never overrides a choice made in Settings after it began.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/ui/App';
import type { Native } from '../src/native/native';
import { openStore, type Settings, type Store } from '../src/storage/store';

let store: Store;
let n = 0;
const html = () => document.documentElement;

beforeEach(async () => {
  store = await openStore(`issue13-round1-${Date.now()}-${n++}`);
  html().removeAttribute('data-theme');
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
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

it('paints the Android WebView in the splash colour before the page loads', () => {
  const config = readFileSync(resolve(__dirname, '../capacitor.config.ts'), 'utf8');
  expect(config).toMatch(/android\s*:\s*\{[^}]*backgroundColor\s*:\s*['"]#083B30['"]/i);
});

it('goes back to the saved look when saving the choice fails', async () => {
  const user = userEvent.setup();
  render(<App store={store} native={phone()} />);
  await user.click(await screen.findByRole('button', { name: 'Settings' }));
  const group = await screen.findByRole('group', { name: 'Appearance' });
  await waitFor(() => expect(localStorage.getItem('lostcoin-appearance')).toBe('system'));

  vi.spyOn(store, 'saveSettings').mockRejectedValue(new Error('Could not save.'));
  await user.click(within(group).getByRole('radio', { name: 'Dark' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save.');
  await waitFor(() => expect(within(group).getByRole('radio', { name: 'System' })).toBeChecked());
  expect(html()).not.toHaveAttribute('data-theme');
  expect(localStorage.getItem('lostcoin-appearance')).toBe('system');
  expect((await store.getSettings()).appearance).toBe('system');
});

it('a slow start-up read does not undo a choice made in Settings', async () => {
  // Hold every settings read made before Settings opens (the app's start-up reads); they later return the old value.
  const real = store.getSettings.bind(store);
  const stale: Settings = { alertTime: '09:00', appearance: 'system' };
  const held: (() => void)[] = [];
  let opened = false;
  vi.spyOn(store, 'getSettings').mockImplementation(() => (opened
    ? real()
    : new Promise<Settings>((done) => { held.push(() => done(stale)); })));

  const user = userEvent.setup();
  render(<App store={store} native={phone()} />);
  opened = true;
  await user.click(await screen.findByRole('button', { name: 'Settings' }));
  const group = await screen.findByRole('group', { name: 'Appearance' });
  await user.click(within(group).getByRole('radio', { name: 'Dark' }));
  await waitFor(async () => expect((await real()).appearance).toBe('dark'));

  // The held start-up reads now return what was saved before the click.
  expect(held.length).toBeGreaterThan(0);
  await act(async () => { held.splice(0).forEach((release) => release()); await new Promise((r) => setTimeout(r, 50)); });

  expect(html()).toHaveAttribute('data-theme', 'dark');
  expect(localStorage.getItem('lostcoin-appearance')).toBe('dark');
  expect(within(group).getByRole('radio', { name: 'Dark' })).toBeChecked();
});
