// Review round 2 for issue #13 — overlapping Appearance saves.
//
// Contract: when an earlier Appearance save fails after a later choice was made, the failure does not undo the
// later choice: the screen, <html data-theme> and localStorage keep the latest choice once it is saved.
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/ui/App';
import type { Native } from '../src/native/native';
import { openStore, type Settings, type Store } from '../src/storage/store';

let store: Store;
let n = 0;
const html = () => document.documentElement;

beforeEach(async () => {
  store = await openStore(`issue13-round2-${Date.now()}-${n++}`);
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

it('a failed earlier save does not undo a later choice', async () => {
  const user = userEvent.setup();
  render(<App store={store} native={phone()} />);
  await user.click(await screen.findByRole('button', { name: 'Settings' }));
  const group = await screen.findByRole('group', { name: 'Appearance' });
  await waitFor(() => expect(localStorage.getItem('lostcoin-appearance')).toBe('system'));

  // Saving Dark fails, but only after Light has been chosen and saved.
  const real = store.saveSettings.bind(store);
  let failDark!: () => void;
  vi.spyOn(store, 'saveSettings').mockImplementation((changes: Partial<Settings>) => (changes.appearance === 'dark'
    ? new Promise<void>((_, reject) => { failDark = () => reject(new Error('Could not save.')); })
    : real(changes)));

  await user.click(within(group).getByRole('radio', { name: 'Dark' }));
  await user.click(within(group).getByRole('radio', { name: 'Light' }));
  await waitFor(async () => expect((await store.getSettings()).appearance).toBe('light'));
  await act(async () => { failDark(); await new Promise((r) => setTimeout(r, 50)); });

  expect(within(group).getByRole('radio', { name: 'Light' })).toBeChecked();
  expect(html()).toHaveAttribute('data-theme', 'light');
  expect(localStorage.getItem('lostcoin-appearance')).toBe('light');
});
