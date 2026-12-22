// A strict stand-in for Google's sign-in revoke address and the Calendar API, used by issue #4's tests.
// It refuses what Google refuses: bad event ids, a reused event id (also a cancelled one), alerts outside
// 0–40320 minutes or more than 5, a missing or wrong access token, and — because the app's access
// (calendar.app.created) does not allow them — any calendar-list call or any request naming "primary".
type Json = Record<string, any>;
export interface FakeEvent extends Json {
  id: string;
  status: 'confirmed' | 'cancelled';
  summary?: string;
  start?: { date?: string };
  end?: { date?: string };
  reminders?: { useDefault: boolean; overrides?: { method: string; minutes: number }[] };
}
interface FakeCalendar {
  summary: string;
  timeZone: string;
  events: Map<string, FakeEvent>;
}
export interface FakeRequest {
  method: string;
  url: string;
  body: any;
}

const API = 'https://www.googleapis.com/calendar/v3';
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const empty = (status = 204) => new Response(null, { status });
const WRITE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export class FakeGoogle {
  calendars = new Map<string, FakeCalendar>();
  requests: FakeRequest[] = [];
  forbidden: string[] = []; // requests the app must never make
  revoked: string[] = [];
  token = 'good';
  offline = false;
  loseNextInsertResponse = false;
  pageSize = 2;
  private created = 0;

  addCalendar(id: string, timeZone = 'UTC', summary = 'LostCoin') {
    this.calendars.set(id, { summary, timeZone, events: new Map() });
  }

  /** Events the person would see in Google Calendar (not cancelled), sorted by date. */
  events(calendarId: string): FakeEvent[] {
    const calendar = this.calendars.get(calendarId);
    if (!calendar) return [];
    return [...calendar.events.values()]
      .filter((e) => e.status !== 'cancelled')
      .sort((a, b) => (a.start?.date ?? '').localeCompare(b.start?.date ?? ''));
  }

  writesSince(index: number): FakeRequest[] {
    return this.requests.slice(index).filter((r) => WRITE.has(r.method) && !r.url.includes('oauth2.googleapis.com'));
  }

  fetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const request = input instanceof Request ? input : undefined;
    const url = new URL(request ? request.url : String(input));
    const method = (init.method ?? request?.method ?? 'GET').toUpperCase();
    const rawBody = init.body ?? (request ? await request.clone().text() : undefined);
    let body: any = rawBody;
    if (typeof rawBody === 'string') {
      try {
        body = JSON.parse(rawBody);
      } catch {
        body = rawBody;
      }
    }
    this.requests.push({ method, url: url.href, body });
    if (this.offline) throw new TypeError('Failed to fetch');

    if (url.origin === 'https://oauth2.googleapis.com' && url.pathname === '/revoke') {
      const form = rawBody instanceof URLSearchParams ? rawBody : new URLSearchParams(typeof rawBody === 'string' ? rawBody : '');
      const token = form.get('token') ?? url.searchParams.get('token');
      if (method !== 'POST' || !token) return json(400, { error: 'invalid_request' });
      this.revoked.push(token);
      return json(200, {});
    }
    if (url.origin !== 'https://www.googleapis.com' || !url.pathname.startsWith('/calendar/v3/')) {
      this.forbidden.push(`${method} ${url.href} (unexpected address)`);
      return json(404, {});
    }
    if (/calendarList|\/primary(\/|$)/i.test(url.pathname)) {
      this.forbidden.push(`${method} ${url.href}`);
      return json(403, { error: { code: 403, message: 'Insufficient Permission' } });
    }
    const headers = new Headers(init.headers ?? request?.headers);
    if (headers.get('authorization') !== `Bearer ${this.token}`) {
      return json(401, { error: { code: 401, message: 'Invalid Credentials' } });
    }

    const parts = url.pathname.slice('/calendar/v3/'.length).split('/').map(decodeURIComponent);
    if (parts[0] !== 'calendars') return json(404, {});
    if (parts.length === 1 && method === 'POST') {
      if (!body?.summary) return json(400, { error: { message: 'Missing summary' } });
      const id = `fake${++this.created}@group.calendar.google.com`;
      this.addCalendar(id, body.timeZone ?? 'UTC', body.summary);
      return json(200, { id, summary: body.summary, timeZone: body.timeZone ?? 'UTC' });
    }
    const calendarId = parts[1];
    const calendar = this.calendars.get(calendarId);
    if (parts.length === 2) {
      if (!calendar) return json(404, { error: { code: 404, message: 'Not Found' } });
      if (method === 'GET') return json(200, { id: calendarId, summary: calendar.summary, timeZone: calendar.timeZone });
      if (method === 'DELETE') {
        this.calendars.delete(calendarId);
        return empty();
      }
      return json(405, {});
    }
    if (parts[2] !== 'events' || !calendar) return json(404, { error: { code: 404, message: 'Not Found' } });

    if (parts.length === 3 && method === 'GET') {
      const showDeleted = url.searchParams.get('showDeleted') === 'true';
      const all = [...calendar.events.values()].filter((e) => showDeleted || e.status !== 'cancelled');
      const offset = Number(url.searchParams.get('pageToken') ?? 0);
      const items = all.slice(offset, offset + this.pageSize);
      const next = offset + this.pageSize < all.length ? String(offset + this.pageSize) : undefined;
      return json(200, { items, ...(next ? { nextPageToken: next } : {}) });
    }
    if (parts.length === 3 && method === 'POST') {
      const problem = this.invalid(body);
      if (problem) return json(400, { error: { code: 400, message: problem } });
      if (!/^[0-9a-v]{5,1024}$/.test(body.id ?? '')) return json(400, { error: { code: 400, message: 'Invalid resource id value.' } });
      if (calendar.events.has(body.id)) return json(409, { error: { code: 409, message: 'The requested identifier already exists.' } });
      calendar.events.set(body.id, { ...body, status: 'confirmed' });
      if (this.loseNextInsertResponse) {
        this.loseNextInsertResponse = false;
        throw new TypeError('Failed to fetch'); // Google saved it, but the reply never arrived
      }
      return json(200, calendar.events.get(body.id));
    }
    const eventId = parts[3];
    const existing = calendar.events.get(eventId);
    if (parts.length === 4 && (method === 'PUT' || method === 'PATCH')) {
      if (!existing) return json(404, { error: { code: 404, message: 'Not Found' } });
      const next = method === 'PUT' ? { ...body } : { ...existing, ...body };
      const problem = this.invalid(next);
      if (problem) return json(400, { error: { code: 400, message: problem } });
      // Like Google, a cancelled event stays cancelled unless the update says otherwise.
      const updated: FakeEvent = { ...next, id: eventId, status: body?.status ?? existing.status };
      calendar.events.set(eventId, updated);
      return json(200, updated);
    }
    if (parts.length === 4 && method === 'DELETE') {
      if (!existing) return json(404, { error: { code: 404, message: 'Not Found' } });
      if (existing.status === 'cancelled') return json(410, { error: { code: 410, message: 'Resource has been deleted' } });
      existing.status = 'cancelled';
      return empty();
    }
    return json(405, {});
  };

  private invalid(event: Json | undefined): string | null {
    if (!event?.start?.date || !event?.end?.date) return 'All-day events need start.date and end.date';
    const reminders = event.reminders;
    if (reminders && reminders.useDefault === false) {
      const overrides = reminders.overrides ?? [];
      if (overrides.length > 5) return 'Too many reminders';
      for (const o of overrides) {
        if (!Number.isInteger(o.minutes) || o.minutes < 0 || o.minutes > 40320) return 'Invalid reminder minutes';
        if (o.method !== 'popup' && o.method !== 'email') return 'Invalid reminder method';
      }
    }
    return null;
  }
}
