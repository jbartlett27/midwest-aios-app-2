// THE SIGNED-IN SESSION >> what every read, save and /api call carries (Dec 23 2026).
//
// Signing in (password, Face ID, Touch ID, or a linked Google/Apple account) gives this tab a 30 day Midwest session, kept
// with the signed-in user as before. The sign-in service (supabase/functions/mw-auth) turns it into a one hour database login
// that says who is asking, and this file keeps that login fresh. The key that ships inside this page opens nothing by itself.
//
//   authFetch(url, init)   fetch, as the signed-in person. Asks once more with a new login when the old one has ended.
//   authCall(op, body)     one call to the sign-in service. Always answers { http, ok, ... }, never throws.
//   SIGNED_OUT             the window event when the session is over: the app goes to the sign-in screen and says so.
export const SB = 'https://kogjthgceejpzxnekprr.supabase.co';
export const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtvZ2p0aGdjZWVqcHp4bmVrcHJyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzMyODgyODUsImV4cCI6MjA4ODg2NDI4NX0.W0bhVfPNjCPYKzs6KpIeYaXk5epKRbLmDzgSN8NEjHo';
export const SIGNED_OUT = 'mw-signed-out';
const USER_KEY = 'mw_user', LOGIN_KEY = 'mw_login';
const EARLY_MS = 3 * 60 * 1000;   // renew this long before the end

const store = {
  get: (k) => { try { return JSON.parse(sessionStorage.getItem(k) || 'null'); } catch (e) { return null; } },
  set: (k, v) => { try { if (v == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) { } },
};
// The person signed in on this tab. A tab from before sessions existed cannot prove who it is, so it signs in again.
export function savedUser() {
  const u = store.get(USER_KEY);
  if (!u || typeof u !== 'object' || typeof u.session !== 'string' || !u.session) { store.set(USER_KEY, null); return null; }
  if ('password' in u) { delete u.password; store.set(USER_KEY, u); }
  return u;
}
export const sessionToken = () => { const u = store.get(USER_KEY); return u && typeof u.session === 'string' ? u.session : ''; };

export async function authCall(op, body) {
  try {
    const r = await fetch(SB + '/functions/v1/mw-auth', { method: 'POST', headers: { apikey: ANON, Authorization: 'Bearer ' + ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ ...(body || {}), op }) });
    const d = await r.json().catch(() => null);
    return d && typeof d === 'object' ? { ...d, http: r.status, ok: r.ok && d.ok === true } : { ok: false, http: r.status, error: 'Sign-in could not finish just now. Try again.' };
  } catch (e) { return { ok: false, http: 0, error: 'You look offline. Try again when you are connected.' }; }
}

// How long a login lasts is read from the login itself and counted on this computer's own clock, so a clock that is
// wrong does not matter.
let login = null, renewing = null;
// When the sign-in service cannot answer (it is down or slow), every open tab would otherwise ask again at once and keep
// asking, which only adds to the load. So after a failed renewal this tab waits a little before asking again: 5 seconds,
// then 10, 20, and at most 30. A renewal that works, a new sign-in, or signing out ends the wait (Dec 31 2026).
const PAUSE_FIRST = 5000, PAUSE_MOST = 30000;
let pause = { until: 0, ms: 0, error: '' };
const lifeOf = (jwt) => { try { const p = JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); return Math.max(0, (p.exp - p.iat) * 1000); } catch (e) { return 0; } };
const listeners = new Set();
export const onLogin = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
function keep(jwt, session) {
  pause = { until: 0, ms: 0, error: '' };
  login = { jwt, session, until: Date.now() + lifeOf(jwt) }; store.set(LOGIN_KEY, login);
  listeners.forEach((fn) => { try { fn(jwt); } catch (e) { } });
}
// A finished sign-in: remember the person and their login on this tab. Gives back the user.
export function openSession(answer) {
  const u = answer.user; store.set(USER_KEY, u); keep(answer.token.access_token, u.session); return u;
}
export function closeSession() {
  const session = sessionToken(); login = null; renewing = null; pause = { until: 0, ms: 0, error: '' }; store.set(USER_KEY, null); store.set(LOGIN_KEY, null);
  if (session) authCall('signout', { session });
}
export async function freshLogin(force) {
  const session = sessionToken(); if (!session) throw new Error('not signed in');
  if (!login) login = store.get(LOGIN_KEY);
  if (!force && login && login.session === session && login.until - EARLY_MS > Date.now()) return login.jwt;
  if (!renewing && pause.until > Date.now()) throw new Error(pause.error);
  if (!renewing) {
    const mine = (async () => {
      const a = await authCall('session', { session });
      if (sessionToken() !== session) throw new Error('signed out');
      if (a.ok && a.token) { keep(a.token.access_token, session); return a.token.access_token; }
      if (a.http === 401 && a.code === 'signin') { closeSession(); window.dispatchEvent(new Event(SIGNED_OUT)); }
      else { const ms = Math.min(pause.ms ? pause.ms * 2 : PAUSE_FIRST, PAUSE_MOST); pause = { until: Date.now() + ms, ms, error: a.error || 'Sign-in could not finish just now. Try again.' }; }
      throw new Error(a.error || 'sign-in');
    })();
    renewing = mine; const done = () => { if (renewing === mine) renewing = null; }; mine.then(done, done);
  }
  return renewing;
}

const toDatabase = (url) => String(url).startsWith(SB + '/');
export async function authFetch(url, init = {}) {
  const send = (jwt) => fetch(url, { ...init, headers: { ...(init.headers || {}), ...(toDatabase(url) ? { apikey: ANON } : {}), Authorization: 'Bearer ' + jwt } });
  const r = await send(await freshLogin());
  // 401 from the database, or from one of our own doors saying so, means nothing was done: safe to ask again. Any other
  // 401 (an outside service passed through) is that service's answer.
  if (r.status !== 401 || !(toDatabase(url) || (r.headers && r.headers.get && r.headers.get('x-mw-signin') === '1'))) return r;
  return send(await freshLogin(true));
}
