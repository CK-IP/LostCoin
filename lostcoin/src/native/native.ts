import type { PlannedAlert } from '../domain/reminders';

export type Permission = 'granted' | 'denied' | 'prompt';

export interface Native {
  replaceAlerts(alerts: PlannedAlert[]): Promise<void>;
  notificationPermission(): Promise<Permission>;
  requestNotificationPermission(): Promise<Permission>;
  exactAlarms(): Promise<'granted' | 'denied'>;
  openExactAlarmSetting(): Promise<void>;
  onBackButton(handler: () => void): () => void;
  onResume(handler: () => void): () => void;
  exitApp(): void;
}
