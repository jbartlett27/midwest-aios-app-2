import {signedIn} from './signed-in.mjs';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
// The P&L shows seven categories under their QuickBooks account names (pnlLabels.js) and counts
// "65035 Dental" on the "65035 Dental Humana" line. Display only: stored categories, totals and the
// Reps screen stay the same. Real pages in jsdom, synthetic records, no network.
const mutantIdx = process.argv.includes('--mutant') ? Number(process.argv[process.argv.indexOf('--mutant') + 1]) : -1;
const MUTANTS = [
  ['pnlLabels.js', 'PNL_NAMES.get(category) || category', 'category'],
  ['pnlLabels.js', "  ['Freight', '50000 Cost of Goods Sold:CGS Furnishings Sold:Freight'],\n", ''],
  ['pnlLabels.js', "  [BENEFITS + '65035 Dental', DENTAL_LINE],\n", ''],
  ['pnlLabels.js', "? '65035 Dental' : ''", "? '' : ''"],
  ['App3.jsx', "pnlLineName(t.category):'Uncategorized Expenses'", "t.category:'Uncategorized Expenses'"],
  ['App3.jsx', "(t.description||'Manual expense'),_pnlEntrySub(t)", "(t.description||'Manual expense'),t.date||''"],
  ['App3.jsx', "_pdfDet(t.description||'Manual expense',_pnlEntrySub(t)", "_pdfDet(t.description||'Manual expense',t.date||''"],
  ['App2.jsx', 'const n=pnlLineName(c);', 'const n=c;'],
  ['App2.jsx', 'if(own.length)msg+=', 'if(false)msg+='],
];
const src = path.resolve('../../src');
const chartNames = [...new Set(['App.jsx', 'App2.jsx', 'App3.jsx'].flatMap((f) => [...fs.readFileSync(src + '/' + f, 'utf8').matchAll(/import\s*\{([^}]+)\}\s*from\s*["']recharts["']/g)].flatMap((m) => m[1].split(',').map((n) => n.trim().split(/\s+as\s+/)[0]))))];
const stubs = {
  '@clerk/clerk-react': 'export const ClerkProvider=({children})=>children;export const useUser=()=>({isLoaded:true,isSignedIn:false,user:null});export const useClerk=()=>({signOut:()=>{}});export const useAuth=()=>({getToken:async()=>null});export const SignIn=()=>null;export const UserButton=()=>null;',
  recharts: chartNames.map((n) => 'export const ' + n + '=()=>null;').join('\n'),
  xlsx: 'export const read=()=>({});export const utils={};export default {read,utils};',
  db: 'export const db=globalThis.__db;',
};
const out = 'pnl-names-bundle' + (mutantIdx >= 0 ? '-m' + mutantIdx : '') + '.cjs';
await build({
  stdin: {contents: "import './App.jsx';export {FinancialsPage} from './App3.jsx';export {BrainPage,CommissionsPage} from './App2.jsx';", resolveDir: src, loader: 'js'},
  bundle: true, format: 'cjs', platform: 'node', jsx: 'automatic', external: ['react', 'react-dom', 'react-dom/client'], define: {'import.meta.env': '{}'}, outfile: out,
  plugins: [{name: 'offline-only', setup(b) {
    if (mutantIdx >= 0) b.onLoad({filter: /(App[23]\.jsx|pnlLabels\.js)$/}, (a) => {
      let contents = fs.readFileSync(a.path, 'utf8'); const [file, from, to] = MUTANTS[mutantIdx];
      if (a.path.endsWith(file)) { if (contents.split(from).length !== 2) throw new Error('mutation anchor ' + mutantIdx); contents = contents.replace(from, () => to); }
      return {contents, loader: 'jsx'};
    });
    b.onResolve({filter: /^(?:@clerk\/clerk-react|recharts|xlsx)$/}, (a) => ({path: a.path, namespace: 'stub'}));
    b.onResolve({filter: /supabase\.js$/}, () => ({path: 'db', namespace: 'stub'}));
    b.onLoad({filter: /.*/, namespace: 'stub'}, (a) => ({contents: stubs[a.path], loader: 'js'}));
  }}],
});
const dom = new JSDOM('<div id="root"></div>', {url: 'http://localhost/'});
Object.assign(globalThis, {window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, localStorage: dom.window.localStorage, sessionStorage: dom.window.sessionStorage, IS_REACT_ACT_ENVIRONMENT: true, requestAnimationFrame: (f) => setTimeout(() => f(performance.now() + 1e6), 0), cancelAnimationFrame: clearTimeout});
signedIn();
window.matchMedia = () => ({matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}}); globalThis.matchMedia = window.matchMedia;
window.HTMLElement.prototype.scrollIntoView = () => {}; window.scrollTo = () => {};
const prints = []; window.open = () => ({closed: false, print() {}, document: {write: (h) => prints.push(h), close() {}}});
Object.defineProperty(globalThis, 'navigator', {value: window.navigator, configurable: true});
globalThis.__db = new Proxy({fetchPeriodLocks: async () => []}, {get: (o, k) => o[k] || (async () => ({ok: true}))});
let plan = [], bodies = [];
globalThis.fetch = async (url, opts) => {
  if (String(url).includes('/api/brain')) { bodies.push(JSON.parse(opts.body)); const d = plan.shift() || {content: [{type: 'text', text: 'Done.'}], stop_reason: 'end_turn'}; return {ok: true, status: 200, headers: {get: () => 'application/json'}, json: async () => d, text: async () => JSON.stringify(d)}; }
  return {ok: true, status: 200, json: async () => ({}), text: async () => ''};
};
const require = createRequire(import.meta.url); const React = require('react'); const {act} = React; const {createRoot} = require('react-dom/client');
const {FinancialsPage, BrainPage, CommissionsPage} = require('./' + out);
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 60)); });
const text = () => document.body.textContent;


const COGS = '50000 Cost of Goods Sold:CGS ', BENEFITS = '65000 Payroll Expenses:65003 Employee Benefits:';
// A $5,000 sale with a $2,000 vendor bill, and hand entries under the stored names.
const year = new Date().getFullYear(), day = year + '-01-01';
const job = {id: 'JOB-1', name: 'Test school', customer: 'C1', salesRep: 'S1', createdDate: day, terms: 'Net 30', phase: 'Paid', paymentStatus: 'paid', docStatuses: {}};
const txn = (id, category, amount, type = 'expense') => ({id, cat: 'ManualTxn', title: id, content: JSON.stringify({date: day, description: 'Entry ' + id, category, amount: String(amount), type})});
const items = [{id: 'L1', jobId: 'JOB-1', vendor: 'V1', description: 'Chairs', unitCost: 200, qtyOrdered: 10, qtyReceived: 10}];
const sops = [
  {id: 'DOC_STATUSES_GLOBAL', cat: 'DocStatuses', content: JSON.stringify({'BILL-JOB1-V1': {status: 'paid', vendorInvNum: 'A1001'}, 'BILL-JOB1-V1__date': day, 'INV-JOB1-C1': 'paid', 'INV-JOB1-C1__date': day})},
  txn('T1', 'Revenue - Product Sales', 700, 'revenue'), txn('T2', 'COGS - Vendor Payments', 900),
  txn('T3', 'Freight', 100), txn('T4', 'Labor', 110), txn('T5', 'CGS Commissions', 120), txn('T6', '50110 ILTPP - Commission', 130), txn('T7', '50800 CESA Purchasing-Commissions', 140),
  txn('T8', BENEFITS + '65035 Dental', 15), txn('T9', BENEFITS + '65035 Dental Humana', 25), txn('T10', 'Shipping, Freight & Delivery', 60), txn('T11', '50000 Cost of Goods Sold', 50),
  {id: 'CUSTOM_CATEGORIES', cat: 'Settings', content: JSON.stringify(['Freight', 'Labor', 'CGS Commissions', '50110 ILTPP - Commission', '50800 CESA Purchasing-Commissions', BENEFITS + '65035 Dental', BENEFITS + '65035 Dental Humana'])},
  {id: 'VB-1', cat: 'VendorBill', title: 'b', content: JSON.stringify({vendorName: 'Truck Co', ref: 'ZZ9', date: day, total: 30, lines: [{category: 'Freight', amount: 30}], payments: []})},
];
const before = JSON.stringify(sops), writes = [];
const props = {
  jobs: [job], lineItems: items, vendors: [{id: 'V1', name: 'Chair Co'}], customers: [{id: 'C1', name: 'School'}], reps: [{id: 'S1', name: 'Rep One', territory: 'IL', commissionRate: 0.05}],
  getJobItems: () => [], getJobFinancials: () => ({totalRevenue: 5000, totalCost: 2000, margin: 60, totalOrdered: 0, totalReceived: 0}), _commissionFor: (id, rate) => 3000 * rate,
  _bankTxnHash: () => '', notify() {}, triggerPrint() {}, dateFilter: 'all', jobNum: () => 1, jobReportDate: (j) => j.createdDate, customSops: sops, addSop(s) { writes.push(s); }, deleteSop(s) { writes.push(s); },
  setPage() {}, setSelectedJob() {}, setGlobalSearch() {}, currentUser: {name: 'Tester', role: 'admin'}, userRole: 'admin', confirm: async () => true, setJobs() {}, updateRep() {}, addRep() {}, deleteRep() {}, db: globalThis.__db,
};
const mount = async (C, p) => { const r = createRoot(document.getElementById('root')); await act(async () => r.render(React.createElement(C, p))); await settle(); return r; };
const click = async (label) => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === label); assert.ok(b, 'button ' + label); await act(async () => b.click()); await settle(); };


// Costs: 2000 bills + 100+30 freight + 110 + 120 + 130 + 140 + 40 dental + 60 + 50 = 2,780. Net 2,220.
const LINES = [['40000 Sales', '5,000'], [COGS + 'Furnishings Sold:Furnishings Sold', '2,000'], [COGS + 'Furnishings Sold:Freight', '130'], [COGS + 'Furnishings Sold:Labor', '110'], [COGS + 'Commissions', '120'],
  [COGS + 'Commissions:50110 ILTPP - Commission', '130'], [COGS + 'Commissions:50800 CESA Purchasing-Commissions', '140'], [BENEFITS + '65035 Dental Humana', '40'], ['Shipping, Freight & Delivery', '60'], ['50000 Cost of Goods Sold', '50']];
const OLD = ['Revenue - Product Sales', 'COGS - Vendor Payments', 'Freight', 'Labor', 'CGS Commissions', '50110 ILTPP - Commission', '50800 CESA Purchasing-Commissions', BENEFITS + '65035 Dental'];

let root = await mount(FinancialsPage, props);
if ([...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'YTD')) await click('YTD');
await click('P&L'); await click('Expand All');
// Each line: its label span, then the amount at the end of the same row.
const rows = new Map(); [...document.querySelectorAll('span')].forEach((s) => { if (s.style.fontSize === '13.5px' && s.style.fontWeight === '600') { assert.ok(!rows.has(s.textContent), 'one line for ' + s.textContent); rows.set(s.textContent, s.parentElement.lastElementChild.textContent); } });
for (const [name, amount] of LINES) assert.equal((rows.get(name) || 'missing').replace(/\.00$/, ''), '$' + amount, 'line ' + name);
for (const name of OLD) assert.ok(!rows.has(name), 'no line called ' + name);
assert.equal(rows.size, LINES.length, 'no other lines');
assert.match(text(), /NET INCOME\$2,220/, 'net income is unchanged');
assert.match(text(), new RegExp('Entry T8' + day + ' 65035 Dental\\$15'), 'the Allstate entry keeps its own name'); assert.match(text(), new RegExp('Entry T9' + day + '\\$25'));
await click('Export PDF'); const pdf = prints[0];
for (const [name, amount] of LINES) assert.ok(pdf.includes('color:#222">' + name + ' <span') && pdf.split('color:#222">' + name + ' <span')[1].slice(0, 250).includes('$' + amount.replace(',', '') + '.00'), 'PDF line ' + name);
for (const name of OLD) assert.ok(!pdf.includes('color:#222">' + name + ' <span'), 'no PDF line called ' + name);
assert.match(pdf, /NET INCOME.{0,250}\$2220\.00/); assert.match(pdf, new RegExp('Entry T8 <span[^>]*>' + day + ' 65035 Dental<'));
await click('Banking'); assert.match(text(), /CGS Commissions/); assert.doesNotMatch(text(), /CGS Commissions:50110/, 'Banking keeps the stored names');
await act(async () => root.unmount()); document.body.innerHTML = '<div id="root"></div>';
console.log('PASS P&L screen and PDF show the QuickBooks names, one dental line and the same totals');

root = await mount(CommissionsPage, props);
assert.match(text(), /Rep One/); assert.match(text(), /\$150/); assert.doesNotMatch(text(), /50000 Cost of Goods Sold/);
await act(async () => root.unmount()); document.body.innerHTML = '<div id="root"></div>';
console.log('PASS Reps screen unchanged');

function Host(p) { const [h, setH] = React.useState([]); const [l, setL] = React.useState(false); return React.createElement(BrainPage, {...props, updateJob() {}, addJob() {}, updateLineItem() {}, addLineItem() {}, deleteLineItem() {}, addCustomer() {}, updateCustomer() {}, addVendor() {}, updateVendor() {}, deleteJob() {}, setBrainQuery() {}, pendingBrainFile: null, setPendingBrainFile() {}, pendingBrainEmail: null, setPendingBrainEmail() {}, lineItemShipTos: {}, ...p, brainHistory: h, setBrainHistory: setH, brainLoading: l, setBrainLoading: setL}); }
plan = [{content: [{type: 'tool_use', id: 't1', name: 'profit_and_loss', input: {year}}], stop_reason: 'tool_use'}];
root = await mount(Host, {brainQuery: 'show the P&L'});
const box = document.querySelector('input[placeholder]:not([type=file])'); await act(async () => box.dispatchEvent(new window.KeyboardEvent('keydown', {key: 'Enter', bubbles: true}))); await settle(); await settle();
const res = bodies.flatMap((b) => b.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : []).filter((c) => c.type === 'tool_result')))[0];
assert.ok(res && !res.is_error, 'the Brain ran the P&L');
for (const [name, amount] of LINES.slice(1)) assert.match(res.content, new RegExp('\\| Expense: ' + name + '(?: \\(incl[^|]*\\))? \\| \\$' + amount + '\\.00 \\|'), 'Brain line ' + name);
for (const name of OLD) assert.ok(!res.content.includes('Expense: ' + name + ' |'), 'no Brain line called ' + name);
assert.match(res.content, /\| Net income \| \$2,220\.00 \|/);
assert.match(res.content, /The entries keep these categories.*Freight \(on 50000 Cost of Goods Sold:CGS Furnishings Sold:Freight\)/);
await act(async () => root.unmount()); dom.window.close();
assert.equal(JSON.stringify(sops), before, 'stored records untouched'); assert.deepEqual(writes.filter((w) => !['BrainMemory'].includes(w && w.cat)), [], 'no record written');
console.log('PASS Brain P&L matches the page and no record is written');
