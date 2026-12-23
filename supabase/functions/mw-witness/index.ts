// MIDWEST BRAID >> the Supabase side of core.js. Called by the database's own clock (cron job mw-braid-sign). It takes no
// input and needs no login: anyone calling it only makes the next signature happen, at most once every ten minutes.
import { MINT, turn } from './core.js';

const URL_ = Deno.env.get('SUPABASE_URL')!, KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const rpc = async (fn: string, args: unknown) => {
  const r = await fetch(URL_ + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(args), signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(fn + ' ' + r.status);
  const t = await r.text(); return t ? JSON.parse(t) : null;
};
const mint = async (of: string) => {
  const r = await fetch(MINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'pe_mint', in: 'text', of, label: '' }), redirect: 'error', signal: AbortSignal.timeout(15000) });
  return r.ok ? (await r.json()).string : null;
};

Deno.serve(async (req: Request) => {
  const say = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (req.method !== 'POST') return say(405, { ok: false });
  try { return say(200, await turn({ next: () => rpc('mw_braid_sign_next', {}), keep: (x: unknown) => rpc('mw_braid_sign_keep', x), mint, now: () => Date.now() })); }
  catch (e) { console.error('mw-witness', e instanceof Error ? e.message : 'error'); return say(503, { ok: false }); }
});
