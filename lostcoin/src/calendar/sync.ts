import { plannedEvents } from '../domain/calendar';
import { Temporal, today } from '../domain/items';
import type { Store } from '../storage/store';
import { accessExpired, disconnectKey, startConnect } from './google';

const API = 'https://www.googleapis.com/calendar/v3';
export type SyncStatus = 'synced' | 'offline' | 'reconnect' | 'blocked' | 'not-connected';
interface CalendarEvent {
  id: string;
  summary: string;
  start: { date: string };
  end: { date: string };
  reminders: { useDefault: boolean; overrides?: { method: string; minutes: number }[] };
}
class Stopped extends Error {
  constructor(public status: SyncStatus) { super(status); }
}

async function reconcile(store: Store): Promise<SyncStatus> {
  const settings = await store.getSettings();
  if (!settings.connected) return 'not-connected';
  if (accessExpired(settings)) return typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'reconnect';
  const token = settings.accessToken!;
  // Stop when the device was disconnected, or got new access, while this sync ran.
  async function assertStillConnected() {
    const current = await store.getSettings();
    if (!current.connected || current.accessToken !== token) throw new Stopped('not-connected');
  }
  async function request(path: string, method = 'GET', body?: unknown) {
    if (method !== 'GET') await assertStillConnected();
    const response = await fetch(API + path, {
      method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (response.status === 401) {
      if ((await store.getSettings()).accessToken === token) await store.saveSettings({ accessToken: undefined, accessExpiresAt: undefined });
      throw new Stopped('reconnect');
    }
    if (response.status === 403) throw new Stopped('blocked');
    return response;
  }
  async function checked(path: string, method: string, body?: unknown, allowed: number[] = []) {
    const response = await request(path, method, body);
    if (!response.ok && !allowed.includes(response.status)) throw new Stopped('offline');
    return response;
  }
  try {
    let calendarId = settings.calendarId;
    let timeZone = settings.calendarTimeZone;
    // A saved calendar that is gone (404 on its events) is made again, once.
    let existing: CalendarEvent[] = [];
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!calendarId) {
        timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const response = await checked('/calendars', 'POST', { summary: 'LostCoin', timeZone });
        const calendar = await response.json();
        calendarId = calendar.id as string;
        timeZone = calendar.timeZone ?? timeZone;
        // Keep the calendar just made as long as the device is still connected (the access may have been renewed).
        if (!(await store.getSettings()).connected) throw new Stopped('not-connected');
        await store.saveSettings({ calendarId, calendarTimeZone: timeZone });
      }
      existing = [];
      let pageToken: string | undefined;
      do {
        const query = new URLSearchParams({ showDeleted: 'false', ...(pageToken ? { pageToken } : {}) });
        const response = await checked(`/calendars/${encodeURIComponent(calendarId)}/events?${query}`, 'GET', undefined, [404]);
        if (response.status === 404) { calendarId = undefined; break; }
        const page = await response.json();
        timeZone = page.timeZone ?? timeZone;
        existing.push(...(page.items ?? []));
        pageToken = page.nextPageToken;
      } while (pageToken);
      if (calendarId) break;
    }
    if (!calendarId) return 'offline';
    const current = await store.getSettings();
    if (!current.connected) return 'not-connected';
    const [items, entries] = await Promise.all([store.listItems(), store.listAllEntries()]);
    const logs = new Map<string, typeof entries>();
    for (const entry of entries) logs.set(entry.itemId, [...(logs.get(entry.itemId) ?? []), entry]);
    const desired = items.flatMap(item => plannedEvents(item, logs.get(item.id) ?? [], {
      today: today(), alertTime: current.alertTime, timeZone: timeZone ?? 'UTC',
    })).map(event => ({
      id: event.id, summary: event.summary, description: 'Added by LostCoin; changes here are replaced.',
      start: { date: event.date }, end: { date: Temporal.PlainDate.from(event.date).add({ days: 1 }).toString() },
      reminders: { useDefault: false, overrides: event.reminderMinutes.map(minutes => ({ method: 'popup', minutes })) },
    }));
    const base = `/calendars/${encodeURIComponent(calendarId)}/events`;
    const byId = new Map(existing.map(event => [event.id, event]));
    const comparable = (event: CalendarEvent) => JSON.stringify([
      event.summary, event.start?.date, event.end?.date, event.reminders?.useDefault,
      (event.reminders?.overrides ?? []).map(o => `${o.method}:${o.minutes}`).sort(),
    ]);
    for (const event of desired) {
      const prior = byId.get(event.id);
      if (!prior) {
        const response = await checked(base, 'POST', event, [409]);
        if (response.status === 409) await checked(`${base}/${event.id}`, 'PUT', { ...event, status: 'confirmed' });
      } else if (comparable(prior) !== comparable(event)) {
        await checked(`${base}/${event.id}`, 'PUT', { ...event, status: 'confirmed' });
      }
      byId.delete(event.id);
    }
    for (const event of byId.values()) if (event.id.startsWith('lc')) await checked(`${base}/${encodeURIComponent(event.id)}`, 'DELETE', undefined, [404, 410]);
    return 'synced';
  } catch (error) {
    return error instanceof Stopped ? error.status : 'offline';
  }
}

let chain: Promise<unknown> = Promise.resolve();
const queued = new WeakMap<Store, { again: boolean; promise: Promise<SyncStatus> }>();
export function syncCalendar(store: Store): Promise<SyncStatus> {
  const pending = queued.get(store);
  if (pending) {
    pending.again = true;
    return pending.promise;
  }
  const run = () => typeof navigator !== 'undefined' && navigator.locks?.request
    ? navigator.locks.request('lostcoin-calendar-sync', () => reconcile(store))
    : reconcile(store);
  const job = { again: false, promise: Promise.resolve<SyncStatus>('not-connected') };
  const drain = async () => {
    let status: SyncStatus;
    do {
      job.again = false;
      status = await run();
    } while (job.again);
    return status;
  };
  job.promise = chain.then(drain, drain).finally(() => queued.delete(store));
  queued.set(store, job);
  chain = job.promise.catch(() => {});
  return job.promise;
}

async function deleteCalendarAndRevoke(accessToken: string | undefined, calendarId: string | undefined) {
  let calendarDeleted = false;
  if (accessToken && calendarId) {
    try {
      const response = await fetch(`${API}/calendars/${encodeURIComponent(calendarId)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${accessToken}` } });
      calendarDeleted = response.ok || response.status === 404;
    } catch { /* Local disconnect succeeds even offline. */ }
  }
  if (accessToken) {
    try {
      await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: accessToken }).toString() });
    } catch { /* Revocation is best effort. */ }
  }
  return calendarDeleted;
}

export async function disconnectGoogle(store: Store, navigate: (url: string) => void = url => location.assign(url)): Promise<{ calendarDeleted: boolean; redirected?: boolean }> {
  const settings = await store.getSettings();
  const { accessToken, calendarId } = settings;
  if (calendarId && settings.googleClientId && accessExpired(settings)) {
    // No usable access: stop syncing now, keep the calendar id, and get access from Google to delete it.
    await store.saveSettings({ connected: false, accessToken: undefined, accessExpiresAt: undefined });
    sessionStorage.setItem(disconnectKey, JSON.stringify({ calendarId }));
    await startConnect(store, navigate);
    return { calendarDeleted: false, redirected: true };
  }
  await store.saveSettings({ connected: false, accessToken: undefined, accessExpiresAt: undefined, calendarId: undefined, calendarTimeZone: undefined });
  return { calendarDeleted: await deleteCalendarAndRevoke(accessToken, calendarId) };
}

/** After Google returns access for a pending disconnect: delete the calendar, revoke, clear everything. */
export async function finishDisconnect(store: Store): Promise<{ calendarDeleted: boolean }> {
  let calendarId: string | undefined;
  try { calendarId = JSON.parse(sessionStorage.getItem(disconnectKey) ?? 'null')?.calendarId; } catch { /* Nothing to delete. */ }
  sessionStorage.removeItem(disconnectKey);
  const { accessToken } = await store.getSettings();
  await store.saveSettings({ connected: false, accessToken: undefined, accessExpiresAt: undefined, calendarId: undefined, calendarTimeZone: undefined });
  return { calendarDeleted: await deleteCalendarAndRevoke(accessToken, calendarId) };
}
