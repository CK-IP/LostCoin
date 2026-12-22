import { App } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { ExactAlarm, Native, Permission } from './native';

const permission = (state: string): Permission =>
  state === 'granted' || state === 'denied' ? state : 'prompt';

const exactAlarms = async (): Promise<ExactAlarm> =>
  (await LocalNotifications.checkExactNotificationSetting()).exact_alarm === 'granted' ? 'granted' : 'denied';

function listen(event: 'backButton' | 'resume', handler: () => void) {
  const listener = App.addListener(event as 'resume', handler);
  return () => { void listener.then((handle) => handle.remove()); };
}

export function capacitorNative(): Native {
  return {
    async replaceAlerts(alerts) {
      const pending = await LocalNotifications.getPending();
      if (pending.notifications.length) await LocalNotifications.cancel(pending);
      if (!alerts.length || (await LocalNotifications.checkPermissions()).display !== 'granted') return;
      const exact = await exactAlarms() === 'granted';
      await LocalNotifications.schedule({
        notifications: alerts.map(({ id, title, body, at }) => ({
          id, title, body,
          schedule: { at: new Date(at), allowWhileIdle: true },
          isExactNotification: exact,
        })),
      });
    },
    async notificationPermission() {
      return permission((await LocalNotifications.checkPermissions()).display);
    },
    async requestNotificationPermission() {
      return permission((await LocalNotifications.requestPermissions()).display);
    },
    exactAlarms,
    async openExactAlarmSetting() {
      await LocalNotifications.changeExactNotificationSetting();
    },
    onBackButton: (handler) => listen('backButton', handler),
    onResume: (handler) => listen('resume', handler),
    exitApp() { void App.exitApp(); },
  };
}
