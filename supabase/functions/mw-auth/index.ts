// MIDWEST SIGN-IN SERVICE >> the Supabase side. Rules: core.js. Tables and functions: 20261223020000_sign_in_service.sql.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are put here by Supabase itself; nobody types, sees or stores them.
import { handle } from './core.js';

const URL_ = Deno.env.get('SUPABASE_URL')!, KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const TEAM = 'd-y-f-r-e-n-t';
const config = {
  rpId: 'midwestaios.com', rpName: 'Midwest AIOS', origins: ['https://midwestaios.com', 'https://www.midwestaios.com'],
  clerkIssuer: 'https://singular-seagull-49.clerk.accounts.dev',   // the public name inside the app's own Clerk key
  vercelIssuer: 'https://oidc.vercel.com/' + TEAM, vercelAudience: 'https://vercel.com/' + TEAM, vercelProject: 'prj_ieep0jTQdew1xj9OPzt6O0BdtbB4',
};
const ORIGIN = /^https:\/\/((www\.)?midwestaios\.com|midwest-aios-app-2[a-z0-9-]*\.vercel\.app)$/;
const H = { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' };

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const r = await fetch(URL_ + path, { method, headers: { ...H, ...headers }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  const text = await r.text();
  if (!r.ok) { const e = new Error(method + ' ' + path.split('?')[0] + ' ' + r.status) as Error & { status: number }; e.status = r.status; throw e; }
  return text ? JSON.parse(text) : null;
}
const rpc = (fn: string, args: unknown) => call('POST', '/rest/v1/rpc/' + fn, args);
const rest = async (method: string, path: string, body?: unknown) => (await call(method, '/rest/v1/' + path, body, { Prefer: 'return=representation' })) || [];

const keys = new Map<string, { at: number; value: unknown }>();
async function fetchJson(url: string) {
  const hit = keys.get(url); if (hit && Date.now() - hit.at < 600000) return hit.value;
  const r = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: 'error' }); if (!r.ok) return null;
  const value = await r.json(); keys.set(url, { at: Date.now(), value }); return value;
}

// A one hour database login for one Midwest user (or for the app's own server, or an AI check). The login has no password
// and an address nothing can be mailed to: this function is the only way to get one. The refresh token is not handed out.
async function token(user: { id: string | null; ai?: boolean }) {
  const kind = user.id ? 'user' : user.ai ? 'ai' : 'server';
  const email = (user.id ? 'u-' + user.id.toLowerCase().replace(/[^a-z0-9]/g, (c) => '-' + c.charCodeAt(0).toString(16) + '-') : kind === 'ai' ? 'ai-check' : 'server') + '@login.midwestaios.invalid';
  const where = user.id ? 'user_id=eq.' + encodeURIComponent(user.id) : 'kind=eq.' + kind;
  if (!(await rest('GET', 'mw_identities?' + where + '&select=auth_uid')).length) {
    let uid: string | null = await rpc('mw_auth_uid', { p_email: email });
    if (!uid) {
      try { uid = (await call('POST', '/auth/v1/admin/users', { email, email_confirm: true, app_metadata: { midwest: user.id || kind } })).id; }
      catch (_e) { uid = await rpc('mw_auth_uid', { p_email: email }); }
    }
    await call('POST', '/rest/v1/mw_identities?on_conflict=auth_uid', { auth_uid: uid, user_id: user.id, kind }, { Prefer: 'resolution=ignore-duplicates' });
  }
  // Two tabs asking at the same moment replace each other's one-time code, so a lost code is simply asked for again.
  for (let i = 0; ; i++) {
    try {
      const link = await call('POST', '/auth/v1/admin/generate_link', { type: 'magiclink', email });
      const s = await call('POST', '/auth/v1/verify', { type: 'magiclink', token_hash: link.hashed_token });
      return { access_token: s.access_token, expires_at: Math.floor(Date.now() / 1000) + (Number(s.expires_in) || 3600) };
    } catch (e) { if (i >= 3) throw e; await new Promise((r) => setTimeout(r, 120 + Math.random() * 300 * (i + 1))); }
  }
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin') || '';
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' };
  if (ORIGIN.test(origin)) { headers['Access-Control-Allow-Origin'] = origin; headers['Access-Control-Allow-Headers'] = 'authorization, apikey, content-type'; headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS'; headers['Access-Control-Max-Age'] = '86400'; }
  const say = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return say(405, { ok: false, error: 'Use POST.' });
  try {
    const text = await req.text(); if (text.length > 60000) return say(413, { ok: false, error: 'Too large.' });
    const body = JSON.parse(text || '{}');
    const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
    const out = await handle({ rpc, rest, token, fetchJson, now: () => Date.now(), config }, String(body.op || ''), body, ip);
    return say(out.status, out.body);
  } catch (e) {
    console.error('mw-auth', e instanceof Error ? e.message : 'error');   // a path and a status code, never a value
    return say(503, { ok: false, error: 'Sign-in could not finish just now. Try again.', code: 'down' });
  }
});
