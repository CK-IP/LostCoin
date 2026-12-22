import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/ui/App';
import { createItem } from '../src/domain/items';
import type { Native, Permission } from '../src/native/native';
import { openStore, type Store } from '../src/storage/store';

let store: Store;
let sequence = 0;

beforeEach(async () => { store = await openStore(`native-lifecycle-${sequence++}`); });
afterEach(() => { store.close(); });

function phone() {
  let back: (() => void) | undefined;
  let resume: (() => void) | undefined;
  let permission: Permission = 'denied';
  const native: Native = {
    replaceAlerts: vi.fn(async () => {}),
    notificationPermission: async () => permission,
    requestNotificationPermission: async () => permission,
    exactAlarms: async () => 'granted',
    openExactAlarmSetting: async () => {},
    onBackButton(handler) { back = handler; return () => { back = undefined; }; },
    onResume(handler) { resume = handler; return () => { resume = undefined; }; },
    exitApp: vi.fn(),
  };
  return { native, back: () => back, resume: () => resume, grant: () => { permission = 'granted'; } };
}

it('resumes scheduling and refreshes permissions from Settings, then unsubscribes on unmount', async () => {
  const f = phone();
  const user = userEvent.setup();
  const view = render(<App store={store} native={f.native} />);
  await waitFor(() => expect(f.native.replaceAlerts).toHaveBeenCalledTimes(1));
  await user.click(screen.getByRole('button', { name: 'Settings' }));
  await screen.findByText('Notifications are off');
  f.grant();
  act(() => f.resume()!());
  await waitFor(() => expect(f.native.replaceAlerts).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.queryByText('Notifications are off')).not.toBeInTheDocument());
  await user.click(screen.getByRole('button', { name: 'Back' }));
  act(() => f.resume()!());
  await waitFor(() => expect(f.native.replaceAlerts).toHaveBeenCalledTimes(3));
  view.unmount();
  expect(f.back()).toBeUndefined();
  expect(f.resume()).toBeUndefined();
});

it('closes a confirmation before leaving the item, and returns from an entry or edit to the item', async () => {
  await store.saveItem(createItem({ kind: 'balance', name: 'Gift balance', start: 1000 }));
  const f = phone();
  const user = userEvent.setup();
  render(<App store={store} native={f.native} />);
  await user.click(await screen.findByRole('button', { name: /Gift balance/ }));
  await user.click(screen.getByRole('button', { name: 'Delete item' }));
  await screen.findByRole('dialog');
  act(() => f.back()!());
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Edit item' })).toBeInTheDocument();
  expect(await store.listItems()).toHaveLength(1);
  await user.click(screen.getByRole('button', { name: 'Spend' }));
  act(() => f.back()!());
  expect(screen.queryByRole('form', { name: 'Spend' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Edit item' }));
  act(() => f.back()!());
  expect(screen.getByRole('button', { name: 'Edit item' })).toBeInTheDocument();
  expect(f.native.exitApp).not.toHaveBeenCalled();
});
