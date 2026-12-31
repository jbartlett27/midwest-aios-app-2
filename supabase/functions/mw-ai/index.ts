// MIDWEST AI CHECK >> the Supabase side. Rules: core.js. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are put here by Supabase
// itself; nobody types, sees or stores them.
import { handle } from './core.js';

const URL_ = Deno.env.get('SUPABASE_URL')!, KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, EMAIL = 'ai-check@login.midwestaios.invalid';
async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const r = await fetch(URL_ + path, { method, headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  const text = await r.text();
  if (!r.ok) throw new Error(method + ' ' + path.split('?')[0] + ' ' + r.status);
  return text ? JSON.parse(text) : null;
}
const rpc = (fn: string, args: unknown) => call('POST', '/rest/v1/rpc/' + fn, args);
// Made the same way as a person's login in mw-auth: no password, and an address nothing can be mailed to.
async function token() {
  if (!(await call('GET', '/rest/v1/mw_identities?kind=eq.ai&select=auth_uid')).length) {
    const uid = (await rpc('mw_auth_uid', { p_email: EMAIL })) || (await call('POST', '/auth/v1/admin/users', { email: EMAIL, email_confirm: true, app_metadata: { midwest: 'ai' } })).id;
    await call('POST', '/rest/v1/mw_identities?on_conflict=auth_uid', { auth_uid: uid, user_id: null, kind: 'ai' }, { Prefer: 'resolution=ignore-duplicates' });
  }
  const link = await call('POST', '/auth/v1/admin/generate_link', { type: 'magiclink', email: EMAIL });
  const s = await call('POST', '/auth/v1/verify', { type: 'magiclink', token_hash: link.hashed_token });
  return { access_token: s.access_token };
}

Deno.serve(async (req: Request) => {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  const say = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });
  if (req.method !== 'POST') return say(405, { ok: false, error: 'Use POST.' });
  try {
    const text = await req.text(); if (text.length > 2000) return say(413, { ok: false, error: 'Too large.' });
    const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
    const out = await handle({ rpc, token }, JSON.parse(text || '{}'), ip);
    return say(out.status, out.body);
  } catch (e) {
    console.error('mw-ai', e instanceof Error ? e.message : 'error');   // a path and a status code, never a value
    return say(503, { ok: false, error: 'The check could not start just now. Try again with a new code.' });
  }
});
