// Acceptance tests for issue #10, milestone 2 — the bridge to the phone (plan criteria 7, 10, 11, 12, 13, 16).
// The Capacitor plugins are replaced with fakes; the real phone is checked on the simulator.
//
// Contract: lostcoin/src/native/capacitor.ts exports capacitorNative(): Native, built on
// @capacitor/local-notifications and @capacitor/app:
// - replaceAlerts(alerts): cancels every pending notification first, then schedules the new ones in one call:
//   { id, title, body, schedule: { at: new Date(at), allowWhileIdle: true } }. With exact alarms not allowed
//   it schedules them as inexact (isExactNotification: false), so Android never opens a settings screen by itself.
//   An empty list schedules nothing; nothing pending cancels nothing.
// - notificationPermission/requestNotificationPermission map 'prompt-with-rationale' to 'prompt'.
// - exactAlarms() reads checkExactNotificationSetting; openExactAlarmSetting() calls changeExactNotificationSetting.
// - onBackButton/onResume listen to App 'backButton'/'resume' and return a function that removes the listener;
//   exitApp() calls App.exitApp().
import type { PlannedAlert } from '../src/domain/reminders';

const calls: string[] = [];
const ln = {
  pending: [] as { id: number }[],
  display: 'granted' as string,
  exact: 'granted' as string,
  scheduled: [] as unknown[],
  cancelled: [] as unknown[],
};
const listeners: Record<string, (() => void) | undefined> = {};

vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    getPending: vi.fn(async () => { calls.push('getPending'); return { notifications: ln.pending }; }),
    cancel: vi.fn(async (options: unknown) => { calls.push('cancel'); ln.cancelled.push(options); }),
    schedule: vi.fn(async (options: unknown) => { calls.push('schedule'); ln.scheduled.push(options); return { notifications: [] }; }),
    checkPermissions: vi.fn(async () => ({ display: ln.display })),
    requestPermissions: vi.fn(async () => { calls.push('requestPermissions'); return { display: ln.display }; }),
    checkExactNotificationSetting: vi.fn(async () => ({ exact_alarm: ln.exact })),
    changeExactNotificationSetting: vi.fn(async () => { calls.push('changeExact'); return { exact_alarm: ln.exact }; }),
  },
}));

vi.mock('@capacitor/app', () => ({
  App: {
    addListener: vi.fn(async (event: string, handler: () => void) => {
      listeners[event] = handler;
      return { remove: async () => { calls.push(`remove:${event}`); listeners[event] = undefined; } };
    }),
    exitApp: vi.fn(async () => { calls.push('exitApp'); }),
  },
}));

const { capacitorNative } = await import('../src/native/capacitor');

const alert = (id: number, at: number): PlannedAlert => ({
  id, at, title: `⚠️ Item ${id} due`, body: 'Tomorrow (2027-04-01)', itemId: `item-${id}`, date: '2027-04-01', daysBefore: 1,
});

beforeEach(() => {
  calls.length = 0;
  ln.pending = [];
  ln.display = 'granted';
  ln.exact = 'granted';
  ln.scheduled = [];
  ln.cancelled = [];
});

describe('replacing pending alerts', () => {
  it('cancels every pending notification, then schedules the new set as exact, idle-proof alarms', async () => {
    ln.pending = [{ id: 1 }, { id: 2 }, { id: 7 }];
    const at = Date.UTC(2027, 2, 31, 13);
    await capacitorNative().replaceAlerts([alert(1, at), alert(2, at + 60_000)]);
    expect(calls.indexOf('cancel')).toBeGreaterThan(-1);
    expect(calls.indexOf('cancel')).toBeLessThan(calls.indexOf('schedule'));
    expect(ln.cancelled).toEqual([{ notifications: [{ id: 1 }, { id: 2 }, { id: 7 }] }]);
    expect(ln.scheduled).toHaveLength(1);
    const [{ notifications }] = ln.scheduled as { notifications: Record<string, unknown>[] }[];
    expect(notifications).toHaveLength(2);
    expect(notifications[0]).toMatchObject({ id: 1, title: '⚠️ Item 1 due', body: 'Tomorrow (2027-04-01)' });
    const schedule = notifications[0].schedule as { at: Date; allowWhileIdle: boolean };
    expect(schedule.at).toBeInstanceOf(Date);
    expect(schedule.at.getTime()).toBe(at);
    expect(schedule.allowWhileIdle).toBe(true);
    expect(notifications[0].isExactNotification).not.toBe(false);
  });

  it('without exact alarms schedules inexact alerts instead of opening a settings screen', async () => {
    ln.exact = 'denied';
    await capacitorNative().replaceAlerts([alert(1, Date.UTC(2027, 2, 31, 13))]);
    const [{ notifications }] = ln.scheduled as { notifications: Record<string, unknown>[] }[];
    expect(notifications[0].isExactNotification).toBe(false);
    expect(calls).not.toContain('changeExact');
  });

  it('an empty set only cancels; nothing pending cancels nothing', async () => {
    ln.pending = [{ id: 3 }];
    await capacitorNative().replaceAlerts([]);
    expect(calls).toContain('cancel');
    expect(calls).not.toContain('schedule');

    calls.length = 0;
    ln.pending = [];
    await capacitorNative().replaceAlerts([alert(1, Date.UTC(2027, 2, 31, 13))]);
    expect(calls).not.toContain('cancel');
    expect(calls).toContain('schedule');
  });
});

describe('permissions', () => {
  it('maps the plugin states to granted, denied or prompt', async () => {
    const native = capacitorNative();
    ln.display = 'prompt-with-rationale';
    expect(await native.notificationPermission()).toBe('prompt');
    ln.display = 'denied';
    expect(await native.notificationPermission()).toBe('denied');
    ln.display = 'granted';
    expect(await native.requestNotificationPermission()).toBe('granted');
    expect(calls).toContain('requestPermissions');
  });

  it('reads and opens the exact alarm setting', async () => {
    const native = capacitorNative();
    ln.exact = 'denied';
    expect(await native.exactAlarms()).toBe('denied');
    ln.exact = 'granted';
    expect(await native.exactAlarms()).toBe('granted');
    await native.openExactAlarmSetting();
    expect(calls).toContain('changeExact');
  });
});

describe('Back button, coming back to the front, and leaving', () => {
  it('listens and stops listening', async () => {
    const native = capacitorNative();
    const back = vi.fn();
    const resume = vi.fn();
    const stopBack = native.onBackButton(back);
    const stopResume = native.onResume(resume);
    await vi.waitFor(() => expect(listeners.backButton).toBeTypeOf('function'));
    await vi.waitFor(() => expect(listeners.resume).toBeTypeOf('function'));
    listeners.backButton!();
    listeners.resume!();
    expect(back).toHaveBeenCalledTimes(1);
    expect(resume).toHaveBeenCalledTimes(1);
    stopBack();
    stopResume();
    await vi.waitFor(() => expect(calls).toEqual(expect.arrayContaining(['remove:backButton', 'remove:resume'])));
  });

  it('leaves the app', async () => {
    capacitorNative().exitApp();
    await vi.waitFor(() => expect(calls).toContain('exitApp'));
  });
});
