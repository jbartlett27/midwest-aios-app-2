// Furniture Planner attachments (midwestaios.com/plan, "+" in the chat): floor plans, photos, drawings and documents a
// customer adds to their planning quote. Shared by the planner page, its server (api/plan.js) and the Prospects page.
//
// Files go straight from the browser into the private "planner-attachments" bucket (supabase/migrations/
// 20261214070000_planner_attachments.sql). The public key may upload a new file into planner/<date>/<32 hex>/<name>
// and download one file by its exact path; it can never list, change or delete. The random folder is the capability.
export const SB = 'https://kogjthgceejpzxnekprr.supabase.co';
export const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtvZ2p0aGdjZWVqcHp4bmVrcHJyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzMyODgyODUsImV4cCI6MjA4ODg2NDI4NX0.W0bhVfPNjCPYKzs6KpIeYaXk5epKRbLmDzgSN8NEjHo';
export const BUCKET = 'planner-attachments';
export const MAX_FILE_BYTES = 25 * 1024 * 1024;   // the bucket's own limit is the same
export const MAX_FILES = 10;                       // per plan
export const PATH_RE = /^planner\/\d{4}-\d{2}-\d{2}\/[0-9a-f]{32}\/[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

// The only types the bucket takes, by file extension (browsers often send no type for drawings).
const BY_EXT = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif',
  pdf: 'application/pdf', dwg: 'image/vnd.dwg', dxf: 'image/vnd.dxf',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  csv: 'text/csv', txt: 'text/plain',
};
export const TYPES = [...new Set(Object.values(BY_EXT))];
export const ACCEPT = Object.keys(BY_EXT).map((e) => '.' + e).join(',') + ',image/*,application/pdf';
const ext = (name) => { const m = /\.([A-Za-z0-9]{1,5})$/.exec(String(name || '')); return m ? m[1].toLowerCase() : ''; };

// The type a file is stored as, or '' when the planner does not take it.
export function fileType(name, type) {
  const byExt = BY_EXT[ext(name)];
  if (byExt) return byExt;
  const t = String(type || '').toLowerCase();
  if (t === 'image/jpg') return 'image/jpeg';
  return TYPES.includes(t) ? t : '';
}

// A storage-safe file name that keeps its extension: "Room 104 (final).PDF" becomes "Room-104-final.pdf".
export function safeName(name) {
  const e = ext(name);
  let base = String(name || '').replace(/\.[A-Za-z0-9]{1,5}$/, '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-').replace(/[-.]{2,}/g, '-').replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
  const tail = e ? '.' + e : '';
  base = (base || 'file').slice(0, 100 - tail.length);
  return base + tail;
}

const hex = (n) => Array.from((globalThis.crypto || {}).getRandomValues ? globalThis.crypto.getRandomValues(new Uint8Array(n)) : new Uint8Array(n).map(() => Math.floor(Math.random() * 256)), (b) => b.toString(16).padStart(2, '0')).join('');
export function newPath(name, now = new Date()) {
  return 'planner/' + now.toISOString().slice(0, 10) + '/' + hex(16) + '/' + safeName(name);
}

// What a customer may say about a file before it is accepted: '' when it is fine.
export function rejectReason(file) {
  if (!fileType(file && file.name, file && file.type)) return (file && file.name ? file.name + ': ' : '') + 'this type of file cannot be attached. Use a PDF, an image, a CAD drawing (DWG or DXF) or an Office document.';
  if (!(Number(file.size) > 0)) return file.name + ' is empty.';
  if (Number(file.size) > MAX_FILE_BYTES) return file.name + ' is larger than 25 MB. Please attach a smaller copy.';
  return '';
}

const clip = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, n);
// Attachments as the server keeps them: only real planner paths, a clean name, a known type and a size. Repeats go.
export function cleanAttachments(list) {
  const seen = new Set(); const out = [];
  for (const f of Array.isArray(list) ? list : []) {
    if (!f || typeof f !== 'object' || !PATH_RE.test(String(f.path || '')) || seen.has(f.path)) continue;
    const type = fileType(f.path, f.type);
    if (!type) continue;
    seen.add(f.path);
    out.push({ path: f.path, name: clip(f.name, 140) || f.path.split('/').pop(), type, size: Math.max(0, Math.min(MAX_FILE_BYTES, Math.round(Number(f.size) || 0))) });
    if (out.length >= MAX_FILES) break;
  }
  return out;
}

export const uploadUrl = (path) => SB + '/storage/v1/object/' + BUCKET + '/' + path;
export const downloadUrl = (path) => SB + '/storage/v1/object/authenticated/' + BUCKET + '/' + path;
export const authHeaders = { apikey: ANON, Authorization: 'Bearer ' + ANON };

export function kindOf(type) {
  const t = String(type || '');
  if (/^image\/(jpeg|png|webp|gif|heic|heif)$/.test(t)) return 'image';
  if (t === 'application/pdf') return 'pdf';
  if (/dwg|dxf/.test(t)) return 'drawing';
  if (/sheet|excel|csv/.test(t)) return 'sheet';
  if (/presentation|powerpoint/.test(t)) return 'slides';
  return 'doc';
}
export const KIND_LABEL = { image: 'Image', pdf: 'PDF', drawing: 'Drawing', sheet: 'Spreadsheet', slides: 'Slides', doc: 'Document' };
export function sizeLabel(bytes) {
  const b = Number(bytes) || 0;
  if (b >= 1024 * 1024) return (b / 1024 / 1024).toFixed(b >= 10 * 1024 * 1024 ? 0 : 1) + ' MB';
  return Math.max(1, Math.round(b / 1024)) + ' KB';
}

// Opens a stored attachment in a new tab (or downloads it when the browser cannot show the type).
// The tab is opened at the tap, so no browser blocks it, then pointed at the file once it arrives.
export async function openAttachment(file, fetcher = fetch) {
  let tab = null; try { tab = window.open('', '_blank'); } catch (e) { tab = null; }
  try {
    const r = await fetcher(downloadUrl(file.path), { headers: authHeaders });
    if (!r.ok) throw new Error('download ' + r.status);
    const blob = new Blob([await r.arrayBuffer()], { type: file.type || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const showable = /^image\/(jpeg|png|webp|gif)$|^application\/pdf$|^text\/plain$/.test(file.type || '');
    if (tab && !tab.closed && showable) tab.location.href = url;
    else {
      if (tab && !tab.closed) tab.close();
      const a = document.createElement('a'); a.href = url; a.download = file.name || 'attachment'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
    }
    setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
    return true;
  } catch (e) { if (tab && !tab.closed) tab.close(); return false; }
}

// Uploads one file with progress (0..1). Resolves to the attachment record, or rejects with a plain reason.
export function uploadAttachment(file, onProgress, path = newPath(file.name)) {
  const type = fileType(file.name, file.type);
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', uploadUrl(path));
    x.setRequestHeader('apikey', ANON); x.setRequestHeader('Authorization', 'Bearer ' + ANON);
    x.setRequestHeader('Content-Type', type); x.setRequestHeader('x-upsert', 'false'); x.setRequestHeader('cache-control', '3600');
    if (x.upload && onProgress) x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.min(0.99, e.loaded / e.total)); };
    x.onload = () => (x.status >= 200 && x.status < 300 ? resolve({ path, name: clip(file.name, 140) || safeName(file.name), type, size: file.size }) : reject(new Error(x.status === 413 ? 'larger than 25 MB' : 'upload failed (' + x.status + ')')));
    x.onerror = () => reject(new Error('no connection'));
    x.send(file);
  });
}

// Phone photos, made readable: the planner reads JPEG, PNG and WebP up to 3.75 MB, and iPhones make HEIC files and larger
// photos. Those are redrawn here as a JPEG of at most 3000 px before they upload. Anything else, or a photo this browser
// cannot draw, goes up exactly as it is.
export const READABLE_BYTES = 3500000;
export function readablePhoto(file) {
  const type = fileType(file.name, file.type);
  const heic = type === 'image/heic' || type === 'image/heif';
  if (!heic && !(/^image\/(jpeg|png|webp)$/.test(type) && file.size > READABLE_BYTES)) return Promise.resolve(file);
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file); const img = new Image();
    const done = (f) => { URL.revokeObjectURL(url); resolve(f); };
    img.onerror = () => done(file);
    img.onload = () => {
      const draw = ([max, quality], ...rest) => {
        const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * s)); c.height = Math.max(1, Math.round(img.naturalHeight * s));
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        c.toBlob((b) => {
          if (!b) return done(file);
          if (b.size > READABLE_BYTES && rest.length) return draw(...rest);
          return done(new File([b], String(file.name || 'photo').replace(/\.[A-Za-z0-9]{1,5}$/, '') + '.jpg', { type: 'image/jpeg' }));
        }, 'image/jpeg', quality);
      };
      try { draw([3000, 0.86], [2400, 0.75], [1600, 0.7]); } catch (e) { done(file); }
    };
    img.src = url;
  });
}

// A small preview for an image, kept on the device with the plan (JPEG data URL, at most 320 px). '' when the browser
// cannot draw the file (HEIC on most browsers).
export function thumbnail(file, max = 320) {
  return new Promise((resolve) => {
    if (!/^image\/(jpeg|png|webp|gif)$/.test(fileType(file.name, file.type))) return resolve('');
    const url = URL.createObjectURL(file); const img = new Image();
    img.onload = () => {
      try {
        const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * s)); c.height = Math.max(1, Math.round(img.naturalHeight * s));
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.72));
      } catch (e) { resolve(''); } finally { URL.revokeObjectURL(url); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(''); };
    img.src = url;
  });
}
