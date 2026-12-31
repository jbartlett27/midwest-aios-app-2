// The sign-in service (supabase/functions/mw-auth/core.js) against a software passkey and an in-memory database.
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes, sign as nodeSign } from 'node:crypto';
import fs from 'node:fs';
// Each of these breaks one rule on purpose. A run with --mutant N must fail.
const CORE = new URL('../../supabase/functions/mw-auth/core.js', import.meta.url);
const M = [
  ['a password alone opens it', "if (await passwordAlone(id, list)) return open(id);", 'return open(id);'],
  ['switching off needs no passkey', 'const a = b.proof ? await assertion', 'const a = !b.proof ? {} : b.proof ? await assertion'],
  ['a failed passkey switches off', 'if (a.fail) return a.fail;\n      await', 'await'],
  ['the password removes the passkey', 'if (half) return false;', ''],
  ['anyone resets', "if (me.role !== 'admin')", 'if (false)'],
  ['a reset without proof', "if (!(await proven(true))) return askAgain();\n    return ok({ removed", 'return ok({ removed'],
  ['the master is reset', "if (id === 'USR-000')", 'if (false)'],
  ['off stays off after a new setup', 'if (!(await creds()).length) await', 'if (false) await'],
  ['an AI visit does more than look', "['session', 'signout'].includes(op) ?", 'true ?'],
  ['an AI visit gets the server login', 'token: await deps.token({ id: null, ai: true }) }) : no(', 'token: await deps.token({ id: null }) }) : no('],
  ['AI codes can be guessed at speed', "if (!(await gate('ai:' + ip, 10))) return LIMIT();", ''],
  ['Google skips the passkey', 'return firstHalf(link.user_id);', 'return open(link.user_id);'],
];
if (process.argv.includes('--count')) { console.log(M.length); process.exit(); }
const at = process.argv.indexOf('--mutant'); let file = CORE;
if (at > 0) { const s = fs.readFileSync(CORE, 'utf8'), [name, a, b] = M[Number(process.argv[at + 1])]; if (s.split(a).length !== 2) throw new Error('mutation anchor: ' + name); file = 'data:text/javascript;base64,' + Buffer.from(s.replace(a, () => b)).toString('base64'); }
const { handle, b64u, derToRaw, RECENT_SIGNIN_S } = await import(file);

const sha = (x) => createHash('sha256').update(x).digest();
const u8 = (x) => new Uint8Array(x);
// ── just enough CBOR to be a phone ──
const head = (m, n) => (n < 24 ? Buffer.from([m << 5 | n]) : n < 256 ? Buffer.from([m << 5 | 24, n]) : Buffer.from([m << 5 | 25, n >> 8, n & 255]));
const cbor = (v) => typeof v === 'number' ? (v < 0 ? head(1, -1 - v) : head(0, v)) : typeof v === 'string' ? Buffer.concat([head(3, Buffer.byteLength(v)), Buffer.from(v)])
  : v instanceof Map ? Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, x]) => [cbor(k), cbor(x)])]) : Buffer.concat([head(2, v.length), Buffer.from(v)]);

const KEYS = {
  es256: () => { const k = generateKeyPairSync('ec', { namedCurve: 'P-256' }), j = k.publicKey.export({ format: 'jwk' }); return { cose: new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(j.x, 'base64url')], [-3, Buffer.from(j.y, 'base64url')]]), sign: (d) => nodeSign('sha256', d, k.privateKey) }; },
  ed25519: () => { const k = generateKeyPairSync('ed25519'), j = k.publicKey.export({ format: 'jwk' }); return { cose: new Map([[1, 1], [3, -8], [-1, 6], [-2, Buffer.from(j.x, 'base64url')]]), sign: (d) => nodeSign(null, d, k.privateKey) }; },
  rs256: () => { const k = generateKeyPairSync('rsa', { modulusLength: 2048 }), j = k.publicKey.export({ format: 'jwk' }); return { cose: new Map([[1, 3], [3, -257], [-1, Buffer.from(j.n, 'base64url')], [-2, Buffer.from(j.e, 'base64url')]]), sign: (d) => nodeSign('sha256', d, k.privateKey) }; },
};
class Phone {
  constructor(kind = 'es256', { count = 0 } = {}) { Object.assign(this, KEYS[kind]()); this.id = randomBytes(20); this.count = count; }
  auth(flags, rp, extra = Buffer.alloc(0)) { const c = Buffer.alloc(4); c.writeUInt32BE(this.count); return Buffer.concat([sha(rp), Buffer.from([flags]), c, extra]); }
  client(type, challenge, origin) { return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false })); }
  create(challenge, { origin = 'https://midwestaios.com', rp = 'midwestaios.com', flags = 0x5d } = {}) {
    const at = Buffer.concat([Buffer.from('fbfc3007154e4ecc8c0b6e020557d7bd', 'hex'), Buffer.from([0, this.id.length]), this.id, cbor(this.cose)]);
    return { id: b64u(u8(this.id)), response: { clientDataJSON: b64u(u8(this.client('webauthn.create', challenge, origin))), attestationObject: b64u(u8(cbor(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', this.auth(flags, rp, at)]])))), transports: ['internal', 'hybrid', '<b>'] } };
  }
  get(challenge, { origin = 'https://midwestaios.com', rp = 'midwestaios.com', flags = 0x1d, type = 'webauthn.get', signer = this } = {}) {
    const cd = this.client(type, challenge, origin), ad = this.auth(flags, rp);
    return { id: b64u(u8(this.id)), response: { clientDataJSON: b64u(u8(cd)), authenticatorData: b64u(u8(ad)), signature: b64u(u8(signer.sign(Buffer.concat([ad, sha(cd)])))) } };
  }
}

// ── the database, as the function sees it ──
function world() {
  const t = { mw_passkeys: [], mw_passkey_challenges: [], mw_password_alone: [], mw_clerk_links: [{ clerk_sub: 'user_j', user_id: 'USR-000' }] };
  const users = { 'USR-000': { id: 'USR-000', username: 'master', name: 'Master Admin', role: 'admin', pw: 'm-pass' }, 'USR-003': { id: 'USR-003', username: 'lisa', name: 'Lisa', role: 'office', pw: 'l-pass' } };
  const ai = { code: 'c'.repeat(64), session: '', ended: false }, AI = { id: 'AI-CHECK', role: 'admin', name: 'AI check (view only)' };
  const sessions = new Map(), gate = new Map(), w = { t, users, sessions, gate, clock: Date.UTC(2026, 11, 23), ai, tokens: [], jwks: {}, fetched: [] };
  const out = (u) => { const { pw: _pw, ...x } = u; return x; };
  const open = (u) => { const s = randomBytes(32).toString('hex'); sessions.set(s, { id: u.id, at: w.clock }); return { ...out(u), session: s }; };
  const fns = {
    mw_gate_hit: (a) => { const g = gate.get(a.p_key); const n = !g || g.at + a.p_seconds * 1000 < w.clock ? { n: 1, at: w.clock } : { n: g.n + 1, at: g.at }; gate.set(a.p_key, n); return n.n <= a.p_limit; },
    mw_passkey_reset: (a) => { const n = t.mw_passkeys.filter((r) => r.user_id === a.p_user).length; for (const k of ['mw_passkeys', 'mw_password_alone']) t[k] = t[k].filter((r) => r.user_id !== a.p_user); for (const [k, s] of sessions) if (s.id === a.p_user) sessions.delete(k); return n; },
    mw_check_login: (a) => { const u = Object.values(users).find((x) => x.username === a.p_username && x.pw === a.p_password); return u ? out(u) : null; },
    mw_session_open: (a) => (users[a.p_user] ? open(users[a.p_user]) : null),
    mw_session_user: (a) => { const s = sessions.get(a.p_session); return s && users[s.id] ? { ...out(users[s.id]), session_age: Math.floor((w.clock - s.at) / 1000) } : null; },
    mw_ai_open: (a) => { if (!ai.code || a.p_code !== ai.code) return null; ai.code = ''; ai.session = 'a'.repeat(64); return { ...AI, session: ai.session }; },
    mw_ai_session: (a) => (ai.session && !ai.ended && a.p_session === ai.session ? { ...AI } : null),
    mw_ai_close: () => { ai.ended = true; return null; },
    mw_session_close: (a) => { sessions.delete(a.p_session); return null; },
  };
  const rest = async (method, path, body) => {
    const [table, q = ''] = path.split('?'); const tests = [];
    for (const [k, v] of new URLSearchParams(q)) { if (['select', 'order'].includes(k)) continue; const m = /^(eq|lt|gt)\.(.*)$/s.exec(v); assert(m, 'filter ' + v); tests.push((r) => m[1] === 'eq' ? String(r[k]) === m[2] : m[1] === 'lt' ? (typeof r[k] === 'number' ? r[k] < Number(m[2]) : r[k] < m[2]) : r[k] > m[2]); }
    const hit = (r) => tests.every((f) => f(r)); assert(t[table], table);
    if (method === 'GET') return t[table].filter(hit).map((r) => ({ ...r }));
    if (method === 'POST') { assert(!t[table].some((r) => (r.id || r.user_id) === (body.id || body.user_id)), 'duplicate'); t[table].push({ created_at: new Date(w.clock).toISOString(), ...body }); return [body]; }
    const rows = t[table].filter(hit);
    if (method === 'PATCH') { rows.forEach((r) => Object.assign(r, body)); return rows; }
    if (method === 'DELETE') { t[table] = t[table].filter((r) => !rows.includes(r)); return rows; }
    throw new Error(method);
  };
  w.deps = { rpc: async (f, a) => { assert(fns[f], f); return fns[f](a); }, rest, now: () => w.clock,
    token: async (u) => { w.tokens.push(u.id); return { access_token: 'jwt-for-' + (u.id || (u.ai ? 'ai' : 'server')), expires_at: Math.floor(w.clock / 1000) + 3600 }; },
    fetchJson: async (url) => { w.fetched.push(url); return w.jwks[url] || null; },
    config: { rpId: 'midwestaios.com', rpName: 'Midwest AIOS', origins: ['https://midwestaios.com', 'https://www.midwestaios.com'], clerkIssuer: 'https://clerk.midwestaios.com', vercelIssuer: 'https://oidc.vercel.com/team', vercelAudience: 'https://vercel.com/team', vercelProject: 'prj_x' } };
  w.go = (op, body, ip = '1.1.1.1') => handle(w.deps, op, body, ip);
  return w;
}
const wait = (w, s) => { w.clock += s * 1000; };
async function signIn(w, username = 'lisa', password = 'l-pass') { const r = await w.go('password', { username, password }); assert.equal(r.status, 200); return r.body.user.session; }
// The whole sign-in for someone with a passkey: the password, then the device.
async function signIn2(w, phone, username = 'lisa', password = 'l-pass') { const r = await w.go('password', { username, password }); assert.equal(r.body.code, 'second'); const f = await w.go('login_finish', { credential: phone.get(r.body.options.challenge) }); assert.equal(f.status, 200); return f.body.user.session; }
const proofFor = async (w, session, phone, o) => phone.get((await w.go('verify_begin', { session })).body.options.challenge, o);
async function enrol(w, session, phone, extra = {}) {
  const b = await w.go('register_begin', { session, ...extra }); if (b.status !== 200) return b;
  return w.go('register_finish', { session, credential: phone.create(b.body.options.challenge), method: 'Face ID', label: 'iPhone' });
}
const beginLogin = async (w) => (await w.go('login_begin', {})).body.options.challenge;

const tests = {
  async 'password signs in, never answers with the password, and a wrong one is refused'() {
    const w = world(); const r = await w.go('password', { username: ' Lisa ', password: 'l-pass' });
    assert.equal(r.body.user.id, 'USR-003'); assert.equal(r.body.token.access_token, 'jwt-for-USR-003'); assert(!JSON.stringify(r).includes('l-pass'));
    assert.equal((await w.go('password', { username: 'lisa', password: 'x' })).body.code, 'wrong'); assert.equal((await w.go('password', { username: { a: 1 }, password: 'x' })).status, 400);
  },
  async 'guessing is stopped, even when the last guess is right, and opens again later'() {
    const w = world(); for (let i = 0; i < 10; i++) await w.go('password', { username: 'lisa', password: 'g' + i });
    assert.equal((await w.go('password', { username: 'lisa', password: 'l-pass' })).status, 429);
    assert.equal((await w.go('password', { username: 'master', password: 'm-pass' })).status, 200);
    wait(w, 601); assert.equal((await w.go('password', { username: 'lisa', password: 'l-pass' })).status, 200);
    const w2 = world(); for (let i = 0; i < 40; i++) await w2.go('password', { username: 'lisa', password: 'g' }, 'ip' + i);
    assert.equal((await w2.go('password', { username: 'lisa', password: 'l-pass' }, 'other')).status, 429);
  },
  async 'a signed-in tab keeps its session and gets a token; a dead session does not'() {
    const w = world(), s = await signIn(w); const r = await w.go('session', { session: s });
    assert.equal(r.body.token.access_token, 'jwt-for-USR-003'); assert(!('session_age' in r.body.user));
    await w.go('signout', { session: s }); const d = await w.go('session', { session: s }); assert.equal(d.status, 401); assert.equal(d.body.code, 'signin');
    assert.equal((await w.go('session', {})).status, 401);
  },
  async 'a passkey signs in only its own account, for every kind of key'() {
    for (const kind of Object.keys(KEYS)) {
      const w = world(), p = new Phone(kind); const r = await enrol(w, await signIn(w), p);
      assert.equal(r.status, 200, kind); assert.equal(r.body.passkeys[0].method, 'Face ID'); assert.equal(r.body.passkeys[0].provider, 'iCloud Keychain');
      assert.deepEqual(w.t.mw_passkeys[0].transports, ['internal', 'hybrid']); assert(!JSON.stringify(r.body).includes(w.t.mw_passkeys[0].public_key));
      const l = await w.go('login_finish', { credential: p.get(await beginLogin(w)), user_id: 'USR-000' });
      assert.equal(l.status, 200, kind); assert.equal(l.body.user.id, 'USR-003'); assert.match(l.body.user.session, /^[0-9a-f]{64}$/);
    }
  },
  async 'a challenge works once, for five minutes, for one purpose'() {
    const w = world(), p = new Phone(), s = await signIn(w); await enrol(w, s, p);
    const c = await beginLogin(w), a = p.get(c); assert.equal((await w.go('login_finish', { credential: a })).status, 200); assert.equal((await w.go('login_finish', { credential: a })).body.code, 'expired');
    const late = await beginLogin(w); wait(w, 301); assert.equal((await w.go('login_finish', { credential: p.get(late) })).body.code, 'expired');
    const v = (await w.go('verify_begin', { session: s })).body.options.challenge; assert.equal((await w.go('login_finish', { credential: p.get(v) })).body.code, 'expired');
    assert.equal((await w.go('login_finish', { credential: p.get(b64u(u8(randomBytes(32)))) })).body.code, 'expired');
    assert(!JSON.stringify(w.t.mw_passkey_challenges).includes(v), 'challenges are stored as hashes');
  },
  async 'another site, another key, no face check or a forged signature is refused'() {
    const w = world(), p = new Phone(), q = new Phone(); await enrol(w, await signIn(w), p); await enrol(w, await signIn(w, 'master', 'm-pass'), q);
    const tryIt = async (o, who = p) => (await w.go('login_finish', { credential: who.get(await beginLogin(w), o) })).status;
    assert.equal(await tryIt({ origin: 'https://midwestaios.com.evil.io' }), 400); assert.equal(await tryIt({ rp: 'evil.io' }), 401);
    assert.equal(await tryIt({ flags: 0x19 }), 400); assert.equal(await tryIt({ signer: q }), 401); assert.equal(await tryIt({ type: 'webauthn.create' }), 400);
    assert.equal(await tryIt({}, new Phone()), 404); assert.equal(await tryIt({}), 200);
  },
  async 'a copied key is caught by its counter'() {
    const w = world(), p = new Phone('es256', { count: 5 }); await enrol(w, await signIn(w), p);
    assert.equal((await w.go('login_finish', { credential: p.get(await beginLogin(w)) })).status, 401); p.count = 6;
    assert.equal((await w.go('login_finish', { credential: p.get(await beginLogin(w)) })).status, 200); p.count = 0;
    assert.equal((await w.go('login_finish', { credential: p.get(await beginLogin(w)) })).status, 401);
  },
  async 'adding a passkey needs a recent sign-in, the password, or a passkey already here'() {
    const w = world(), s = await signIn(w), p = new Phone(); wait(w, RECENT_SIGNIN_S + 1);
    const r = await enrol(w, s, p); assert.equal(r.status, 403); assert.equal(r.body.code, 'confirm');
    assert.equal((await enrol(w, s, p, { password: 'm-pass' })).body.code, 'wrong'); assert.equal((await enrol(w, s, p, { password: 'l-pass' })).status, 200);
    assert.equal((await enrol(w, s, new Phone(), { password: 'l-pass' })).body.code, 'passkey', 'the password no longer vouches once there is a passkey');
    const proof = p.get((await w.go('verify_begin', { session: s })).body.options.challenge); assert.equal((await enrol(w, s, new Phone(), { proof })).status, 200);
    const master = await signIn(w, 'master', 'm-pass'); wait(w, RECENT_SIGNIN_S + 1);
    const other = p.get((await w.go('verify_begin', { session: s })).body.options.challenge); assert.equal((await enrol(w, master, new Phone(), { proof: other })).status, 403);
    const q = new Phone(); await enrol(w, master, q, { password: 'm-pass' }); const mine = (await w.go('verify_begin', { session: master })).body.options.challenge;
    assert.equal((await enrol(w, master, new Phone(), { proof: p.get(mine) })).status, 403, 'a colleague\'s passkey does not vouch for me');
  },
  async 'one person cannot finish another person\'s setup or remove their passkey'() {
    const w = world(), a = await signIn(w), b = await signIn(w, 'master', 'm-pass'), p = new Phone();
    const c = (await w.go('register_begin', { session: a })).body.options.challenge; assert.equal((await w.go('register_finish', { session: b, credential: p.create(c) })).body.code, 'expired');
    await enrol(w, a, p); const id = w.t.mw_passkeys[0].id; assert.equal((await enrol(w, b, p)).status, 409);
    await w.go('remove', { session: b, id, password: 'm-pass' }); assert.equal(w.t.mw_passkeys.length, 1);
    assert.equal((await w.go('remove', { session: a, id })).status, 403); assert.equal((await w.go('remove', { session: a, id, password: 'l-pass' })).body.code, 'passkey', 'half the sign-in cannot take the other half away');
    assert.equal((await w.go('remove', { session: a, id, proof: await proofFor(w, a, p) })).body.passkeys.length, 0);
    assert.equal((await w.go('login_finish', { credential: p.get(await beginLogin(w)) })).status, 404);
  },
  async 'a passkey made for another site or without a face check is not saved'() {
    const w = world(), s = await signIn(w), p = new Phone();
    for (const o of [{ origin: 'https://evil.io' }, { rp: 'evil.io' }, { flags: 0x59 }]) { const c = (await w.go('register_begin', { session: s })).body.options.challenge; assert((await w.go('register_finish', { session: s, credential: p.create(c, o) })).status >= 400); }
    assert.equal(w.t.mw_passkeys.length, 0);
  },
  async 'Google sign-in works for a linked person only; the server login needs Vercel\'s own token'() {
    const w = world(), k = generateKeyPairSync('rsa', { modulusLength: 2048 }), jwk = { ...k.publicKey.export({ format: 'jwk' }), kid: 'k1' };
    w.jwks['https://clerk.midwestaios.com/.well-known/jwks.json'] = { keys: [jwk] }; w.jwks['https://oidc.vercel.com/team/.well-known/jwks'] = { keys: [jwk] };
    const jwt = (body, key = k.privateKey, alg = 'RS256') => { const h = Buffer.from(JSON.stringify({ alg, kid: 'k1' })).toString('base64url') + '.' + Buffer.from(JSON.stringify({ exp: w.clock / 1000 + 60, ...body })).toString('base64url'); return h + '.' + nodeSign('sha256', Buffer.from(h), key).toString('base64url'); };
    const C = { iss: 'https://clerk.midwestaios.com', sub: 'user_j', azp: 'https://midwestaios.com' }, clerk = async (b, ...x) => (await w.go('clerk', { token: jwt({ ...C, ...b }, ...x) })).status;
    assert.equal(await clerk({}), 200); assert.equal(await clerk({ sub: 'user_new' }), 403); assert.equal(await clerk({ iss: 'https://evil.io' }), 401); assert.equal(await clerk({ azp: 'https://evil.io' }), 401); assert.equal(await clerk({ exp: 1 }), 401);
    { const s = (await w.go('clerk', { token: jwt(C) })).body.user.session, p = new Phone(); await enrol(w, s, p); const r = await w.go('clerk', { token: jwt(C) }); assert.equal(r.body.code, 'second'); assert(!r.body.token && !r.body.user); assert.equal((await w.go('login_finish', { credential: p.get(r.body.options.challenge) })).body.user.id, 'USR-000'); w.t.mw_passkeys = []; }
    assert.equal(await clerk({}, generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey), 401); assert.equal(await clerk({}, k.privateKey, 'none'), 401); assert(!w.fetched.some((x) => x.includes('evil')));
    const V = { iss: 'https://oidc.vercel.com/team', aud: 'https://vercel.com/team', project_id: 'prj_x', environment: 'production' }, server = async (b) => (await w.go('server', { oidc: jwt({ ...V, ...b }) }));
    const good = await server({}); assert.equal(good.status, 200); assert.equal(good.body.token.access_token, 'jwt-for-server'); assert(!good.body.user);
    for (const b of [{ project_id: 'prj_other' }, { environment: 'preview' }, { aud: 'x' }, { iss: 'https://oidc.vercel.com/other' }]) assert.equal((await server(b)).status, 401); assert.equal((await w.go('server', {})).status, 401);
  },
  async 'an AI check opens with a one-time code, looks, and can do nothing else'() {
    const w = world(), code = w.ai.code; assert.equal((await w.go('ai', { code: 'x' })).status, 401); assert.equal((await w.go('ai', {})).status, 401);
    const r = await w.go('ai', { code }); assert.equal(r.status, 200); assert.equal(r.body.token.access_token, 'jwt-for-ai'); assert.equal(r.body.user.id, 'AI-CHECK');
    assert.equal((await w.go('ai', { code })).body.code, 'code', 'once only'); const session = r.body.user.session;
    assert.equal((await w.go('session', { session })).body.token.access_token, 'jwt-for-ai');
    for (const op of ['status', 'verify_begin', 'register_begin', 'register_finish', 'remove', 'two_step', 'reset']) { const x = await w.go(op, { session, on: false, user: 'USR-003', id: 'a'.repeat(20) }); assert.equal(x.status, 401, op); assert.equal(x.body.code, 'signin', op); }
    assert.equal((await w.go('signout', { session })).status, 200); assert.equal((await w.go('session', { session })).status, 401);
    const g = world(); for (let i = 0; i < 10; i++) await g.go('ai', { code: 'b'.repeat(64) }); assert.equal((await g.go('ai', { code })).status, 429);
  },
  async 'with a passkey set up, the right password is only half'() {
    const w = world(), p = new Phone(), q = new Phone(), first = await signIn(w), before = w.sessions.size; assert.equal((await enrol(w, first, p)).body.twoStep, true, 'on by default');
    const r = await w.go('password', { username: 'lisa', password: 'l-pass' });
    assert.deepEqual([r.status, r.body.code, r.body.ok, r.body.user, r.body.token], [403, 'second', false, undefined, undefined]); assert.equal(w.sessions.size, before, 'no session is opened'); assert.deepEqual(r.body.options.allowCredentials.map((c) => c.id), [b64u(u8(p.id))]);
    assert.equal((await w.go('password', { username: 'lisa', password: 'bad' })).body.code, 'wrong', 'a wrong password learns nothing');
    assert.equal((await w.go('login_finish', { credential: p.get(r.body.options.challenge, { signer: q }) })).status, 401); await signIn2(w, p);
    assert.equal((await w.go('password', { username: 'master', password: 'm-pass' })).status, 200, 'someone without one still uses the password');
  },
  async 'the switch: on needs nothing, off needs the passkey'() {
    const w = world(), p = new Phone(), s = await signIn(w), off = (x) => w.go('two_step', { session: s, on: false, ...x });
    assert.equal((await off()).body.code, 'none'); await enrol(w, s, p); const m = new Phone(), ms = await signIn(w, 'master', 'm-pass'); await enrol(w, ms, m);
    assert.equal((await off()).body.code, 'passkey'); assert.equal((await off({ password: 'l-pass' })).body.code, 'passkey'); assert.equal((await off({ proof: await proofFor(w, s, m) })).status, 401); assert.equal((await off({ proof: await proofFor(w, s, p, { flags: 0x19 }) })).status, 400);
    assert.equal(w.t.mw_password_alone.length, 0); assert.equal((await off({ proof: await proofFor(w, s, p) })).body.twoStep, false); assert.equal((await off()).status, 200, 'off twice is still off');
    const alone = await signIn(w); assert.equal((await w.go('two_step', { session: alone, on: 'yes' })).status, 400); assert.equal((await w.go('two_step', { session: alone, on: true })).body.twoStep, true); assert.equal((await w.go('password', { username: 'lisa', password: 'l-pass' })).body.code, 'second');
    await off({ proof: await proofFor(w, s, p) }); await w.go('remove', { session: s, id: w.t.mw_passkeys[0].id, password: 'l-pass' }); assert.equal(w.t.mw_password_alone.length, 0);
    assert.equal((await enrol(w, s, new Phone())).body.twoStep, true, 'setting it up again turns it on again');
  },
  async 'a lost device: only an admin can reset it, with their own proof'() {
    const w = world(), p = new Phone(), a = new Phone(), s = await signIn(w), boss = await signIn(w, 'master', 'm-pass'); await enrol(w, s, p); const reset = (session, x) => w.go('reset', { session, user: 'USR-003', ...x });
    assert.equal((await reset(s, { password: 'l-pass' })).body.code, 'admin'); assert.equal((await w.go('reset', { session: s, user: 'USR-000', proof: await proofFor(w, s, p) })).body.code, 'admin');
    assert.equal((await reset(boss)).body.code, 'confirm'); assert.equal((await reset(boss, { password: 'no' })).body.code, 'wrong'); await enrol(w, boss, a);
    assert.equal((await reset(boss, { password: 'm-pass' })).body.code, 'passkey'); assert.equal((await reset(boss, { proof: await proofFor(w, boss, a, { signer: p }) })).body.code, 'passkey'); assert.equal((await w.go('reset', { session: boss, user: 'USR-000', proof: await proofFor(w, boss, a) })).status, 400); assert.equal(w.t.mw_passkeys.length, 2);
    w.users['USR-001'] = { id: 'USR-001', username: 'maureen', role: 'admin', pw: 'x-pass' }; const mo = await signIn(w, 'maureen', 'x-pass'); assert.equal((await w.go('reset', { session: mo, user: 'USR-000', password: 'x-pass' })).body.code, 'admin', 'nobody resets the master login here');
    assert.equal((await reset(boss, { proof: await proofFor(w, boss, a) })).body.removed, 1); assert.equal((await w.go('session', { session: s })).status, 401, 'the lost device is signed out');
    await signIn(w); assert.equal((await w.go('login_finish', { credential: p.get(await beginLogin(w)) })).status, 404);
  },
  async 'odd signatures and unknown requests are refused, not crashed'() {
    assert.throws(() => derToRaw(u8([0x30, 2, 2, 0]))); assert.throws(() => derToRaw(u8([0x31, 0])));
    const w = world(); assert.equal((await w.go('login_finish', {})).status, 400); assert.equal((await w.go('login_finish', { credential: { id: 5, response: null } })).status, 400);
    assert.equal((await w.go('nope', { session: await signIn(w) })).status, 400); assert.equal((await w.go('status', null)).status, 401);
  },
};
let bad = 0;
for (const [name, fn] of Object.entries(tests)) { try { await fn(); console.log('PASS ' + name); } catch (e) { bad++; console.log('FAIL ' + name + ' :: ' + (e.stack || e).split('\n').slice(0, 3).join(' | ')); } }
if (bad) process.exit(1);
console.log('Sign-in service: ' + Object.keys(tests).length + ' checks pass.');
