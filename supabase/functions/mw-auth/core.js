// MIDWEST SIGN-IN SERVICE >> the rules, with no platform code in them, so the same file runs in the Supabase function
// (index.ts) and in the offline test (tests/reliability/sign-in-service-test.mjs).
//
// It answers five questions and hands back a one hour database login for the right person:
//   password   username and password           (public.mw_login checks it; this service counts the tries)
//   session    a 30 day Midwest session        (what a signed-in tab already holds, so nobody has to sign in again)
//   passkey    Face ID, Touch ID or a passkey  (WebAuthn level 2, ported from DYFRENT api/_passkey.js)
//   clerk      a linked Google/Apple sign-in   (only the people in mw_clerk_links; signing in never adds anyone)
//   ai         the AI that builds the app, view only (a one-time code from the database console; 20261231235000_ai_check_sign_in.sql)
// and one for the app's own server (the public planner, the daily task reminders): server, proven by the signed token
// Vercel gives each production function call. No password or key is stored anywhere for it.
//
// The rules it keeps, the same as DYFRENT's:
//   >> a challenge is random, five minutes, single use: taking it is a DELETE that returns the row.
//   >> Face ID, Touch ID or the device passcode is required (user verification), the page must be Midwest's own, and the
//      signature must check out with the stored PUBLIC key. A fingerprint or face never leaves the device.
//   >> adding a passkey needs a sign-in from the last 15 minutes, a passkey already on the account, or (only while the
//      password still opens the login alone) the password again.
//   >> once a person has a passkey, a right password (or Google) is only half: the answer is 'second' and the passkey must
//      follow. Each person can switch that off for themselves, with their passkey. An admin can reset a lost device.
//   >> a passkey signs in only its own account. The caller never names who they are.
//   >> nothing here logs a password, a token, a challenge or a key.

export const CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const RECENT_SIGNIN_S = 15 * 60;
export const MAX_PASSKEYS = 12;
export const METHODS = ['Face ID', 'Touch ID', 'Fingerprint', 'Windows Hello', 'Passkey'];

const te = new TextEncoder(), td = new TextDecoder();
export const b64u = (buf) => { let s = ''; for (const x of new Uint8Array(buf)) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
export const unb64u = (s) => {
  const t = String(s || '').replace(/=+$/, '');
  if (!/^[A-Za-z0-9_-]*$/.test(t)) throw new Error('base64url');
  const bin = atob(t.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((t.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
const sha256 = async (data) => new Uint8Array(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? te.encode(data) : data));
const equal = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; };
const concat = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
export const challengeId = async (c) => hex(await sha256('midwest-passkey-challenge|' + c));

// ── a small CBOR reader: enough for an attestation object and a COSE key ──
export function cborDecode(bytes, offset = 0) {
  const b = bytes; let p = offset, depth = 0;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const need = (n) => { if (p + n > b.length) throw new Error('cbor: short'); };
  const len = (info) => {
    if (info < 24) return info;
    if (info === 24) { need(1); return b[p++]; }
    if (info === 25) { need(2); const x = v.getUint16(p); p += 2; return x; }
    if (info === 26) { need(4); const x = v.getUint32(p); p += 4; return x; }
    throw new Error('cbor: length');
  };
  const item = () => {
    if (++depth > 16) throw new Error('cbor: too deep');
    need(1); const ib = b[p++], major = ib >> 5, info = ib & 31; let out;
    if (major === 0) out = len(info);
    else if (major === 1) out = -1 - len(info);
    else if (major === 2) { const n = len(info); need(n); out = b.slice(p, p + n); p += n; }
    else if (major === 3) { const n = len(info); need(n); out = td.decode(b.slice(p, p + n)); p += n; }
    else if (major === 4) { const n = len(info); if (n > 64) throw new Error('cbor: long'); out = []; for (let i = 0; i < n; i++) out.push(item()); }
    else if (major === 5) { const n = len(info); if (n > 64) throw new Error('cbor: long'); out = new Map(); for (let i = 0; i < n; i++) { const k = item(); out.set(k, item()); } }
    else if (major === 7 && info === 20) out = false;
    else if (major === 7 && info === 21) out = true;
    else if (major === 7 && info === 22) out = null;
    else throw new Error('cbor: type');
    depth--; return out;
  };
  return { value: item(), end: p };
}

export function parseAuthData(b) {
  if (b.length < 37) throw new Error('authData');
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), flags = b[32];
  const out = { rpIdHash: b.slice(0, 32), up: !!(flags & 1), uv: !!(flags & 4), bs: !!(flags & 16), at: !!(flags & 64), signCount: v.getUint32(33) };
  if (out.at) {
    if (b.length < 55) throw new Error('authData');
    out.aaguid = hex(b.slice(37, 53));
    const n = v.getUint16(53);
    if (n < 16 || n > 1023 || b.length < 55 + n) throw new Error('credential id');
    out.credId = b.slice(55, 55 + n);
    out.coseKey = cborDecode(b, 55 + n).value;
  }
  return out;
}

// ES256, Ed25519 and RS256: what iPhone, Mac, Android and Windows Hello use. Kept as SPKI, base64.
const ALGS = {
  [-7]: { imp: { name: 'ECDSA', namedCurve: 'P-256' }, ver: { name: 'ECDSA', hash: 'SHA-256' } },
  [-8]: { imp: { name: 'Ed25519' }, ver: { name: 'Ed25519' } },
  [-257]: { imp: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, ver: { name: 'RSASSA-PKCS1-v1_5' } },
};
export async function coseToSpki(cose) {
  if (!(cose instanceof Map)) throw new Error('cose');
  const kty = cose.get(1), alg = cose.get(3), bytes = (k, n) => { const x = cose.get(k); if (!(x instanceof Uint8Array) || (n && x.length !== n)) throw new Error('cose'); return x; };
  let jwk;
  if (kty === 2 && alg === -7 && cose.get(-1) === 1) jwk = { kty: 'EC', crv: 'P-256', x: b64u(bytes(-2, 32)), y: b64u(bytes(-3, 32)) };
  else if (kty === 1 && alg === -8 && cose.get(-1) === 6) jwk = { kty: 'OKP', crv: 'Ed25519', x: b64u(bytes(-2, 32)) };
  else if (kty === 3 && alg === -257 && bytes(-1).length >= 256) jwk = { kty: 'RSA', n: b64u(bytes(-1)), e: b64u(bytes(-2)) };
  else throw new Error('key type');
  const key = await crypto.subtle.importKey('jwk', jwk, ALGS[alg].imp, true, ['verify']);
  let s = ''; for (const x of new Uint8Array(await crypto.subtle.exportKey('spki', key))) s += String.fromCharCode(x);
  return { alg, spki: btoa(s) };
}
// An ECDSA signature arrives as DER; WebCrypto wants r and s side by side.
export function derToRaw(sig) {
  if (sig[0] !== 0x30 || sig[1] !== sig.length - 2) throw new Error('der');
  const out = new Uint8Array(64); let p = 2;
  for (const at of [32, 64]) {
    if (sig[p] !== 2) throw new Error('der');
    const n = sig[p + 1]; let x = sig.slice(p + 2, p + 2 + n); if (x.length !== n || !n) throw new Error('der');
    p += 2 + n; while (x.length > 32 && x[0] === 0) x = x.slice(1);
    if (x.length > 32) throw new Error('der');
    out.set(x, at - x.length);
  }
  if (p !== sig.length) throw new Error('der');
  return out;
}
export async function verifySignature(alg, spki, data, sig) {
  const a = ALGS[alg]; if (!a) return false;
  const key = await crypto.subtle.importKey('spki', Uint8Array.from(atob(spki), (c) => c.charCodeAt(0)), a.imp, false, ['verify']);
  return crypto.subtle.verify(a.ver, key, alg === -7 ? derToRaw(sig) : sig, data);
}

// The page's own words about what was signed: the kind, the challenge and which site it came from.
export function readClientData(s, type, origins) {
  const raw = unb64u(s), c = JSON.parse(td.decode(raw));
  if (!c || c.type !== type || c.crossOrigin === true || !origins.includes(String(c.origin || ''))) throw new Error('client data');
  const challenge = String(c.challenge || '').replace(/=+$/, '');
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge)) throw new Error('challenge');
  return { raw, challenge };
}

const PROVIDERS = {
  fbfc3007154e4ecc8c0b6e020557d7bd: 'iCloud Keychain', dd4ec289e01d41c9bb8970fa845d4bf2: 'iCloud Keychain', ea9b8d664d011d213ce4b6b48cb575d4: 'Google Password Manager',
  adce000235bcc60a648b0b25f1f05503: 'Chrome on Mac', '08987058cadc4b81b6e130de50dcbe96': 'Windows Hello', '9ddd1817af5a4672a2b93e3dd95000a9': 'Windows Hello',
  '6028b017b1d44c02b4b3afcdafc96bb2': 'Windows Hello', bada5566a7aa401fbd967a04c0c8b4fb: '1Password', d548826e79b4db40a3d811116f7e8349: 'Bitwarden', '531126d6e717415c93203a59d7b12f56': 'Dashlane',
};
const cleanLabel = (s) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);

// ── signed tokens from Clerk and Vercel (RS256, ES256), checked against the issuer's own published keys ──
export async function verifyJwt(token, { issuer, jwksUrl, fetchJson, now, check }) {
  const [h, p, s, extra] = String(token || '').split('.');
  if (!s || extra !== undefined || token.length > 8192) return null;
  let head, body; try { head = JSON.parse(td.decode(unb64u(h))); body = JSON.parse(td.decode(unb64u(p))); } catch (e) { return null; }
  const alg = head.alg === 'RS256' ? { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } : head.alg === 'ES256' ? { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' } : null;
  if (!alg || !issuer || body.iss !== issuer) return null;
  const t = now() / 1000;
  if (!(Number(body.exp) > t - 5) || Number(body.nbf || 0) > t + 30) return null;
  if (!check(body)) return null;
  const set = await fetchJson(jwksUrl); const jwk = (set && Array.isArray(set.keys) ? set.keys : []).find((k) => k.kid === head.kid);
  if (!jwk) return null;
  const { kty, n, e, crv, x, y } = jwk;
  const key = await crypto.subtle.importKey('jwk', kty === 'RSA' ? { kty, n, e } : { kty, crv, x, y }, alg, false, ['verify']);
  return (await crypto.subtle.verify(alg, key, unb64u(s), te.encode(h + '.' + p))) ? body : null;
}

const ok = (body) => ({ status: 200, body: { ok: true, ...body } });
const no = (status, error, code) => ({ status, body: { ok: false, error, ...(code ? { code } : {}) } });
const EXPIRED = () => no(401, 'Your sign-in has ended. Sign in again.', 'signin');
const LIMIT = () => no(429, 'Too many tries. Wait a few minutes and try again.', 'limit');
const UNREAD = () => no(400, 'That passkey could not be read. Try again.');
const BAD = () => no(401, 'That passkey did not check out.');

// deps: rpc(fn, args), rest(method, path, body) >> rows, token(identity) >> { access_token, expires_at }, fetchJson(url),
//       now(), config { rpId, rpName, origins[], clerkIssuer, vercelIssuer, vercelAudience, vercelProject }
export async function handle(deps, op, body, ip) {
  const b = body && typeof body === 'object' ? body : {}, C = deps.config, enc = encodeURIComponent;
  const gate = (key, limit, secs = 600) => deps.rpc('mw_gate_hit', { p_key: key, p_limit: limit, p_seconds: secs }).then((x) => x === true);
  const str = (x, max) => (typeof x === 'string' && x.length <= max ? x : '');
  const signedIn = async (user) => { const { session_age: _age, ...u } = user; return ok({ user: u, token: await deps.token(u) }); };

  const begin = async (purpose, userId) => {
    const challenge = b64u(crypto.getRandomValues(new Uint8Array(32))), t = deps.now();
    await deps.rest('DELETE', 'mw_passkey_challenges?expires_at=lt.' + enc(new Date(t).toISOString()));
    await deps.rest('POST', 'mw_passkey_challenges', { id: await challengeId(challenge), purpose, user_id: userId || null, expires_at: new Date(t + CHALLENGE_TTL_MS).toISOString() });
    return challenge;
  };
  const credsOf = (id) => deps.rest('GET', 'mw_passkeys?user_id=eq.' + enc(id) + '&select=id,label,method,provider,backed_up,created_at,last_used_at,transports&order=created_at.asc');
  // Does this person's password still open the login by itself? Yes with no passkey, or when they chose that.
  const passwordAlone = async (id, list) => !list.length || (await deps.rest('GET', 'mw_password_alone?user_id=eq.' + enc(id) + '&select=user_id')).length > 0;
  const asked = (challenge, list) => ({ challenge, rpId: C.rpId, timeout: CHALLENGE_TTL_MS, userVerification: 'required',
    allowCredentials: list.map((c) => ({ type: 'public-key', id: c.id, ...(c.transports && c.transports.length ? { transports: c.transports } : {}) })) });
  const open = async (id) => { const user = await deps.rpc('mw_session_open', { p_user: id }); return user ? signedIn(user) : EXPIRED(); };
  // The password or the Google sign-in was right. No session exists until the passkey has answered too (login_finish).
  const firstHalf = async (id) => {
    const list = await credsOf(id);
    if (await passwordAlone(id, list)) return open(id);
    const r = no(403, 'Now confirm with Face ID or Touch ID. If nothing opens, refresh this page and sign in again.', 'second');
    r.body.options = asked(await begin('login'), list);
    return r;
  };

  if (op === 'password') {
    const username = str(b.username, 80).trim().toLowerCase(), password = str(b.password, 200);
    if (!username || !password) return no(400, 'Enter username and password');
    if (!(await gate('pw:ip:' + ip, 60)) || !(await gate('pw:' + username + ':' + ip, 10)) || !(await gate('pw:' + username, 40))) return LIMIT();
    const user = await deps.rpc('mw_check_login', { p_username: username, p_password: password });
    return user && user.id ? firstHalf(user.id) : no(401, 'Invalid username or password', 'wrong');
  }

  if (op === 'clerk') {
    if (!(await gate('clerk:' + ip, 30))) return LIMIT();
    const c = await verifyJwt(str(b.token, 8192), { issuer: C.clerkIssuer, jwksUrl: C.clerkIssuer + '/.well-known/jwks.json', fetchJson: deps.fetchJson, now: deps.now,
      check: (x) => typeof x.sub === 'string' && (!x.azp || C.origins.includes(x.azp)) });
    if (!c) return no(401, 'That Google or Apple sign-in could not be checked. Try again.');
    const [link] = await deps.rest('GET', 'mw_clerk_links?clerk_sub=eq.' + enc(c.sub) + '&select=user_id');
    if (!link) return no(403, 'That Google or Apple account is not linked to a Midwest login. Sign in with your username.', 'unlinked');
    return firstHalf(link.user_id);
  }

  if (op === 'server') {
    const c = await verifyJwt(str(b.oidc, 8192), { issuer: C.vercelIssuer, jwksUrl: C.vercelIssuer + '/.well-known/jwks', fetchJson: deps.fetchJson, now: deps.now,
      check: (x) => x.aud === C.vercelAudience && x.project_id === C.vercelProject && x.environment === 'production' });
    return c ? ok({ token: await deps.token({ id: null }) }) : no(401, 'Not the Midwest server.');
  }

  if (op === 'ai') {
    if (!(await gate('ai:' + ip, 10))) return LIMIT();
    const user = await deps.rpc('mw_ai_open', { p_code: str(b.code, 64), p_ip: ip });
    return user ? ok({ user, token: await deps.token({ id: null, ai: true }) }) : no(401, 'That code is used up, too old, or AI checks are switched off.', 'code');
  }

  // ── passkeys ──
  const take = async (challenge, purpose, userId) => {
    const [row] = await deps.rest('DELETE', 'mw_passkey_challenges?id=eq.' + (await challengeId(challenge)) + '&purpose=eq.' + purpose + '&expires_at=gt.' + enc(new Date(deps.now()).toISOString()));
    return !!row && (row.user_id || null) === (userId || null);
  };
  // One answer from a passkey. Gives { userId } or { fail }.
  const assertion = async (purpose, cred, userId) => {
    const r = cred && cred.response, id = str(cred && cred.id, 1400).replace(/=+$/, '');
    let cd, authData, sig, ad;
    try {
      if (!/^[A-Za-z0-9_-]{16,1400}$/.test(id)) throw new Error('id');
      cd = readClientData(r.clientDataJSON, 'webauthn.get', C.origins); authData = unb64u(r.authenticatorData); sig = unb64u(r.signature); ad = parseAuthData(authData);
    } catch (e) { return { fail: UNREAD() }; }
    if (!(await take(cd.challenge, purpose, userId))) return { fail: no(400, 'That request expired. Try again.', 'expired') };
    if (!equal(ad.rpIdHash, await sha256(C.rpId))) return { fail: BAD() };
    if (!ad.up || !ad.uv) return { fail: no(400, 'Face ID, Touch ID or your device passcode is needed.') };
    const [row] = await deps.rest('GET', 'mw_passkeys?id=eq.' + enc(id) + '&select=id,user_id,public_key,alg,sign_count');
    if (!row) return { fail: no(404, 'That passkey is not on a Midwest login any more. Sign in with your password and add it again.', 'unknown') };
    if (userId && row.user_id !== userId) return { fail: BAD() };
    let good = false; try { good = await verifySignature(Number(row.alg), row.public_key, concat(authData, await sha256(cd.raw)), sig); } catch (e) { good = false; }
    if (!good) return { fail: BAD() };
    // A counter that does not move forward is a copied key. Synced passkeys always say 0. The database moves it only
    // while it is still lower, so two answers at once cannot both count.
    const used = { last_used_at: new Date(deps.now()).toISOString(), backed_up: ad.bs }, stored = Number(row.sign_count) || 0;
    if (ad.signCount === 0 && stored === 0) await deps.rest('PATCH', 'mw_passkeys?id=eq.' + enc(id), used);
    else { const moved = await deps.rest('PATCH', 'mw_passkeys?id=eq.' + enc(id) + '&sign_count=lt.' + ad.signCount, { ...used, sign_count: ad.signCount }); if (!moved.length) return { fail: BAD() }; }
    return { userId: row.user_id };
  };

  if (op === 'login_begin') {
    if (!(await gate('pk:begin:' + ip, 60))) return LIMIT();
    return ok({ options: { challenge: await begin('login'), rpId: C.rpId, timeout: CHALLENGE_TTL_MS, userVerification: 'required', allowCredentials: [] } });
  }
  if (op === 'login_finish') {
    if (!(await gate('pk:finish:' + ip, 30))) return LIMIT();
    const a = await assertion('login', b.credential, null); if (a.fail) return a.fail;
    return open(a.userId);
  }

  // Everything below is for the person whose session this is.
  const me = await deps.rpc('mw_session_user', { p_session: str(b.session, 64) });
  if (!me || !me.id) {
    // Not a person. An AI visit may stay signed in and sign out, and nothing else: it has no passkeys and no password.
    const ai = ['session', 'signout'].includes(op) ? await deps.rpc('mw_ai_session', { p_session: str(b.session, 64) }) : null;
    if (!ai) return EXPIRED();
    if (op === 'signout') { await deps.rpc('mw_ai_close', { p_session: b.session }); return ok({}); }
    return ok({ user: ai, token: await deps.token({ id: null, ai: true }) });
  }
  const creds = () => credsOf(me.id);
  const status = async () => { const list = await creds(); return ok({ twoStep: !(await passwordAlone(me.id, list)), passkeys: list.map((c) => ({ id: c.id, label: c.label, method: c.method, provider: c.provider, synced: c.backed_up, createdAt: c.created_at, lastUsedAt: c.last_used_at })) }); };
  // Adding or removing a way in. The password counts only while it still opens the login alone: where it is half of the
  // sign-in, it is not enough to take the other half away.
  let half = false;
  const proven = async (removing) => {
    if (!removing && Number(me.session_age) <= RECENT_SIGNIN_S) return true;
    if (b.proof) { const a = await assertion('verify', b.proof, me.id); if (!a.fail) return true; }
    half = !(await passwordAlone(me.id, await creds())); if (half) return false;
    const password = str(b.password, 200);
    if (!password || !(await gate('pw:' + me.username, 40)) || !(await gate('pw:again:' + me.id, 10))) return false;
    const u = await deps.rpc('mw_check_login', { p_username: me.username, p_password: password });
    return !!u && u.id === me.id;
  };
  const askAgain = async () => (half ? no(403, 'Confirm with Face ID or Touch ID on a device you already set up. Lost it? Ask an admin to reset your Face ID.', 'passkey') : no(403, 'Confirm it is you first.', b.password ? 'wrong' : 'confirm'));

  if (op === 'session') return signedIn(me);
  if (op === 'signout') { await deps.rpc('mw_session_close', { p_session: b.session }); return ok({}); }
  if (op === 'status') return status();
  if (op === 'verify_begin') {
    const list = await creds(); if (!list.length) return no(404, 'There is no passkey on your login yet.', 'none');
    return ok({ options: asked(await begin('verify', me.id), list) });
  }
  if (op === 'register_begin') {
    const list = await creds();
    if (list.length >= MAX_PASSKEYS) return no(400, 'You have ' + MAX_PASSKEYS + ' passkeys. Remove one first.');
    if (!(await proven(false))) return askAgain();
    return ok({ options: {
      challenge: await begin('register', me.id), rp: { id: C.rpId, name: C.rpName },
      user: { id: b64u(te.encode('mw:' + me.id)), name: me.username, displayName: me.name || me.username },
      pubKeyCredParams: [-7, -8, -257].map((alg) => ({ type: 'public-key', alg })), timeout: CHALLENGE_TTL_MS, attestation: 'none',
      authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
      excludeCredentials: list.map((c) => ({ type: 'public-key', id: c.id })), hints: ['client-device'],
    } });
  }
  if (op === 'register_finish') {
    let cd, ad, key; const cred = b.credential, r = cred && cred.response;
    try {
      cd = readClientData(r.clientDataJSON, 'webauthn.create', C.origins);
      ad = parseAuthData(cborDecode(unb64u(r.attestationObject)).value.get('authData'));
      key = await coseToSpki(ad.coseKey);
    } catch (e) { return UNREAD(); }
    if (!(await take(cd.challenge, 'register', me.id))) return no(400, 'That request expired. Try again.', 'expired');
    if (!equal(ad.rpIdHash, await sha256(C.rpId))) return BAD();
    if (!ad.up || !ad.uv) return no(400, 'Face ID, Touch ID or your device passcode is needed.');
    const id = b64u(ad.credId), provider = PROVIDERS[ad.aaguid] || '', method = METHODS.includes(b.method) ? b.method : 'Passkey';
    if (String(cred.id || '').replace(/=+$/, '') !== id) return UNREAD();
    const [there] = await deps.rest('GET', 'mw_passkeys?id=eq.' + enc(id) + '&select=id');
    if (there) return no(409, 'That passkey is already set up.');
    await deps.rest('POST', 'mw_passkeys', { id, user_id: me.id, public_key: key.spki, alg: key.alg, sign_count: ad.signCount, backed_up: ad.bs, provider, method, label: cleanLabel(b.label) || provider || 'Passkey',
      transports: (Array.isArray(r.transports) ? r.transports : []).filter((x) => /^[a-z-]{2,16}$/.test(String(x))).slice(0, 6), last_used_at: new Date(deps.now()).toISOString() });
    return status();
  }
  if (op === 'remove') {
    const id = str(b.id, 1400); if (!/^[A-Za-z0-9_-]{16,1400}$/.test(id)) return no(400, 'Which passkey?');
    if (!(await proven(true))) return askAgain();
    await deps.rest('DELETE', 'mw_passkeys?id=eq.' + enc(id) + '&user_id=eq.' + enc(me.id));
    if (!(await creds()).length) await deps.rest('DELETE', 'mw_password_alone?user_id=eq.' + enc(me.id));   // set up again = on again
    return status();
  }
  // The switch. Turning it on makes the login harder to open, so being signed in is enough. Turning it off needs the passkey.
  if (op === 'two_step') {
    if (typeof b.on !== 'boolean') return no(400, 'On or off?');
    const list = await creds(); if (!list.length) return no(400, 'Set up Face ID or Touch ID first.', 'none');
    if (!b.on && !(await passwordAlone(me.id, list))) {
      const a = b.proof ? await assertion('verify', b.proof, me.id) : null;
      if (!a) return no(403, 'Confirm with Face ID or Touch ID to switch this off.', 'passkey');
      if (a.fail) return a.fail;
      await deps.rest('POST', 'mw_password_alone', { user_id: me.id });
    }
    if (b.on) await deps.rest('DELETE', 'mw_password_alone?user_id=eq.' + enc(me.id));
    return status();
  }
  // A colleague lost their device. Admins only, with the admin's own passkey (or password, while it opens their login alone).
  if (op === 'reset') {
    const id = str(b.user, 128);
    if (me.role !== 'admin') return no(403, 'Only an admin can reset a sign-in.', 'admin');
    if (!id || id === me.id) return no(400, 'Use Your sign-in to change your own.');
    if (id === 'USR-000') return no(403, 'The master login cannot be reset here.', 'admin');
    if (!(await gate('reset:' + me.id, 20))) return LIMIT();
    if (!(await proven(true))) return askAgain();
    return ok({ removed: await deps.rpc('mw_passkey_reset', { p_user: id }) });
  }
  return no(400, 'Unknown request.');
}
