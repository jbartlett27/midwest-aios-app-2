// Furniture Planner attachments (the "+" in the planner chat): what a file may be, where it is stored, what the model
// sees, what reaches the Prospect card and how the page behaves. Made-up files and a mocked network; nothing is uploaded.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';

const mutantIdx = process.argv.includes('--mutant') ? Number(process.argv[process.argv.indexOf('--mutant') + 1]) : -1;
const MUTANTS = [
  ['only planner paths are kept', 'src/planner/attachments.js', "if (!f || typeof f !== 'object' || !PATH_RE.test(String(f.path || '')) || seen.has(f.path)) continue;", "if (!f || typeof f !== 'object' || seen.has(f.path)) continue;"],
  ['a plan holds at most ten files', 'src/planner/attachments.js', 'if (out.length >= MAX_FILES) break;', ''],
  ['files over 25 MB are refused', 'src/planner/attachments.js', "if (Number(file.size) > MAX_FILE_BYTES) return", "if (false) return"],
  ['unknown types are refused', 'src/planner/attachments.js', "return TYPES.includes(t) ? t : '';", "return t || 'application/octet-stream';"],
  ['the model reads the newest file', 'api/plan.js', "if (blocks.length) { blocks[blocks.length - 1].cache_control", "if (false) { blocks[blocks.length - 1].cache_control"],
  ['earlier files are named for the model', 'api/plan.js', "const note = files.length ? '\\n\\n[Attached: '", "const note = false ? '\\n\\n[Attached: '"],
  ['photos are measured on real bytes', 'api/plan.js', "(real.startsWith('image/') && bytes.length <= ATTACH_IMAGE_BYTES)", "real.startsWith('image/')"],
  ['photos are typed by their bytes', 'api/plan.js', "media_type: real, data", "media_type: f.type, data"],
  ['a refused file falls back to its name', 'api/plan.js', "try { out = await ask(); } catch (e) {", "try { out = await ask(); } finally {"],
  ['cache writes cost a quarter more', 'api/plan.js', "* 1.25", ""],
  ['the request keeps its files', 'api/plan.js', "...(attachments.length ? { attachments } : {}), campaign,", "campaign,"],
  ['staff read the file names on the card', 'api/plan.js', "(attachments.length ? '. Customer files", "(false ? '. Customer files"],
  ['the PDF lists the files', 'src/planner/planPdf.js', "if (attached.length) { section(", "if (false) { section("],
  ['previews stay on the device', 'src/planner/Planner.jsx', "const fileLine = (f) => ({ path: f.path, name: f.name, type: f.type, size: f.size });", "const fileLine = (f) => f;"],
  ['iPhone photos become readable', 'src/planner/attachments.js', "const heic = type === 'image/heic' || type === 'image/heif';", "const heic = false;"],
  ['Photos opens the library', 'src/planner/Planner.jsx', "from === 'photos' ? photoInput : fileInput", "from === 'photos' ? cameraInput : fileInput"],
  ['sending carries the files', 'src/planner/Planner.jsx', "...(m.files ? { files: m.files.map(fileLine) } : {})", "...{}"],
  ['a saved plan keeps its files', 'src/planner/Planner.jsx', "setPlan({ ...result.plan, files: (kept?.plan?.files || []).slice(0, MAX_FILES) });", "setPlan(result.plan);"],
];
const ROOT = new URL('../../', import.meta.url).pathname;
const read = (rel) => {
  const t = fs.readFileSync(ROOT + rel, 'utf8');
  if (mutantIdx < 0 || MUTANTS[mutantIdx][1] !== rel) return t;
  assert.ok(t.includes(MUTANTS[mutantIdx][2]), 'mutation anchor missing: ' + MUTANTS[mutantIdx][0]);
  return t.replace(MUTANTS[mutantIdx][2], MUTANTS[mutantIdx][3]);
};
const mut = { name: 'mut', setup(b) { b.onLoad({ filter: /(attachments|planPdf|Planner)\.jsx?$|api\/plan\.js$/ }, (a) => ({ contents: read(a.path.slice(ROOT.length)), loader: a.path.endsWith('.jsx') ? 'jsx' : 'js' })); } };
const require = createRequire(import.meta.url);
const load = async (entry, opts = {}) => {
  const r = await build({ entryPoints: [ROOT + entry], bundle: true, write: false, format: 'cjs', platform: 'node', plugins: [mut], logLevel: 'silent', ...opts });
  const m = { exports: {} }; new Function('require', 'module', 'exports', r.outputFiles[0].text)(require, m, m.exports); return m.exports;
};

// ---- 1. What a file may be ----
const A = await load('src/planner/attachments.js');
assert.equal(A.fileType('Floor Plan.PDF', ''), 'application/pdf', 'a PDF is known by its name even without a type');
assert.equal(A.fileType('room.dwg', 'application/octet-stream'), 'image/vnd.dwg', 'a CAD drawing is accepted');
assert.equal(A.fileType('photo.jpg', 'image/jpg'), 'image/jpeg', 'photos are stored as JPEG');
assert.equal(A.fileType('evil.svg', 'image/svg+xml'), '', 'an SVG (which can carry script) is refused');
assert.equal(A.fileType('page.html', 'text/html'), '', 'a web page is refused');
assert.equal(A.fileType('run.exe', 'application/x-msdownload'), '', 'a program is refused');
assert.equal(A.safeName('Room 104 (final) été.PDF'), 'Room-104-final-ete.pdf', 'a stored name is safe and keeps its extension');
assert.equal(A.safeName('../../etc/passwd'), 'etc-passwd', 'a name cannot climb out of its folder');
const path = A.newPath('My Floor Plan.pdf', new Date('2026-12-14T06:00:00Z'));
assert.match(path, /^planner\/2026-12-14\/[0-9a-f]{32}\/My-Floor-Plan\.pdf$/, 'every file gets its own random folder');
assert.ok(A.PATH_RE.test(path), 'the path matches the rule the bucket enforces');
const sql = fs.readFileSync(ROOT + 'supabase/migrations/20261214070000_planner_attachments.sql', 'utf8');
assert.ok(sql.includes("'^planner/[0-9]{4}-[0-9]{2}-[0-9]{2}/[0-9a-f]{32}/[A-Za-z0-9][A-Za-z0-9._-]{0,99}$'") && A.PATH_RE.source === '^planner\\/\\d{4}-\\d{2}-\\d{2}\\/[0-9a-f]{32}\\/[A-Za-z0-9][A-Za-z0-9._-]{0,99}$', 'the browser and the database agree on the path rule');
assert.ok(/public, file_size_limit, allowed_mime_types\)\s*values \('planner-attachments', 'planner-attachments', false, 26214400/.test(sql), 'the bucket is private with a 25 MB limit');
const fix = fs.readFileSync(ROOT + 'supabase/migrations/20261215235500_planner_attachments_download_fix.sql', 'utf8');
assert.ok(/allow_any_operation\(array\['object\.get_authenticated', 'object\.get_authenticated_info'\]\)/.test(fix) && !/object\.list|for (update|delete)/i.test(sql + fix), 'the public key can open one file by path (its details are checked first), never list, change or delete');
// Phone photos become a JPEG the planner can read; everything else goes up untouched.
{
  const was = { Image: globalThis.Image, document: globalThis.document, c: URL.createObjectURL, r: URL.revokeObjectURL };
  let broken = false; let sizes = []; const drawn = [];
  URL.createObjectURL = () => 'blob:x'; URL.revokeObjectURL = () => {};
  globalThis.Image = class { constructor() { this.naturalWidth = 4032; this.naturalHeight = 3024; } set src(v) { setTimeout(() => (broken ? this.onerror() : this.onload()), 0); } };
  globalThis.document = { createElement: () => ({ getContext: () => ({ fillRect() {}, drawImage() {} }), toBlob(cb, type) { drawn.push([this.width, this.height]); cb(new Blob([Buffer.alloc(sizes.shift())], { type })); } }) };
  const photo = (name, type, n) => new File([Buffer.alloc(n)], name, { type });
  const small = photo('a.jpg', 'image/jpeg', 1000); const pdf = photo('a.pdf', 'application/pdf', 5000000);
  assert.ok(await A.readablePhoto(small) === small && await A.readablePhoto(pdf) === pdf, 'a small photo and a PDF go up exactly as they are');
  sizes = [900000];
  const heic = await A.readablePhoto(photo('IMG_1.HEIC', 'image/heic', 2000));
  assert.deepEqual([heic.name, heic.type, heic.size], ['IMG_1.jpg', 'image/jpeg', 900000], 'an iPhone HEIC photo becomes a JPEG');
  assert.deepEqual(drawn.at(-1), [3000, 2250], 'it keeps its shape, at most 3000 px');
  sizes = [4000000, 1200000];
  const large = await A.readablePhoto(photo('room.jpg', 'image/jpeg', 6000000));
  assert.equal(large.size, 1200000, 'a photo still too large is made smaller again');
  broken = true;
  const odd = photo('IMG_2.heic', 'image/heic', 2000);
  assert.ok(await A.readablePhoto(odd) === odd, 'a photo the browser cannot draw still uploads');
  Object.assign(globalThis, { Image: was.Image, document: was.document }); URL.createObjectURL = was.c; URL.revokeObjectURL = was.r;
}
for (const t of A.TYPES) assert.ok(sql.includes("'" + t + "'"), 'the bucket takes ' + t);
assert.equal(A.rejectReason({ name: 'big.pdf', type: 'application/pdf', size: 26 * 1024 * 1024 }), 'big.pdf is larger than 25 MB. Please attach a smaller copy.', 'a file over 25 MB is refused with a plain reason');
assert.match(A.rejectReason({ name: 'x.zip', type: 'application/zip', size: 10 }), /cannot be attached/, 'an unknown type is refused');
assert.equal(A.rejectReason({ name: 'ok.png', type: 'image/png', size: 1000 }), '', 'a normal file is fine');
const p2 = 'planner/2026-12-14/' + 'b'.repeat(32) + '/photo.png';
const clean = A.cleanAttachments([{ path, name: 'My Floor Plan.pdf', type: 'application/pdf', size: 1200, thumb: 'data:x' }, { path, name: 'again' }, { path: 'vendor-invoices/x.pdf', name: 'x.pdf' }, { path: '../secret', name: 's' }, { path: p2, name: 'photo.png', type: 'text/html', size: 5 }]);
assert.deepEqual(clean, [{ path, name: 'My Floor Plan.pdf', type: 'application/pdf', size: 1200 }, { path: p2, name: 'photo.png', type: 'image/png', size: 5 }], 'only real planner files are kept, once each, typed by their name, without previews');
assert.equal(A.cleanAttachments(Array.from({ length: 14 }, (_, i) => ({ path: 'planner/2026-12-14/' + i.toString(16).padStart(32, '0') + '/f.pdf', name: 'f.pdf' }))).length, 10, 'a plan carries at most ten files');

// ---- 2. The planner server: the model sees the newest file; the request keeps every file ----
const P = await load('api/plan.js');
const CAT = { v: 1, headers: ['Model | Description'], sections: [{ id: 1, title: 'Desks', group: 'Desks' }], pages: [{ n: 4, sec: 1, title: 'Flex Desk Series', text: 'desk' }], products: [{ c: 'FD-2030', p: 4, b: 'Flex Desk 20x30', r: 'FD-2030 | desk', h: 0 }] };
const REC = { vendorId: 'V1', vendorName: 'Acme Seating', title: 'Acme 2026', url: 'https://x/acme.json', productCount: 1 };
const asked = [];
let saved = [];
const db = {
  catalogRows: async () => [{ id: 'VCAT-1', cat: 'VendorCatalog', content: JSON.stringify(REC) }], prospects: async () => saved.map((p) => ({ id: p.id, content: JSON.stringify(p.data) })),
  settings: async () => ({ booking: { defaultRep: 'S001', reps: { S001: { url: '' } } } }), spendToday: async () => 0, spendAdd: async () => 0,
  saveProspect: async (id, data) => { saved = saved.filter((p) => p.id !== id); saved.push({ id, data }); },
  uploadPdf: async () => 'https://x/plan.pdf',
  attachment: async (p) => { asked.push(p); return Buffer.from((p.endsWith('.pdf') ? '%PDF-1.7 ' : '\x89PNG\r\n\x1a\n ') + 'FILE:' + p, 'latin1'); },
};
const fetcher = async (url) => { if (url === 'https://x/acme.json') return { ok: true, json: async () => CAT }; throw new Error('unexpected ' + url); };
let body = null;
const model = async (url, init) => { if (url === 'https://x/acme.json') return fetcher(url); body = JSON.parse(init.body); return { ok: true, json: async () => ({ stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'text', text: 'Your floor plan shows a 30 x 32 ft room.' }] }) }; };
const old = 'planner/2026-12-13/' + 'c'.repeat(32) + '/old-plan.pdf';
const heic = 'planner/2026-12-14/' + 'd'.repeat(32) + '/IMG_1.heic';
const out = await P.runChat({ env: { ANTHROPIC_API_KEY: 'k' }, db, fetcher: model, plan: {}, messages: [
  { role: 'user', text: 'Here is last year', files: [{ path: old, name: 'old-plan.pdf', type: 'application/pdf', size: 9000 }] },
  { role: 'assistant', text: 'Thanks.' },
  { role: 'user', text: '', files: [{ path, name: 'My Floor Plan.pdf', type: 'application/pdf', size: 1200 }, { path: p2, name: 'photo.png', type: 'image/png', size: 5 }, { path: heic, name: 'IMG_1.heic', type: 'image/heic', size: 50 }, { path: 'vendor-invoices/x.pdf', name: 'x.pdf', type: 'application/pdf', size: 5 }] },
] });
assert.equal(out.reply, 'Your floor plan shows a 30 x 32 ft room.');
assert.deepEqual(asked, [path, p2], 'only the newest message\'s readable files are fetched (never an earlier one, a HEIC photo or a path outside the planner)');
const lastMsg = body.messages.at(-1).content;
assert.ok(Array.isArray(lastMsg), 'the newest message carries the files themselves');
assert.deepEqual(lastMsg.map((c) => c.type), ['document', 'image', 'text'], 'a PDF goes as a document, a photo as an image, then the words');
assert.equal(Buffer.from(lastMsg[0].source.data, 'base64').toString(), '%PDF-1.7 FILE:' + path, 'the model reads the real bytes');
assert.deepEqual(lastMsg[1].cache_control, { type: 'ephemeral' }, 'the files are cached for the tool rounds that follow');
assert.match(lastMsg[2].text, /\[Attached: My Floor Plan\.pdf \(PDF, 1 KB\); photo\.png \(Image, 1 KB\); IMG_1\.heic \(Image, 1 KB\)\]/, 'every file is named, including the ones the model cannot open');
assert.match(body.messages[0].content, /^Here is last year\n\n\[Attached: old-plan\.pdf \(PDF, 9 KB\)\]$/, 'an earlier file is named, not re-sent');
assert.ok(/ATTACHMENTS: the customer can attach files with the \+ button/.test(body.system) && /Never claim to read a file you were only told about/.test(body.system), 'the planner reads floor plans and never pretends to read a file it was not given');
assert.equal(P.costCents({ input_tokens: 0, cache_read_input_tokens: 1000000, output_tokens: 0 }), 30, 'cached file reads count toward the daily limit');
assert.equal(P.costCents({ input_tokens: 0, cache_creation_input_tokens: 1000000, output_tokens: 0 }), 375, 'writing a file to the cache costs a quarter more and is counted that way');

// ---- 2b. Real photos and PDFs: measured on the bytes downloaded, typed by their bytes, and a refusal never costs the answer ----
const big = 'planner/2026-12-15/' + 'e'.repeat(32) + '/big.jpg';
const misnamed = 'planner/2026-12-15/' + 'f'.repeat(32) + '/room.png';
const junk = 'planner/2026-12-15/' + 'a'.repeat(32) + '/fake.pdf';
const bytesFor = { [big]: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(P.ATTACH_IMAGE_BYTES)]), [misnamed]: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000)]), [junk]: Buffer.from('<html>not a pdf</html>') };
const db2 = { ...db, attachment: async (p) => bytesFor[p] };
const calls = [];
const flaky = async (url, init) => { if (url === 'https://x/acme.json') return fetcher(url); const b = JSON.parse(init.body); calls.push(b); if (calls.length === 1 && Array.isArray(b.messages.at(-1).content)) return { ok: false, status: 400, json: async () => ({}) }; return { ok: true, json: async () => ({ stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'text', text: 'I could not open that file, but tell me the room size.' }] }) }; };
const out2 = await P.runChat({ env: { ANTHROPIC_API_KEY: 'k' }, db: db2, fetcher: flaky, plan: {}, messages: [
  { role: 'user', text: 'Our room', files: [{ path: big, name: 'big.jpg', type: 'image/jpeg', size: 1000 }, { path: misnamed, name: 'room.png', type: 'image/png', size: 2004 }, { path: junk, name: 'fake.pdf', type: 'application/pdf', size: 22 }] },
] });
const sent = calls[0].messages.at(-1).content;
assert.deepEqual(sent.map((c) => c.type), ['image', 'text'], 'a photo too big for the model (whatever size the browser claimed) and a file that is not really a PDF are named, not sent');
assert.equal(sent[0].source.media_type, 'image/jpeg', 'a JPEG saved as .png goes to the model as the JPEG it is');
assert.equal(calls.length, 2, 'when the model refuses the file, the planner asks once more');
assert.match(calls[1].messages.at(-1).content, /^Our room\n\n\[Attached: /, 'the second try carries the words and the file names only');
assert.equal(out2.reply, 'I could not open that file, but tell me the room size.', 'the customer still gets an answer');
assert.equal(P.sniffType(Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1')), 'image/webp', 'a WebP photo is known by its bytes');

const plan = { project: { room: 'Library' }, items: [{ catalog_id: 'VCAT-1', code: 'FD-2030', qty: 10 }], assumptions: [], files: [{ path, name: 'My Floor Plan.pdf', type: 'application/pdf', size: 1200, thumb: 'data:image/jpeg;base64,AAAA' }, { path: '../../x', name: 'bad' }] };
const req = await P.saveRequest({ db, fetcher, body: { requestId: 'aaaaaaaa-1111-2222-3333-444444444444', contact: { name: 'Sam Ortiz', email: 'sam@oak.test', company: 'Oak Middle School' }, plan } });
const card = saved.find((p) => p.id === req.prospectId).data;
assert.deepEqual(card.planRequests[0].attachments, [{ path, name: 'My Floor Plan.pdf', type: 'application/pdf', size: 1200 }], 'the request keeps the customer\'s real files (and nothing else)');
assert.match(card.notes, /Customer files \(open them under Planner files on this card\): My Floor Plan\.pdf/, 'staff see the file names in the card notes');
{
  const { buildPlanPdf } = await load('src/planner/planPdf.js');
  const { PDFDocument } = require('pdf-lib');
  const bytes = await buildPlanPdf({ plan: { project: {}, items: [], assumptions: [] }, refId: 'MW-TEST0001', files: [{ name: 'My Floor Plan.pdf' }] });
  const none = await buildPlanPdf({ plan: { project: {}, items: [], assumptions: [] }, refId: 'MW-TEST0001' });
  assert.ok((await PDFDocument.load(bytes)).getPageCount() >= 1);
  assert.ok(bytes.length > none.length + 40, 'the planning quote PDF lists the attached files');
}

// ---- 3. The page: + menu, upload with progress, tray, send, the quote and a reload ----
const dom = new JSDOM('<div id="root"></div>', { url: 'https://midwestaios.com/plan', pretendToBeVisual: true });
const { window } = dom;
Object.assign(globalThis, { window, document: window.document, localStorage: window.localStorage, sessionStorage: window.sessionStorage, location: window.location, Image: window.Image, IS_REACT_ACT_ENVIRONMENT: true });
window.HTMLElement.prototype.scrollIntoView = () => {};
window.HTMLInputElement.prototype.click = function () { this.dataset.clicked = '1'; };
globalThis.URL.createObjectURL = () => 'blob:x'; globalThis.URL.revokeObjectURL = () => {};
const uploads = [];
globalThis.XMLHttpRequest = class { constructor() { this.upload = {}; this.headers = {}; } open(m, u) { this.url = u; } setRequestHeader(k, v) { this.headers[k] = v; } send(b) { uploads.push(this); this.body = b; } };
const finish = (x, status = 200) => { x.status = status; if (x.upload.onprogress) x.upload.onprogress({ lengthComputable: true, loaded: 5, total: 10 }); x.onload(); };
const posts = [];
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.endsWith('?op=config')) return { ok: true, json: async () => ({ ok: true, vendors: [], reps: [] }) };
  const op = new URL(u, 'https://midwestaios.com').searchParams.get('op'); const b = JSON.parse(init.body); posts.push({ op, body: b });
  if (op === 'chat') return { ok: true, json: async () => ({ ok: true, reply: 'I see your floor plan.', products: [], plan: { project: { dimensions: '30 x 32 ft' }, items: [], assumptions: [] } }) };
  if (op === 'validate') return { ok: true, json: async () => ({ ok: true, plan: { project: b.plan?.project || {}, items: [], assumptions: [], unknown: [] }, products: [] }) };
  return { ok: true, json: async () => ({ ok: true }) };
};
const React = require('react'); const { createRoot } = require('react-dom/client'); const { act } = React;
const { default: Planner } = await load('src/planner/Planner.jsx', { external: ['react', 'react/jsx-runtime', 'react-dom', 'pdf-lib'], jsx: 'automatic' });
const $ = (s) => document.querySelector(s); const $$ = (s) => [...document.querySelectorAll(s)];
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
let root = createRoot(document.getElementById('root'));
await act(async () => root.render(React.createElement(Planner)));
await act(async () => { [...document.querySelectorAll('button')].find((b) => b.textContent === 'Start planning').click(); });
await flush();
const plus = $('[data-attach]');
assert.ok(plus && plus.getAttribute('aria-label') === 'Attach files', 'the message box has a + button on its left');
assert.equal(plus.nextElementSibling.tagName, 'TEXTAREA', 'the + sits just left of the message box');
await act(async () => plus.click());
assert.deepEqual($$('[role=menuitem] b').map((e) => e.textContent), ['Take a photo', 'Photos', 'Files'], 'the + offers the camera, your photos and your files');
assert.equal($('[data-camera-input]').getAttribute('capture'), 'environment', 'Take a photo opens the camera');
assert.ok($('[data-photo-input]').multiple && !$('[data-photo-input]').hasAttribute('capture'), 'Photos opens the library, several at once');
await act(async () => $('[data-attach-photo]').click());
assert.ok($('[data-photo-input]').dataset.clicked && !$('[data-camera-input]').dataset.clicked && !$('[data-file-input]').dataset.clicked, 'Photos opens the photo picker, not the camera');
await act(async () => plus.click());
await act(async () => $('[data-attach-camera]').click());
assert.ok($('[data-camera-input]').dataset.clicked, 'Take a photo opens the camera input');
await act(async () => plus.click());
assert.equal(plus.getAttribute('aria-expanded'), 'true');
await act(async () => $('[data-attach-files]').click());
assert.ok(!$('[role=menu]'), 'choosing closes the menu');
const input = $('[data-file-input]');
assert.ok(input.multiple && /\.pdf/.test(input.accept) && /\.dwg/.test(input.accept), 'the file picker takes several floor plans, drawings and documents');
const fileOf = (name, type, size) => { const f = new window.File(['x'.repeat(16)], name, { type }); Object.defineProperty(f, 'size', { value: size }); return f; };
const pickFiles = (files) => act(async () => { Object.defineProperty(input, 'files', { value: files, configurable: true }); input.dispatchEvent(new window.Event('change', { bubbles: true })); });
await pickFiles([fileOf('Floor Plan.pdf', 'application/pdf', 2400000), fileOf('huge.pdf', 'application/pdf', 40 * 1024 * 1024)]);
assert.equal(uploads.length, 1, 'only the file within the limits uploads');
assert.match($('[data-attach-note]').textContent, /huge\.pdf is larger than 25 MB/, 'the refused file says why');
assert.match(uploads[0].url, /\/storage\/v1\/object\/planner-attachments\/planner\/\d{4}-\d{2}-\d{2}\/[0-9a-f]{32}\/Floor-Plan\.pdf$/, 'the file goes to the private planner bucket, in its own random folder');
assert.deepEqual([uploads[0].headers['Content-Type'], uploads[0].headers['x-upsert']], ['application/pdf', 'false'], 'a file never overwrites another');
assert.match($('[data-tray]').textContent, /Floor Plan\.pdf.*Uploading/, 'the tray shows the file while it uploads');
const sendBtn = $('form.comp button[type=submit]');
assert.ok(sendBtn.disabled, 'send waits for the upload');
await act(async () => finish(uploads[0]));
assert.match($('[data-tray]').textContent, /PDF · 2\.3 MB/, 'a finished file shows its kind and size');
assert.ok(!sendBtn.disabled, 'a file can be sent on its own, without typing');
await act(async () => sendBtn.click());
await flush();
const chat = posts.find((p) => p.op === 'chat');
assert.ok(chat, 'the message went to the planner');
const sentFile = chat.body.messages.at(-1).files[0];
assert.deepEqual(Object.keys(sentFile).sort(), ['name', 'path', 'size', 'type'], 'only where the file is and what it is leave the device');
assert.deepEqual(chat.body.plan.files.map((f) => f.name), ['Floor Plan.pdf'], 'the file is on the quote the planner sees');
assert.ok(!$('[data-tray]'), 'the tray empties once sent');
assert.equal($('[data-message-files]').dataset.messageFiles, '1', 'the file shows in the customer\'s own message');
assert.ok($('[data-quote-file="Floor Plan.pdf"]'), 'the file shows on the planning quote under Floor plans and files');
assert.match(document.body.textContent, /I see your floor plan\./);
// Straight onto the quote, from the quote's own button.
await act(async () => $('[data-add-files]').click());
await pickFiles([fileOf('room.jpg', 'image/jpeg', 300000)]);
await act(async () => finish(uploads[1]));
assert.deepEqual($$('[data-quote-file]').map((e) => e.dataset.quoteFile), ['Floor Plan.pdf', 'room.jpg'], 'files can be added to the quote directly');
// Saved on this device with the plan.
const stored = JSON.parse(localStorage.getItem('mw_plan_v1'));
assert.deepEqual(stored.plan.files.map((f) => f.name), ['Floor Plan.pdf', 'room.jpg'], 'the files are saved with the plan on this device');
// Remove one.
await act(async () => $('[data-quote-file="room.jpg"] .acts button[aria-label="Remove room.jpg"]').click());
assert.deepEqual($$('[data-quote-file]').map((e) => e.dataset.quoteFile), ['Floor Plan.pdf'], 'a file can be taken off the quote');
// Reload: the plan comes back with its files after the saved products are checked again.
await act(async () => root.unmount());
{ const kept = JSON.parse(localStorage.getItem('mw_plan_v1')); kept.plan.items = [{ id: 'VCAT-1::FD-2030', catalogId: 'VCAT-1', code: 'FD-2030', qty: 2 }]; kept.plan.files[0].thumb = 'data:image/jpeg;base64,AAAA'; localStorage.setItem('mw_plan_v1', JSON.stringify(kept)); }
root = createRoot(document.getElementById('root'));
await act(async () => root.render(React.createElement(Planner)));
await flush(); await flush();
assert.ok($('[data-quote-file="Floor Plan.pdf"]'), 'after a reload the quote still has its files');
posts.length = 0;
await act(async () => { const ta = $('form.comp textarea'); const set = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set; set.call(ta, 'Add chairs'); ta.dispatchEvent(new window.Event('input', { bubbles: true })); });
await act(async () => $('form.comp button[type=submit]').click());
await flush();
const after = posts.find((p) => p.op === 'chat');
assert.deepEqual(after.body.plan.files, [{ path: sentFile.path, name: 'Floor Plan.pdf', type: 'application/pdf', size: 2400000 }], 'a preview kept on the device never travels with the plan');
await act(async () => root.unmount());
console.log('PASS Furniture Planner attachments');
