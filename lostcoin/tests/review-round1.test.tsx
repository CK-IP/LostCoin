// Review round 1 for issue #10 — tests written before the fixes.
//
// Findings covered:
// 1. Alert ids: an alert keeps the same id in every plan (so a later alert never takes the id of a notification
//    still showing), ids are unique within a plan, and each is a whole number from 1 to 2147483647.
// 2. Notification permission after a restore: when saved items have reminders and permission is still 'prompt',
//    the app asks once when it starts. Settings shows "Notifications are off" with "Ask again" for 'prompt' too.
// 3. Notifications not allowed: the phone bridge cancels pending alerts and schedules nothing (the plugin would
//    ask again by itself); the app does not ask again on resume after a refusal, and the home screen says
//    "Notifications are off" with a pointer to Settings instead of "Reminders could not be updated".
// 4. The release build keeps the notification icon drawable when resources are shrunk.
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/ui/App';
import { openStore, type Store } from '../src/storage/store';
import { createItem, type Entry, type Item } from '../src/domain/items';
import { plannedAlerts, type PlannedAlert } from '../src/domain/reminders';
import type { Native, Permission } from '../src/native/native';

const ln = { display: 'granted', pending: [] as { id: number }[], calls: [] as string[] };
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    getPending: vi.fn(async () => { ln.calls.push('getPending'); return { notifications: ln.pending }; }),
    cancel: vi.fn(async () => { ln.calls.push('cancel'); }),
    schedule: vi.fn(async () => { ln.calls.push('schedule'); return { notifications: [] }; }),
    checkPermissions: vi.fn(async () => ({ display: ln.display })),
    requestPermissions: vi.fn(async () => { ln.calls.push('requestPermissions'); return { display: ln.display }; }),
    checkExactNotificationSetting: vi.fn(async () => ({ exact_alarm: 'granted' })),
    changeExactNotificationSetting: vi.fn(async () => ({ exact_alarm: 'granted' })),
  },
}));
vi.mock('@capacitor/app', () => ({
  App: { addListener: vi.fn(async () => ({ remove: async () => {} })), exitApp: vi.fn(async () => {}) },
}));
const { capacitorNative } = await import('../src/native/capacitor');

const NY = 'America/New_York';
function credit(name: string, extra: Partial<Item> = {}): Item {
  return createItem({
    kind: 'credit', name, start: 10000,
    schedule: { type: 'fixed', every: 1, unit: 'months', anchor: '2000-01-01' },
    reminders: [14, 3], ...extra,
  });
}
const key = (a: PlannedAlert) => `${a.itemId}|${a.date}|${a.daysBefore}`;

describe('finding 1 — alert ids stay the same from plan to plan', () => {
  const list = Array.from({ length: 49 }, (_, i) => ({ item: credit(`Credit ${i}`, { reminders: [1, 3, 7] }), entries: [] as Entry[] }));
  const opts = (now: number) => ({ now, alertTime: '09:00', timeZone: NY, limit: Infinity });

  it('an alert keeps its id after earlier alerts have passed', () => {
    const before = plannedAlerts(list, opts(Date.UTC(2027, 2, 1, 13)));
    const after = plannedAlerts(list, opts(Date.UTC(2027, 2, 30, 13)));
    const ids = new Map(before.map((a) => [key(a), a.id]));
    const shared = after.filter((a) => ids.has(key(a)));
    expect(shared.length).toBeGreaterThan(100);
    for (const a of shared) expect(a.id, key(a)).toBe(ids.get(key(a)));
    // The first alert of the later plan does not take id 1 just because it is now first.
    expect(after[0].id).toBe(ids.get(key(after[0])));
  });

  it('ids are unique whole numbers from 1 to 2147483647', () => {
    const alerts = plannedAlerts(list, opts(Date.UTC(2027, 2, 1, 13)));
    expect(alerts.length).toBeGreaterThan(1000);
    expect(new Set(alerts.map((a) => a.id)).size).toBe(alerts.length);
    for (const a of alerts) {
      expect(Number.isInteger(a.id)).toBe(true);
      expect(a.id).toBeGreaterThanOrEqual(1);
      expect(a.id).toBeLessThanOrEqual(2147483647);
    }
  });
});

describe('finding 3 — the phone bridge without notification permission', () => {
  beforeEach(() => { ln.calls.length = 0; ln.pending = [{ id: 5 }]; });

  it.each(['denied', 'prompt', 'prompt-with-rationale'])('with permission %s it cancels pending alerts and schedules nothing', async (display) => {
    ln.display = display;
    const alert: PlannedAlert = { id: 7, at: Date.UTC(2027, 2, 31, 13), title: '⚠️ X due', body: 'Tomorrow (2027-04-01)', itemId: 'x', date: '2027-04-01', daysBefore: 1 };
    await capacitorNative().replaceAlerts([alert]);
    expect(ln.calls).toContain('cancel');
    expect(ln.calls).not.toContain('schedule');
    expect(ln.calls).not.toContain('requestPermissions');
  });

  it('with permission granted it schedules', async () => {
    ln.display = 'granted';
    const alert: PlannedAlert = { id: 7, at: Date.UTC(2027, 2, 31, 13), title: '⚠️ X due', body: 'Tomorrow (2027-04-01)', itemId: 'x', date: '2027-04-01', daysBefore: 1 };
    await capacitorNative().replaceAlerts([alert]);
    expect(ln.calls).toContain('schedule');
  });
});

// --- App behaviour with a fake phone ---------------------------------------------------------------
let store: Store;
let n = 0;
interface Fake { native: Native; perm: Permission; grantOnRequest?: Permission; requests: number; resume?: () => void }
function fakeNative(perm: Permission, grantOnRequest?: Permission): Fake {
  const f: Fake = { perm, grantOnRequest, requests: 0 } as Fake;
  f.native = {
    async replaceAlerts() {},
    async notificationPermission() { return f.perm; },
    async requestNotificationPermission() { f.requests++; if (f.grantOnRequest) f.perm = f.grantOnRequest; return f.perm; },
    async exactAlarms() { return 'granted'; },
    async openExactAlarmSetting() {},
    onBackButton() { return () => {}; },
    onResume(handler) { f.resume = handler; return () => {}; },
    exitApp() {},
  };
  return f;
}
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 2, 1, 8));
  store = await openStore(`lostcoin-round1-${Date.now()}-${n++}`);
});
afterEach(() => { store.close(); vi.useRealTimers(); });

describe('finding 2 — asking for permission after a restore', () => {
  it('asks once at start when saved items have reminders and permission is still "prompt"', async () => {
    await store.saveItem(credit('Amex dining'));
    const f = fakeNative('prompt', 'granted');
    render(<App store={store} native={f.native} />);
    await waitFor(() => expect(f.requests).toBe(1));
  });

  it('does not ask at start when no item has reminders', async () => {
    await store.saveItem(credit('Amex dining', { reminders: undefined }));
    const f = fakeNative('prompt', 'granted');
    render(<App store={store} native={f.native} />);
    await screen.findByRole('button', { name: /Amex dining/ });
    await new Promise((r) => setTimeout(r, 50));
    expect(f.requests).toBe(0);
  });

  it('Settings shows "Notifications are off" and "Ask again" while permission is "prompt"', async () => {
    const f = fakeNative('prompt');
    const user = userEvent.setup();
    render(<App store={store} native={f.native} />);
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    expect(await screen.findByText(/Notifications are off/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ask again' })).toBeInTheDocument();
  });
});

describe('finding 3 — after a refusal', () => {
  it('does not ask again when the app comes back to the front', async () => {
    await store.saveItem(credit('Amex dining'));
    const f = fakeNative('prompt', 'denied');
    render(<App store={store} native={f.native} />);
    await waitFor(() => expect(f.requests).toBe(1));
    f.resume!();
    await new Promise((r) => setTimeout(r, 50));
    f.resume!();
    await new Promise((r) => setTimeout(r, 50));
    expect(f.requests).toBe(1);
  });

  it('home says notifications are off and points to Settings, with no "could not be updated" error', async () => {
    await store.saveItem(credit('Amex dining'));
    const f = fakeNative('denied');
    render(<App store={store} native={f.native} />);
    await screen.findByRole('button', { name: /Amex dining/ });
    expect(await screen.findByText(/Notifications are off.*Settings/)).toBeInTheDocument();
    expect(screen.queryByText(/could not be updated/)).not.toBeInTheDocument();
  });

  it('home shows no notification warning when no item has reminders', async () => {
    await store.saveItem(credit('Amex dining', { reminders: undefined }));
    const f = fakeNative('denied');
    render(<App store={store} native={f.native} />);
    await screen.findByRole('button', { name: /Amex dining/ });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(/Notifications are off/)).not.toBeInTheDocument();
  });
});

describe('finding 4 — the notification icon survives resource shrinking', () => {
  it('keeps drawable/ic_stat_coin when shrinkResources is on', () => {
    const android = resolve(__dirname, '..', 'android', 'app');
    const gradle = readFileSync(join(android, 'build.gradle'), 'utf8');
    if (!/shrinkResources\s+true/.test(gradle)) return;
    const keep = join(android, 'src', 'main', 'res', 'raw', 'keep.xml');
    expect(existsSync(keep)).toBe(true);
    expect(readFileSync(keep, 'utf8')).toMatch(/tools:keep="[^"]*@drawable\/ic_stat_coin/);
  });
});
