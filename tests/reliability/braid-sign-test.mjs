// The signing service (supabase/functions/mw-witness/core.js) with a made-up key: only DYFRENT's own signature, over these
// very seals, dated now, is ever kept.
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../../supabase/functions/mw-witness/core.js', import.meta.url), 'utf8');
const { checkLine, turn, KEYS } = await import('data:text/javascript;base64,' + Buffer.from(process.env.MUTATE ? src.replace(...JSON.parse(process.env.MUTATE)) : src).toString('base64'));
const sha = (b) => createHash('sha256').update(b).digest('hex');
const pair = () => { const k = generateKeyPairSync('ed25519'), raw = k.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32); return { priv: k.privateKey, raw, b64: raw.toString('base64url') }; };
// written from DYFRENT's description of the line, not from core.js
const mint = (k, of, t) => {
  const labeled = sha(Buffer.concat([Buffer.from('DYFRENT-LABELED-HASH-v1'), Buffer.from([0, 3, 0, 0, 32]), Buffer.from(of, 'hex'), Buffer.from([0, 24]), Buffer.from(t)]));
  const st = { schema: 'dyfrent-labeled-mint/1', label: '', in: 'text', of, t, labeled_hash: labeled, presence: 'no', key_id: 'dyfrent-proof-service-ed25519:' + sha(k.raw) };
  const said = '{' + Object.keys(st).sort().map((x) => JSON.stringify(x) + ':' + JSON.stringify(st[x])).join(',') + '}';
  return 'dyf1::' + labeled + '?t=' + t + '&in=text&of=' + of + '&presence=no&sig=' + sign(null, Buffer.from(said), k.priv).toString('base64url');
};
const REAL = 'dyf1::c82baf3580e0af987f36d60c6ea1d9a618c87b8873456c1dd509f1dd57a9f219?t=2026-12-23T20:56:03.649Z&in=text&of=ba9c736f19e7f60b7f6764adb0b7908c0a2b394e09b6c09863528c7f2bc86095&presence=no&sig=Gvs8BlBtN2FAAhapcBQIDm9OXpBHg_-wfCenFd_4WloiD3CrEOWQpjK2xjmA0Zadbhm_riVuQhq2G-to9_MwDQ';
const RO = 'ba9c736f19e7f60b7f6764adb0b7908c0a2b394e09b6c09863528c7f2bc86095';
assert.equal(KEYS.length, 1);
assert.equal(await checkLine(REAL, RO), '2026-12-23T20:56:03.649Z', 'a real line from DYFRENT checks with the pinned key');
const good = pair(), other = pair(), of = sha('heads'), T = Date.parse('2026-12-23T21:00:00.000Z'), t = new Date(T).toISOString(), K = [good.b64];
assert.equal(await checkLine(mint(good, of, t), of, K), t);
assert.equal(await checkLine(mint(other, of, t), of, K), null, 'another key');
assert.equal(await checkLine(mint(good, sha('x'), t), of, K), null, 'another hash');
assert.equal(await checkLine(mint(good, of, t).replace('21:00:00', '20:00:00'), of, K), null, 'another time');
const early = mint(good, of, '2026-12-23T20:00:00.000Z');
assert.equal(await checkLine(early.replace(/sig=.*/, mint(good, of, t).match(/sig=.*/)[0]), of, K), null, 'the signature of another time');
for (const junk of ['', null, undefined, 'dyf1', {}]) assert.equal(await checkLine(junk, of, K), null);

const run = async (over = {}) => { const kept = []; const r = await turn({ next: async () => ({ id: 7, of, again: [] }), keep: async (x) => { kept.push(x); }, mint: async (o) => mint(good, o, t), now: () => T + 2000, ...over }, K); return { r, kept }; };
let x = await run(); assert.equal(x.r.signed, true); assert.deepEqual(x.kept, [{ p_id: 7, p_line: mint(good, of, t), p_checked: 0, p_bad: [] }]);
x = await run({ next: async () => null, mint: () => assert.fail('not time yet') }); assert.equal(x.kept.length, 0);
for (const m of [async () => mint(other, of, t), async () => null, async () => { throw new Error('down'); }, async () => mint(good, of, '2026-12-23T19:00:00.000Z')]) { x = await run({ mint: m }); assert.equal(x.r.signed, false); assert.equal(x.kept[0].p_line, null); }
const a = [{ id: 1, of, line: mint(good, of, t) }, { id: 2, of, line: mint(other, of, t) }, { id: 3, of: sha('y'), line: mint(good, of, t) }];
x = await run({ next: async () => ({ id: 7, of, again: a }) }); assert.deepEqual(x.kept[0].p_bad, [2, 3]); assert.equal(x.kept[0].p_checked, 3);
console.log('braid signing service: all checks passed');
