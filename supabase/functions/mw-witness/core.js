// MIDWEST BRAID >> signed with DYFRENT's key. The rules, with no platform code, so the same file runs in the Supabase
// function (index.ts) and in tests/reliability/braid-sign-test.mjs. Database side: 20261223210000_braid_dyfrent_key.sql.
//
// Every 13 minutes the five strand heads become one SHA-256 and DYFRENT signs it at its public mint (dyfrent.app,
// op pe_mint; api/_labeled_hash.js there). The answer is a dyf1 line: DYFRENT's own clock and an Ed25519 signature by a
// key that exists only on DYFRENT's servers. Midwest never holds that key, so there is nothing here to steal or leak, and
// someone who owns the whole Midwest database still cannot make a line dated in the past. Only the hash is sent: no
// record, no name. A line is kept only if the signature checks out against the key pinned below.
export const MINT = 'https://www.dyfrent.app/api/ws?op=pe_mint';
// DYFRENT's published key (https://www.dyfrent.app/.well-known/dyfrent-proof-keys.json), pinned on purpose: a new key is
// added here by hand, never picked up from the network.
export const KEYS = ['PtXdBecihPZt93OKngsErAZwlV1GvKKjcF1NY7EQAJ8'];

const te = new TextEncoder();
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const unhex = (s) => Uint8Array.from(s.match(/../g) || [], (x) => parseInt(x, 16));
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const sha = async (b) => hex(await crypto.subtle.digest('SHA-256', b));
const LINE = /^dyf1::([0-9a-f]{64})\?t=(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)&in=text&of=([0-9a-f]{64})&presence=no&sig=([A-Za-z0-9_-]{86})$/;

// The labeled hash of a nameless text: tag, 0, kind 3, no name, the 32 byte content hash, the time.
const labeled = (of, t) => sha(new Uint8Array([...te.encode('DYFRENT-LABELED-HASH-v1'), 0, 3, 0, 0, 32, ...unhex(of), 0, 24, ...te.encode(t)]));

// Is this line really DYFRENT's signature over this hash? Gives its time, or null.
export async function checkLine(line, of, keys = KEYS) {
  const m = LINE.exec(String(line || ''));
  if (!m || m[3] !== of || (await labeled(of, m[2])) !== m[1]) return null;
  for (const k of keys) {
    const raw = unb64u(k), kid = 'dyfrent-proof-service-ed25519:' + (await sha(raw));
    const said = JSON.stringify({ in: 'text', key_id: kid, label: '', labeled_hash: m[1], of, presence: 'no', schema: 'dyfrent-labeled-mint/1', t: m[2] });
    const key = await crypto.subtle.importKey('raw', raw, { name: 'Ed25519' }, false, ['verify']);
    if (await crypto.subtle.verify({ name: 'Ed25519' }, key, unb64u(m[4]), te.encode(said))) return m[2];
  }
  return null;
}

// One turn. The caller has no say in it: the database decides whether it is time and what is signed.
// deps: next() >> null or { id, of, again: [{ id, of, line }] }, keep({ p_id, p_line, p_checked, p_bad }), mint(of), now()
export async function turn(deps, keys = KEYS) {
  const n = await deps.next();
  if (!n) return { ok: true, signed: false };
  const bad = [];
  for (const x of n.again || []) if (!(await checkLine(x.line, x.of, keys))) bad.push(x.id);
  let line = null;
  try {
    const got = await deps.mint(n.of), t = await checkLine(got, n.of, keys);
    if (t && Math.abs(Date.parse(t) - deps.now()) < 5 * 60 * 1000) line = got;
  } catch (e) { /* DYFRENT did not answer: the next turn signs everything since */ }
  await deps.keep({ p_id: n.id, p_line: line, p_checked: (n.again || []).length, p_bad: bad });
  return { ok: true, signed: !!line };
}
