import type { Settings, Store } from '../storage/store';

/** The saved Google access is missing or has run out. */
export const accessExpired = (s: Settings) => !s.accessToken || !s.accessExpiresAt || s.accessExpiresAt <= Date.now();

const pendingKey = 'lostcoin-google-pending';
export const silentFailedKey = 'lostcoin-google-silent-failed';

export function redirectUri(href = location.href): string {
  const url = new URL('./', href);
  url.search = '';
  url.hash = '';
  return url.href;
}

export async function startConnect(store: Store, navigate: (url: string) => void, { silent = false } = {}) {
  const { googleClientId } = await store.getSettings();
  if (!googleClientId) return;
  const state = Array.from(crypto.getRandomValues(new Uint8Array(24)), n => n.toString(16).padStart(2, '0')).join('');
  sessionStorage.setItem(pendingKey, JSON.stringify({ state, silent }));
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: googleClientId, redirect_uri: redirectUri(), response_type: 'token',
    scope: 'https://www.googleapis.com/auth/calendar.app.created', state,
    ...(silent ? { prompt: 'none' } : {}),
  }).toString();
  navigate(url.href);
}

export async function finishConnect(store: Store, hash: string): Promise<'none' | 'refused' | 'reconnect' | 'connected'> {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  if (!params.has('access_token') && !params.has('error')) return 'none';
  let pending: { state: string; silent: boolean } | undefined;
  try { pending = JSON.parse(sessionStorage.getItem(pendingKey) ?? 'null'); } catch { /* Invalid pending reply is refused. */ }
  sessionStorage.removeItem(pendingKey);
  if (!pending || params.get('state') !== pending.state) return 'refused';
  const token = params.get('access_token');
  if (token) {
    await store.saveSettings({ connected: true, accessToken: token, accessExpiresAt: Date.now() + Math.max(0, Number(params.get('expires_in')) || 0) * 1000 });
    sessionStorage.removeItem(silentFailedKey);
    return 'connected';
  }
  if (pending.silent) sessionStorage.setItem(silentFailedKey, 'true');
  return 'reconnect';
}
