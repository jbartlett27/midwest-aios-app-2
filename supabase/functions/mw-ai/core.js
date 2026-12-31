// MIDWEST AI CHECK >> the rules, with no platform code, so the offline test runs the same file (tests/reliability/ai-check-test.mjs).
// Swaps a one-time code from the database console for a view-only visit of at most an hour. It is its own service, so the
// staff sign-in (mw-auth) is not touched by it. Tables and the read-only rule: 20261231235000_ai_check_sign_in.sql.
const no = (status, error) => ({ status, body: { ok: false, error } });
const HEX = /^[0-9a-f]{64}$/;
// deps: rpc(fn, args), token() >> the one hour database login of the AI check
export async function handle(deps, body, ip) {
  const b = body && typeof body === 'object' ? body : {};
  if (b.op === 'open') {
    if ((await deps.rpc('mw_gate_hit', { p_key: 'ai:' + ip, p_limit: 10, p_seconds: 600 })) !== true) return no(429, 'Too many tries. Wait a few minutes and try again.');
    const user = typeof b.code === 'string' && HEX.test(b.code) ? await deps.rpc('mw_ai_open', { p_code: b.code, p_ip: ip }) : null;
    return user ? { status: 200, body: { ok: true, user, token: await deps.token() } } : no(401, 'That code is used up, too old, or AI checks are switched off.');
  }
  if (b.op === 'close') {
    if (typeof b.session === 'string' && HEX.test(b.session)) await deps.rpc('mw_ai_close', { p_session: b.session });
    return { status: 200, body: { ok: true } };
  }
  return no(400, 'Unknown request.');
}
