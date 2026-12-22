import type { Settings, Store } from '../storage/store';

/** The saved Google access is missing or has run out. */
export const accessExpired = (s: Settings) => !s.accessToken || !s.accessExpiresAt || s.accessExpiresAt <= Date.now();

const pendingKey = 'lostcoin-google-pending';
/** Set before a silent renewal is tried; cleared only by a reply that connects. One silent try per session. */
export const silentFailedKey = 'lostcoin-google-silent-failed';
/** Set when Disconnect had to visit Google first; holds the calendar to delete on return. */
export const disconnectKey = 'lostcoin-google-disconnect';

export function redirectUri(href = location.href): string {
  const url = new URL('./', href);
  url.search = '';
  url.hash = '';
  return url.href;
}

export async function startConnect(store: Store, navigate: (url: string) => void, { silent = false } = {}) {
  const { googleClientId, googleAccountEmail } = await store.getSettings();
  const loginHint = googleAccountEmail?.trim();
  if (!googleClientId) return;
  const state = Array.from(crypto.getRandomValues(new Uint8Array(24)), n => n.toString(16).padStart(2, '0')).join('');
  sessionStorage.setItem(pendingKey, JSON.stringify({ state, silent }));
  if (silent) sessionStorage.setItem(silentFailedKey, 'true');
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: googleClientId, redirect_uri: redirectUri(), response_type: 'token',
    scope: 'https://www.googleapis.com/auth/calendar.app.created', state,
    ...(silent ? { prompt: 'none' } : {}),
    ...(loginHint ? { login_hint: loginHint } : {}),
  }).toString();
  navigate(url.href);
}

export type ConnectResult = 'none' | 'refused' | 'reconnect' | 'connected' | 'disconnecting' | 'disconnect-failed';

export async function finishConnect(store: Store, hash: string): Promise<ConnectResult> {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  if (!params.has('access_token') && !params.has('error')) return 'none';
  let pending: { state: string; silent: boolean } | undefined;
  try { pending = JSON.parse(sessionStorage.getItem(pendingKey) ?? 'null'); } catch { /* Invalid pending reply is refused. */ }
  sessionStorage.removeItem(pendingKey);
  const disconnecting = sessionStorage.getItem(disconnectKey) !== null;
  const valid = !!pending && params.get('state') === pending.state;
  const token = valid ? params.get('access_token') : null;
  if (disconnecting) {
    if (!token) {
      sessionStorage.removeItem(disconnectKey);
      await store.saveSettings({ connected: false, accessToken: undefined, accessExpiresAt: undefined, calendarId: undefined, calendarTimeZone: undefined });
      return 'disconnect-failed';
    }
    // Stay disconnected: the access is only for deleting the calendar.
    await store.saveSettings({ connected: false, accessToken: token, accessExpiresAt: Date.now() + expiresIn(params) * 1000 });
    return 'disconnecting';
  }
  if (!valid) return 'refused';
  if (token) {
    await store.saveSettings({ connected: true, accessToken: token, accessExpiresAt: Date.now() + expiresIn(params) * 1000 });
    sessionStorage.removeItem(silentFailedKey);
    return 'connected';
  }
  return 'reconnect';
}

function expiresIn(params: URLSearchParams): number {
  const seconds = Number(params.get('expires_in'));
  return Number.isFinite(seconds) && seconds > 0 ? seconds : 3600;
}
