// WHO IS CALLING >> every /api door that does work for staff asks this first.
//
//   requireStaff(req, res)  the signed-in Midwest person (or this server itself) behind the request's one hour login, or an
//                           answered 401. The database decides (public.mw_me): a removed person or an ended login is out at once.
//   serverKey(req)          this server's own one hour login, for work nobody is signed in for (the public planner, the daily
//                           reminders). Proven by the signed token Vercel gives each production call, so no key is stored.
const SB = 'https://kogjthgceejpzxnekprr.supabase.co';
export const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtvZ2p0aGdjZWVqcHp4bmVrcHJyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzMyODgyODUsImV4cCI6MjA4ODg2NDI4NX0.W0bhVfPNjCPYKzs6KpIeYaXk5epKRbLmDzgSN8NEjHo';
const header = (req, name) => { const v = req && req.headers && req.headers[name]; return typeof v === 'string' ? v : ''; };
export const bearerOf = (req) => { const m = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(header(req, 'authorization')); return m ? m[1] : ''; };

// { person } signed in, { person: null } not, { down: true } the check could not finish.
export async function staffOf(req, fetcher = fetch) {
  const token = bearerOf(req);
  if (!token || token === ANON) return { person: null };
  try {
    const r = await fetcher(SB + '/rest/v1/rpc/mw_me', { method: 'POST', headers: { apikey: ANON, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(8000) });
    if (r.status >= 500) return { down: true };
    const p = r.ok ? await r.json() : null;
    return { person: p && typeof p === 'object' && typeof p.role === 'string' ? p : null };
  } catch (e) { return { down: true }; }
}
export async function requireStaff(req, res, fetcher = fetch) {
  const { person, down } = await staffOf(req, fetcher);
  // The AI check looks at the app and changes nothing: no emails, payments, bank calls or paid AI work from it.
  if (person && person.role === 'ai') { res.status(403).json({ ok: false, code: 'view_only', error: 'This is a view-only check. Nothing was sent or changed.' }); return null; }
  if (person) return person;
  if (down) { res.status(503).json({ ok: false, error: 'Midwest could not check your sign-in just now. Try again.' }); return null; }
  res.setHeader('x-mw-signin', '1');   // tells the app to renew its login and ask once more
  res.status(401).json({ ok: false, code: 'signin', error: 'Sign in to Midwest AIOS again.' });
  return null;
}

let held = null;   // this server instance's login, reused until ten minutes before it ends
export async function serverKey(req, fetcher = fetch, now = Date.now) {
  if (held && held.until > now()) return held.token;
  const oidc = header(req, 'x-vercel-oidc-token');
  try {
    if (!oidc) throw new Error('no signed token on this call');
    const r = await fetcher(SB + '/functions/v1/mw-auth', { method: 'POST', headers: { apikey: ANON, Authorization: 'Bearer ' + ANON, 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'server', oidc }), signal: AbortSignal.timeout(15000) });
    const d = await r.json();
    if (!r.ok || !d.token || !d.token.access_token) throw new Error('answered ' + r.status);
    held = { token: d.token.access_token, until: now() + 50 * 60 * 1000 };
    return held.token;
  } catch (e) {
    console.error('server login: ' + ((e && e.message) || 'failed'));
    return ANON;   // the database decides what the public key may still do
  }
}
export const dbHeaders = (key) => ({ apikey: ANON, Authorization: 'Bearer ' + key });
