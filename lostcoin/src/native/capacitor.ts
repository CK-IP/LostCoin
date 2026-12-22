import { App } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { Native, Permission } from './native';

const permission = (state: string): Permission =>
  state === 'granted' || state === 'denied' ? state : 'prompt';

export function capacitorNative(): Native {
  return {
    async replaceAlerts(alerts) {
      const pending = await LocalNotifications.getPending();
      if (pending.notifications.length) await LocalNotifications.cancel(pending);
      if (!alerts.length) return;
      const { exact_alarm } = await LocalNotifications.checkExactNotificationSetting();
      await LocalNotifications.schedule({
        notifications: alerts.map(({ id, title, body, at }) => ({
          id, title, body,
          schedule: { at: new Date(at), allowWhileIdle: true },
          isExactNotification: exact_alarm === 'granted',
        })),
      });
    },
    async notificationPermission() {
      return permission((await LocalNotifications.checkPermissions()).display);
    },
    async requestNotificationPermission() {
      return permission((await LocalNotifications.requestPermissions()).display);
    },
    async exactAlarms() {
      return (await LocalNotifications.checkExactNotificationSetting()).exact_alarm === 'granted' ? 'granted' : 'denied';
    },
    async openExactAlarmSetting() {
      await LocalNotifications.changeExactNotificationSetting();
    },
    onBackButton(handler) {
      const listener = App.addListener('backButton', handler);
      return () => { void listener.then((handle) => handle.remove()); };
    },
    onResume(handler) {
      const listener = App.addListener('resume', handler);
      return () => { void listener.then((handle) => handle.remove()); };
    },
    exitApp() { void App.exitApp(); },
  };
}
