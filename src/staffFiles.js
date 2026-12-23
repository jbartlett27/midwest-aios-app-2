// STAFF FILES >> invoices, payment papers, credits, receipts and the Files tab (Dec 23 2026).
//
// These live in the private "staff-files" bucket. A saved file address opens nothing by itself: the app asks the database,
// as the signed-in person, for a link that works for ten minutes. Vendor catalogues and planner PDFs stay in the
// public "vendor-invoices" bucket, because the planner and customers open them without a sign-in.
//
//   isStaffFile(url)      is this one of ours that needs a sign-in? True for old saved addresses too.
//   openableUrl(url)      an address the browser can open right now.
//   fetchFile(url)        fetch, for either kind.
//   openStaffLinks(doc)   makes every ordinary <a href> to a staff file open through openableUrl.
import { SB, authFetch } from './session.js';

export const PRIVATE_BUCKET = 'staff-files';
const PUBLIC_BUCKET = 'vendor-invoices', OPEN_SECONDS = 600;
const OBJECT = '/storage/v1/object/';
const openToAll = (path) => /^(catalogs|planner)\//.test(path);

// Where an upload meant for `bucket` really goes, and the address to save for it.
export const homeOf = (bucket, path) => (bucket === PUBLIC_BUCKET && !openToAll(path) ? PRIVATE_BUCKET : bucket);
const encode = (path) => path.split('/').map(encodeURIComponent).join('/');
export const uploadUrl = (path) => SB + OBJECT + PRIVATE_BUCKET + '/' + encode(path);
export const savedUrl = (path) => SB + OBJECT + 'authenticated/' + PRIVATE_BUCKET + '/' + encode(path);

function pathOf(url) {
  if (typeof url !== 'string' || !url.startsWith(SB + OBJECT)) return null;
  try {
    const p = new URL(url).pathname, old = OBJECT + 'public/' + PUBLIC_BUCKET + '/', now = OBJECT + 'authenticated/' + PRIVATE_BUCKET + '/';
    if (p.startsWith(now)) return { path: decodeURIComponent(p.slice(now.length)), old: false };
    if (p.startsWith(old)) { const path = decodeURIComponent(p.slice(old.length)); return openToAll(path) ? null : { path, old: true }; }
  } catch (e) { }
  return null;
}
export const isStaffFile = (url) => !!pathOf(url);

export async function openableUrl(url, download) {
  const f = pathOf(url); if (!f) return url;
  const r = await authFetch(SB + OBJECT + 'sign/' + PRIVATE_BUCKET + '/' + encode(f.path), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expiresIn: OPEN_SECONDS }) });
  if (!r.ok) {
    // An old address whose file has not been moved yet still opens where it was.
    if (f.old && (r.status === 400 || r.status === 404)) return url;
    throw new Error('This file could not be opened just now. Try again.');
  }
  const d = await r.json(), signed = d && (d.signedURL || d.signedUrl);
  if (typeof signed !== 'string' || !signed.startsWith('/object/sign/')) throw new Error('This file could not be opened just now. Try again.');
  return SB + '/storage/v1' + signed + (download ? '&download=' + encodeURIComponent(download) : '');
}
export const fetchFile = async (url, init) => fetch(await openableUrl(url), init);

// The new tab is opened inside the click, so the browser does not block it, and gets its address a moment later.
export function openStaffLinks(doc = typeof document === 'undefined' ? null : document) {
  if (!doc || !doc.addEventListener) return () => {};
  const onClick = (e) => {
    if (e.type === 'auxclick' && e.button !== 1) return;
    const a = e.target && e.target.closest && e.target.closest('a[href]');
    if (!a || !isStaffFile(a.href)) return;
    e.preventDefault();
    const tab = window.open('', '_blank'); if (!tab) return;
    try { tab.opener = null; tab.document.title = 'Opening file'; tab.document.body.textContent = 'Opening file...'; } catch (err) { }
    openableUrl(a.href, a.hasAttribute('download') ? a.getAttribute('download') || 'file' : '').then(
      (url) => tab.location.replace(url),
      (err) => { try { tab.document.body.textContent = err.message; } catch (e2) { tab.close(); } });
  };
  doc.addEventListener('click', onClick, true); doc.addEventListener('auxclick', onClick, true);
  return () => { doc.removeEventListener('click', onClick, true); doc.removeEventListener('auxclick', onClick, true); };
}
