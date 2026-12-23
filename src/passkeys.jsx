// FACE ID, TOUCH ID AND PASSKEYS >> the screens (J, Dec 23 2026; DYFRENT src/Passkeys.jsx is the model).
//
//   PasskeyButton   on the sign-in screen: sign in with Face ID or Touch ID, no username or password
//   SecondStep      after the right password (or Google): the Face ID or Touch ID that has to follow once one is set up
//   PasskeySetup    for each person until they have one: a card that pops up after signing in, and a "Finish setup" row at
//                   the top of every page that opens and closes. Both are gone for good once a passkey is set up.
//   PasskeyManager  the key button in the top bar: this person's passkeys, add another device, remove a lost one, and the
//                   switch "Always ask for Face ID or Touch ID", on for everyone who has set one up
//   ResetPasskey    Users & Permissions: an admin gives a colleague who lost their device a way back in
//   DatabaseSeal    under that list, for admins: is every record still as it was sealed, and is every key remembered
//
// The passkey is made and kept by the person's own device (iCloud Keychain, Google, Windows Hello). Midwest keeps a public
// key only. Once one is set up, the password alone does not open the login; an admin's reset is the way back in.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { SB, authCall, authFetch, openSession, sessionToken } from './session.js';

const TEAL = '#2dd4bf', FONT = "'Satoshi',sans-serif";
const LATER_KEY = 'mw_passkey_later';   // + person: the card was closed on this tab

const toBuf = (s) => { const t = String(s).replace(/-/g, '+').replace(/_/g, '/'), bin = atob(t + '==='.slice((t.length + 3) % 4)); return Uint8Array.from(bin, (c) => c.charCodeAt(0)).buffer; };
const toText = (buf) => { let s = ''; for (const x of new Uint8Array(buf)) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
export const passkeysHere = () => { try { return window.isSecureContext !== false && !!window.PublicKeyCredential && !!(navigator.credentials && navigator.credentials.create && navigator.credentials.get); } catch (e) { return false; } };
const touchMac = () => /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;   // an iPad calls itself a Mac
export function bioWord() {
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  if (/iPhone|iPad|iPod/.test(ua) || touchMac()) return 'Face ID';
  if (/Macintosh|Mac OS X/.test(ua)) return 'Touch ID';
  if (/Android/.test(ua)) return 'Fingerprint';
  if (/Windows/.test(ua)) return 'Windows Hello';
  return 'Passkey';
}
const deviceName = () => { const ua = navigator.userAgent || ''; return /iPad/.test(ua) || touchMac() ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Macintosh/.test(ua) ? 'Mac' : /Android/.test(ua) ? 'Android phone' : /Windows/.test(ua) ? 'Windows PC' : 'This device'; };
const named = (w) => (w === 'Passkey' ? 'a passkey' : w === 'Fingerprint' ? 'your fingerprint' : w);

// What a browser's refusal means, in words a person reads. '' = they closed it themselves, so nothing is wrong.
const whyNot = (e) => {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'AbortError') return '';
  if (n === 'InvalidStateError') return 'This device already has a passkey for your Midwest login.';
  if (n === 'SecurityError') return 'Passkeys work at midwestaios.com only. Open it there and try again.';
  if (n === 'NotSupportedError' || n === 'ConstraintError') return 'This device cannot make a passkey. Turn on a screen lock, Face ID or Touch ID first.';
  return 'That did not finish. Try again.';
};
const packed = (c) => {
  const r = c.response, out = { id: c.id, response: { clientDataJSON: toText(r.clientDataJSON) } };
  if (r.attestationObject) { out.response.attestationObject = toText(r.attestationObject); try { out.response.transports = r.getTransports ? r.getTransports() : []; } catch (e) { out.response.transports = []; } }
  if (r.authenticatorData) { out.response.authenticatorData = toText(r.authenticatorData); out.response.signature = toText(r.signature); }
  return out;
};
const ids = (list) => (list || []).map((x) => ({ ...x, id: toBuf(x.id) }));
const ask = async (o) => packed(await navigator.credentials.get({ publicKey: { ...o, challenge: toBuf(o.challenge), allowCredentials: ids(o.allowCredentials) } }));

// { user } or { error } ('' when the person closed the prompt). options: the ones a right password was answered with.
export async function passkeySignIn(options, extra) {
  let o = options; if (!o) { const b = await authCall('login_begin'); if (!b.ok) return { error: b.error }; o = b.options; }
  let credential; try { credential = await ask(o); } catch (e) { return { error: whyNot(e), closed: true }; }
  const a = await authCall('login_finish', { credential });
  return a.ok && a.user && a.token ? { user: openSession({ ...a, user: { ...a.user, ...extra } }) } : { error: a.error || 'That did not finish. Try again.', expired: a.code === 'expired' };
}
const signOf = (r) => ({ passkeys: r.passkeys, twoStep: r.twoStep });   // what the screens below hold
// { sign } done, { confirm: true } the password (or a passkey already here) is needed first,
// { passkey: true } only a passkey already here will do, or { error }
export async function passkeyAdd({ password, proof } = {}) {
  const session = sessionToken();
  const b = await authCall('register_begin', { session, password, proof });
  if (!b.ok) return b.code === 'passkey' ? { passkey: true, error: b.error } : b.code === 'confirm' || b.code === 'wrong' ? { confirm: true, error: b.code === 'wrong' ? 'That password did not match.' : '' } : { error: b.error };
  const o = b.options; let c;
  try { c = await navigator.credentials.create({ publicKey: { ...o, challenge: toBuf(o.challenge), user: { ...o.user, id: toBuf(o.user.id) }, excludeCredentials: ids(o.excludeCredentials) } }); }
  catch (e) { return { error: whyNot(e) }; }
  const f = await authCall('register_finish', { session, credential: packed(c), method: bioWord(), label: deviceName() });
  return f.ok ? { sign: signOf(f) } : { error: f.error };
}
async function proveWithPasskey() {
  const b = await authCall('verify_begin', { session: sessionToken() }); if (!b.ok) return null;
  try { return await ask(b.options); } catch (e) { return null; }
}

// ── the look ──
const BTN = { minHeight: 46, padding: '0 20px', borderRadius: 12, border: 'none', background: 'linear-gradient(135deg,#2dd4bf,#14b8a6)', color: '#000', fontSize: 15, fontWeight: 700, cursor: 'pointer', fontFamily: FONT, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 10 };
const QUIET = { ...BTN, background: 'transparent', border: '1px solid rgba(255,255,255,0.14)', color: '#c4c4c4', fontWeight: 500 };
const INPUT = { width: '100%', padding: '13px 15px', background: 'rgba(0,0,0,0.5)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 12, color: '#f0f0f0', fontSize: 16, fontFamily: FONT, boxSizing: 'border-box' };
const Alert = ({ children }) => (children ? <div role="alert" style={{ fontSize: 13, lineHeight: 1.5, color: '#f87171', marginTop: 12 }}>{children}</div> : null);

export function BioIcon({ s = 22, word = bioWord() }) {
  const p = { width: s, height: s, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
  if (word === 'Face ID') return <svg {...p}><path d="M3 8V6a3 3 0 0 1 3-3h2M16 3h2a3 3 0 0 1 3 3v2M21 16v2a3 3 0 0 1-3 3h-2M8 21H6a3 3 0 0 1-3-3v-2M8.5 9v1.5M15.5 9v1.5M12 9v4h-1M8.8 15.5a4.6 4.6 0 0 0 6.4 0" /></svg>;
  if (word === 'Touch ID' || word === 'Fingerprint') return <svg {...p}><path d="M5 8.5A8 8 0 0 1 19 9M4 13a8 8 0 0 1 .3-2.2M20 12.5c0 2-.2 3.6-.6 5M8 19.5c.8-1.6 1.2-3.4 1.2-6.5a2.8 2.8 0 0 1 5.6 0c0 3.4-.4 5.8-1.3 8M5.3 17c.6-1.2.8-2.4.8-4a5.9 5.9 0 0 1 11.8 0c0 2.6-.2 4.8-.8 6.9M12 13c0 3.5-.4 5.7-1.3 7.8" /></svg>;
  return <svg {...p}><circle cx="8" cy="9" r="4.5" /><path d="M11.5 12 20 20.5M17 17.5l2-2M14.5 15l1.5-1.5" /></svg>;
}

export function PasskeyButton({ onUser, onError }) {
  const [busy, setBusy] = useState(false); const word = bioWord();
  if (!passkeysHere()) return null;
  const go = async () => { setBusy(true); onError(''); const r = await passkeySignIn(); setBusy(false); if (r.user) onUser(r.user); else if (r.error) onError(r.error); };
  return <div style={{ marginBottom: 18 }}>
    <button type="button" id="passkeyBtn" disabled={busy} onClick={go} style={{ ...BTN, width: '100%', minHeight: 52, background: 'rgba(45,212,191,0.1)', border: '1px solid rgba(45,212,191,0.55)', color: '#f0f0f0', opacity: busy ? 0.6 : 1 }}>
      <span style={{ color: TEAL, display: 'inline-flex' }}><BioIcon /></span>{busy ? 'Waiting for your device...' : 'Sign in with ' + named(word)}
    </button>
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 18 }}><div style={{ flex: 1, height: 1, background: 'rgba(255,255,255,0.08)' }} /><span style={{ fontSize: 12, color: '#8a8a8a' }}>or use your password</span><div style={{ flex: 1, height: 1, background: 'rgba(255,255,255,0.08)' }} /></div>
  </div>;
}

// The password was right. Nobody is signed in until the device answers too.
export function SecondStep({ options, extra, auto, onUser, onCancel }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [over, setOver] = useState(false), once = useRef(false); const word = bioWord(), can = passkeysHere();
  const go = async () => { setBusy(true); setErr(''); const r = await passkeySignIn(options, extra); setBusy(false); if (r.user) onUser(r.user); else { setErr(r.expired ? 'That took too long. Start again.' : r.error); setOver(!!r.expired); } };
  useEffect(() => { if (auto && can && !once.current) { once.current = true; go(); } }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  return <div id="mw-second">
    <div style={{ width: 60, height: 60, borderRadius: 18, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(45,212,191,0.12)', color: TEAL, marginBottom: 16 }}><BioIcon s={32} /></div>
    <div style={{ fontSize: 18, fontWeight: 700, color: '#f0f0f0' }}>Now confirm it is you</div>
    <div style={{ fontSize: 14, lineHeight: 1.6, color: '#a3a3a3', margin: '6px 0 20px' }}>{can ? 'Your login also needs ' + named(word) + '. On a new computer, choose your phone when it asks and scan the code.' : 'Your login also needs Face ID or Touch ID, and this browser cannot ask for it. Open midwestaios.com on a device you set up.'}</div>
    {can && !over && <button type="button" disabled={busy} onClick={go} style={{ ...BTN, width: '100%', minHeight: 52, opacity: busy ? 0.6 : 1 }}><BioIcon />{busy ? 'Waiting for your device...' : 'Continue with ' + named(word)}</button>}
    <Alert>{err}</Alert>
    <button type="button" onClick={onCancel} style={{ ...QUIET, width: '100%', marginTop: 10, border: 'none' }}>{over ? 'Start again' : 'Back'}</button>
    <div style={{ fontSize: 12, lineHeight: 1.6, color: '#8a8a8a', marginTop: 12 }}>Lost your device? Ask a Midwest admin to open Users &amp; Permissions and reset your Face ID.</div>
  </div>;
}

// The one step that makes a passkey, wherever it is shown. onDone gets the new list.
function AddPasskey({ first, onDone, label }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [confirm, setConfirm] = useState(false), [pw, setPw] = useState('');
  const go = async (e) => {
    if (e) e.preventDefault(); if (busy) return; setBusy(true); setErr('');
    let r = await passkeyAdd(confirm ? { password: pw } : {});
    if ((r.confirm || r.passkey) && !confirm && !first) { const proof = await proveWithPasskey(); if (proof) r = await passkeyAdd({ proof }); }
    setBusy(false); setPw('');
    if (r.sign) { setConfirm(false); onDone(r.sign); } else { if (r.confirm) setConfirm(true); setErr(r.error || ''); }
  };
  return <form onSubmit={go} style={{ margin: 0 }}>
    {confirm && <div style={{ marginBottom: 12 }}><label htmlFor="mw-pk-pw" style={{ display: 'block', fontSize: 13, color: '#c4c4c4', marginBottom: 6 }}>Enter your Midwest password once, so we know it is you</label><input id="mw-pk-pw" type="password" autoFocus autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} style={INPUT} /></div>}
    <button type="submit" disabled={busy || (confirm && !pw)} style={{ ...BTN, width: '100%', opacity: busy || (confirm && !pw) ? 0.6 : 1 }}><BioIcon s={20} />{busy ? 'Follow the prompt on your device...' : label || 'Set up ' + named(bioWord())}</button>
    <Alert>{err}</Alert>
  </form>;
}

const Dialog = ({ title, onClose, children }) => {
  const box = useRef(null), close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const before = document.activeElement; if (box.current) box.current.focus();
    const key = (e) => {
      if (e.key === 'Escape') return close.current();
      if (e.key !== 'Tab' || !box.current) return;
      const f = [...box.current.querySelectorAll('button:not(:disabled),input')]; if (!f.length) return;
      const edge = e.shiftKey ? f[0] : f[f.length - 1];
      if (document.activeElement === edge || document.activeElement === box.current) { e.preventDefault(); (e.shiftKey ? f[f.length - 1] : f[0]).focus(); }
    };
    document.addEventListener('keydown', key); return () => { document.removeEventListener('keydown', key); if (before && before.focus) before.focus(); };
  }, []);
  return <div style={{ position: 'fixed', inset: 0, zIndex: 100000, background: 'rgba(0,0,0,0.72)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div ref={box} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} style={{ width: '100%', maxWidth: 440, maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto', boxSizing: 'border-box', background: '#111111', border: '1px solid rgba(45,212,191,0.35)', borderRadius: 22, padding: 26, outline: 'none', fontFamily: FONT, color: '#f0f0f0', boxShadow: '0 24px 80px rgba(0,0,0,0.6)' }}>{children}</div>
  </div>;
};
const WHY = ['Sign in with a look or a touch. No username, no password to type.', 'Your face or fingerprint never leaves your device. Midwest never sees it.', 'From then on a stolen password is not enough to get in. Lose the device? An admin can reset it for you.'];

export function usePasskeys(user) {
  const [sign, setSign] = useState(null); const id = user ? user.id : '';
  const load = useCallback(async () => { const r = await authCall('status', { session: sessionToken() }); if (r.ok && Array.isArray(r.passkeys)) setSign(signOf(r)); }, []);
  useEffect(() => { setSign(null); if (id) load(); }, [id, load]);
  return [sign, setSign];
}

export function PasskeySetup({ user, passkeys: sign, setPasskeys }) {
  const passkeys = sign && sign.passkeys;
  const laterKey = LATER_KEY + ':' + user.id;
  const [card, setCard] = useState(() => { try { return sessionStorage.getItem(laterKey) !== '1'; } catch (e) { return true; } });
  const [open, setOpen] = useState(false), [done, setDone] = useState(false);
  const word = bioWord();
  const later = () => { setCard(false); try { sessionStorage.setItem(laterKey, '1'); } catch (e) { } };
  const finish = (s) => { setCard(false); setDone(true); setPasskeys(s); };
  useEffect(() => { if (!done) return undefined; const t = setTimeout(() => setDone(false), 6000); return () => clearTimeout(t); }, [done]);
  if (done) return <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 18px', marginBottom: 16, borderRadius: 14, background: 'rgba(45,212,191,0.1)', border: '1px solid rgba(45,212,191,0.4)', color: '#f0f0f0', fontSize: 14, fontFamily: FONT }}><span style={{ color: TEAL, display: 'inline-flex' }}><BioIcon /></span>You are set. From now on your login needs {named(word)}, even with the right password.</div>;
  if (!passkeysHere() || !Array.isArray(passkeys) || passkeys.length) return null;
  return <>
    {card && <Dialog title={'Set up ' + named(word)} onClose={later}>
      <div style={{ width: 64, height: 64, borderRadius: 20, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(45,212,191,0.12)', color: TEAL, marginBottom: 18 }}><BioIcon s={34} /></div>
      <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: -0.4 }}>Sign in with {named(word)}</div>
      <div style={{ fontSize: 14, color: '#a3a3a3', marginTop: 6 }}>It takes about ten seconds and keeps your Midwest records safer.</div>
      <ul style={{ listStyle: 'none', padding: 0, margin: '18px 0 22px', display: 'grid', gap: 10 }}>{WHY.map((w) => <li key={w} style={{ display: 'flex', gap: 10, fontSize: 14, lineHeight: 1.5, color: '#d4d4d4' }}><span aria-hidden="true" style={{ color: TEAL }}>&gt;&gt;</span><span>{w}</span></li>)}</ul>
      <AddPasskey first onDone={finish} />
      <button type="button" onClick={later} style={{ ...QUIET, width: '100%', marginTop: 10, border: 'none' }}>Not now</button>
    </Dialog>}
    <section style={{ marginBottom: 16, borderRadius: 14, background: '#111111', border: '1px solid rgba(45,212,191,0.3)', fontFamily: FONT }}>
      <button type="button" aria-expanded={open} aria-controls="mw-pk-setup" onClick={() => setOpen((x) => !x)} style={{ width: '100%', minHeight: 52, display: 'flex', alignItems: 'center', gap: 12, padding: '10px 18px', background: 'transparent', border: 'none', color: '#f0f0f0', fontSize: 14, fontFamily: FONT, cursor: 'pointer', textAlign: 'left' }}>
        <span style={{ color: TEAL, display: 'inline-flex' }}><BioIcon /></span><span style={{ flex: 1, minWidth: 0 }}><b style={{ fontWeight: 700 }}>Finish your setup</b><span style={{ color: '#a3a3a3' }}> &gt;&gt; turn on {named(word)}</span></span>
        <span aria-hidden="true" style={{ color: TEAL, transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }}>&gt;</span>
      </button>
      {open && <div id="mw-pk-setup" style={{ padding: '4px 18px 18px', maxWidth: 440 }}><div style={{ fontSize: 13, lineHeight: 1.6, color: '#a3a3a3', marginBottom: 14 }}>{WHY[0]} {WHY[1]} {WHY[2]}</div><AddPasskey first onDone={finish} /></div>}
    </section>
  </>;
}

// Only the database knows who is an admin: everyone else gets no answer here and sees nothing.
function DatabaseSeal() {
  const [s, setS] = useState(null);
  useEffect(() => { let on = true;
    authFetch(SB + '/rest/v1/rpc/mw_braid_status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      .then((r) => (r.ok ? r.json() : null)).then((v) => { if (on && v && Array.isArray(v.strands)) setS(v); }).catch(() => {});
    return () => { on = false; }; }, []);
  if (!s) return null;
  const mins = Math.max(0, Math.round((Date.now() - new Date(s.at).getTime()) / 60000)), late = mins > 45, good = s.ok && !late;
  const ago = (t) => { const m = Math.max(0, Math.round((Date.now() - new Date(t).getTime()) / 60000)); return m < 1 ? 'just now' : m < 120 ? m + ' min ago' : Math.round(m / 60) + ' hours ago'; };
  const signed = s.signed && s.signed.at ? ' Signed with the DYFRENT key ' + ago(s.signed.at) + '.' : '';
  return <section aria-label="Database seal" style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid rgba(255,255,255,0.07)' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 14, fontWeight: 600 }}><span>Database seal</span><span style={{ color: good ? TEAL : '#f87171' }}>{late ? 'Check is late' : s.ok ? 'All whole' : 'Needs a look'}</span></div>
    <div aria-hidden="true" style={{ display: 'flex', gap: 4, margin: '12px 0' }}>{s.strands.map((x, i) => <span key={i} style={{ flex: 1, height: 4, borderRadius: 2, background: x.whole ? TEAL : '#f87171' }} />)}</div>
    <div style={{ fontSize: 12, lineHeight: 1.6, color: '#8a8a8a' }}>{Number(s.records || 0).toLocaleString()} records on five strands, last checked {ago(s.at)}. {s.keys} of {s.people} sign-ins remembered.{signed}{s.ok ? '' : ' Something was changed outside the app' + (s.trouble.length ? ' in ' + s.trouble.join(', ') : '') + '. Tell J.'}</div>
  </section>;
}

const day = (s) => { try { return new Date(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); } catch (e) { return ''; } };
export function PasskeyManager({ passkeys: sign, setPasskeys }) {
  const passkeys = sign && sign.passkeys, two = !!sign && sign.twoStep === true;
  const [open, setOpen] = useState(false), [gone, setGone] = useState(''), [pw, setPw] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  if (!passkeysHere() || !Array.isArray(passkeys)) return null;
  const drop = async (e) => {
    e.preventDefault(); if (busy) return; setBusy(true); setErr('');
    const proof = two ? await proveWithPasskey() : undefined; if (proof === null) { setBusy(false); return; }
    const r = await authCall('remove', { session: sessionToken(), id: gone, ...(two ? { proof } : { password: pw }) }); setBusy(false); setPw('');
    if (r.ok) { setPasskeys(signOf(r)); setGone(''); } else setErr(r.code === 'wrong' ? 'That password did not match.' : r.error);
  };
  const flip = async () => {
    if (busy) return; setBusy(true); setErr('');
    const proof = two ? await proveWithPasskey() : undefined; if (proof === null) { setBusy(false); return; }
    const r = await authCall('two_step', { session: sessionToken(), on: !two, proof }); setBusy(false);
    if (r.ok) setPasskeys(signOf(r)); else setErr(r.error);
  };
  return <>
    <button type="button" aria-label="Your sign-in and passkeys" title="Your sign-in and passkeys" onClick={() => setOpen(true)} style={{ width: 32, height: 32, borderRadius: 8, border: '1px solid rgba(255,255,255,0.08)', background: 'transparent', color: passkeys.length ? TEAL : '#8a8a8a', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}><BioIcon s={17} word="Passkey" /></button>
    {open && <Dialog title="Your sign-in" onClose={() => { setOpen(false); setGone(''); setErr(''); }}>
      <div style={{ fontSize: 20, fontWeight: 700 }}>Your sign-in</div>
      <div style={{ fontSize: 13, lineHeight: 1.6, color: '#a3a3a3', margin: '6px 0 18px' }}>Each of these signs in to your Midwest login. Remove one if you lose the device.</div>
      {passkeys.length > 0 && typeof sign.twoStep === 'boolean' && <button type="button" role="switch" aria-checked={two} aria-label="Always ask for Face ID or Touch ID" disabled={busy} onClick={flip} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 14, padding: '14px 16px', marginBottom: 16, borderRadius: 14, background: two ? 'rgba(45,212,191,0.08)' : 'transparent', border: '1px solid ' + (two ? 'rgba(45,212,191,0.4)' : 'rgba(255,255,255,0.14)'), color: '#f0f0f0', fontFamily: FONT, textAlign: 'left', cursor: 'pointer', opacity: busy ? 0.6 : 1 }}>
        <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: 'block', fontSize: 14, fontWeight: 600 }}>Always ask for Face ID or Touch ID</span><span style={{ display: 'block', fontSize: 12, lineHeight: 1.5, color: '#a3a3a3', marginTop: 3 }}>{two ? 'On. The right password is not enough by itself.' : 'Off. Anyone with your password can sign in as you.'}</span></span>
        <span aria-hidden="true" style={{ width: 44, height: 26, borderRadius: 13, flexShrink: 0, background: two ? TEAL : '#333', position: 'relative', transition: 'background 0.2s' }}><span style={{ position: 'absolute', top: 3, left: two ? 21 : 3, width: 20, height: 20, borderRadius: 10, background: two ? '#000' : '#a3a3a3', transition: 'left 0.2s' }} /></span>
      </button>}
      {!gone && <Alert>{err}</Alert>}
      {passkeys.map((p) => <div key={p.id} style={{ padding: '12px 0', borderTop: '1px solid rgba(255,255,255,0.07)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}><span style={{ color: TEAL, display: 'inline-flex' }}><BioIcon word={p.method} /></span>
          <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 14, fontWeight: 600, overflowWrap: 'anywhere' }}>{p.label} &gt;&gt; {p.method}</div><div style={{ fontSize: 12, color: '#8a8a8a' }}>Added {day(p.createdAt)}{p.lastUsedAt ? ', last used ' + day(p.lastUsedAt) : ''}</div></div>
          <button type="button" onClick={() => { setGone(gone === p.id ? '' : p.id); setErr(''); }} style={{ ...QUIET, minHeight: 36, fontSize: 13, padding: '0 12px' }}>{gone === p.id ? 'Keep' : 'Remove'}</button></div>
        {gone === p.id && <form onSubmit={drop} style={{ marginTop: 12 }}>{two ? <div style={{ fontSize: 13, color: '#c4c4c4' }}>Your device asks for {named(bioWord())} first.{passkeys.length === 1 ? ' This is your only one: after it is gone, your password opens your login by itself.' : ''}</div> : <><label htmlFor="mw-pk-rm" style={{ display: 'block', fontSize: 13, color: '#c4c4c4', marginBottom: 6 }}>Enter your Midwest password to remove it</label><input id="mw-pk-rm" type="password" autoFocus autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} style={INPUT} /></>}<button type="submit" disabled={busy || (!two && !pw)} style={{ ...QUIET, width: '100%', marginTop: 10, borderColor: 'rgba(248,113,113,0.5)', color: '#f87171', opacity: busy || (!two && !pw) ? 0.6 : 1 }}>Remove this passkey</button><Alert>{err}</Alert></form>}
      </div>)}
      <div style={{ marginTop: 18 }}><AddPasskey first={!passkeys.length} onDone={setPasskeys} label={passkeys.length ? 'Add this device' : ''} /></div>
      <DatabaseSeal />
      <button type="button" onClick={() => { setOpen(false); setGone(''); setErr(''); }} style={{ ...QUIET, width: '100%', marginTop: 10, border: 'none' }}>Close</button>
    </Dialog>}
  </>;
}

// Users & Permissions >> one person. The server checks that this is an admin, and asks for the admin's own passkey.
export function ResetPasskey({ user, notify }) {
  const [open, setOpen] = useState(false), [ask, setAsk] = useState(false), [pw, setPw] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const go = async (e) => {
    e.preventDefault(); if (busy) return; setBusy(true); setErr('');
    const send = (more) => authCall('reset', { session: sessionToken(), user: user.id, ...more });
    let r = await send(ask ? { password: pw } : {}); setPw('');
    if (r.code === 'passkey') { const proof = await proveWithPasskey(); if (!proof) { setBusy(false); return; } r = await send({ proof }); }
    setBusy(false);
    if (r.ok) { setOpen(false); setAsk(false); notify(r.removed ? user.name + ' can sign in with the password now, and set up Face ID or Touch ID again' : user.name + ' had no Face ID or Touch ID set up. Any open sign-ins were ended'); return; }
    if (r.code === 'confirm') { setAsk(true); return; }
    setErr(r.code === 'wrong' ? 'That password did not match.' : r.error);
  };
  return <div style={{ marginTop: 10, fontFamily: FONT }}>
    <button type="button" aria-expanded={open} onClick={() => { setOpen(!open); setErr(''); }} style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #333', background: 'transparent', color: '#a3a3a3', fontSize: 11, cursor: 'pointer', fontFamily: 'inherit' }}>Reset Face ID or Touch ID</button>
    {open && <form onSubmit={go} style={{ marginTop: 10, maxWidth: 440 }}>
      <div style={{ fontSize: 13, lineHeight: 1.6, color: '#a3a3a3', marginBottom: 10 }}>For a lost or replaced device. {user.name} is signed out everywhere, signs in with the password alone once, and sets up the new device. Only do this when you know it is really them asking.</div>
      {ask && <input type="password" aria-label="Your own Midwest password" placeholder="Your own Midwest password" autoComplete="current-password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} style={{ ...INPUT, marginBottom: 10 }} />}
      <button type="submit" disabled={busy || (ask && !pw)} style={{ ...QUIET, minHeight: 40, fontSize: 13, borderColor: 'rgba(248,113,113,0.5)', color: '#f87171', opacity: busy || (ask && !pw) ? 0.6 : 1 }}>{busy ? 'Working...' : 'Reset for ' + user.name}</button>
      <Alert>{err}</Alert>
    </form>}
  </div>;
}
