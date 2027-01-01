import {signedIn} from './signed-in.mjs';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
// The Balance Sheet in QuickBooks' shape (balanceSheet.js): sections, numbers, one line per account, left-out lines,
// separate bank accounts, plain summary cards, and the warning for invoiced jobs. Real pages, made-up records, no network.
const mutantIdx = process.argv.includes('--mutant') ? Number(process.argv[process.argv.indexOf('--mutant') + 1]) : -1;
const MUTANTS = [
  ['App3.jsx', '>{fmt(bsTotalAssets)}</div>', '><AnimNum value={fmt(bsTotalAssets)}/></div>'],
  ['balanceSheet.js', "while (parts.length > 1 && PARENTS.test(plain(parts[0]))) parts.shift();", ''],
  ['balanceSheet.js', 'if (at >= 0) return { kind, name: ACCOUNTS[kind][at][0] };', ''],
  ['balanceSheet.js', '? -Math.abs(n) : n;', '? n : n;'],
  ['balanceSheet.js', "if (c === PAYROLL_CATEGORY) return '';", ''],
  ['balanceSheet.js', "if (raw && raw[key]) return bookOf(key);", ''],
  ['balanceSheet.js', "!LEFT_OUT[l.kind].includes(l.name.toLowerCase()) ||", 'true ||'],
  ['App3.jsx', "sum([cash,cashMm,cashHand])", 'sum([cash])'],
  ['App3.jsx', "keys.forEach(k=>delete next[k])", 'delete next[key]'],
  ['App3.jsx', "key=bsKeyFor(e.kind,n);", "key=e.kind+':'+n;"],
  ['App3.jsx', "&&!jobIsInvoiced(j.id,lineItems,_arRecords))", '&&false)'],
  ['App3.jsx', "'Owner Investment',DISTRIBUTIONS_CATEGORY,", "'Owner Investment',"],
  ['App2.jsx', "if(k==='commissions'&&!(b&&b.applies&&b.amount))return;", ''],
  ['App.jsx', "if (c === DISTRIBUTIONS_CATEGORY) return 'equity';", ''],
];
if (process.argv.includes('--count')) { console.log(MUTANTS.length); process.exit(); }
const src = path.resolve('../../src');
const chartNames = [...new Set(['App.jsx', 'App2.jsx', 'App3.jsx'].flatMap((f) => [...fs.readFileSync(src + '/' + f, 'utf8').matchAll(/import\s*\{([^}]+)\}\s*from\s*["']recharts["']/g)].flatMap((m) => m[1].split(',').map((n) => n.trim().split(/\s+as\s+/)[0]))))];
const stubs = {
  '@clerk/clerk-react': 'export const ClerkProvider=({children})=>children;export const useUser=()=>({isLoaded:true,isSignedIn:false,user:null});export const useClerk=()=>({signOut:()=>{}});export const useAuth=()=>({getToken:async()=>null});export const SignIn=()=>null;export const UserButton=()=>null;',
  recharts: chartNames.map((n) => 'export const ' + n + '=()=>null;').join('\n'),
  xlsx: 'export const read=()=>({});export const utils={};export default {read,utils};',
  db: 'export const db=globalThis.__db;',
};
const out = 'balance-sheet-bundle' + (mutantIdx >= 0 ? '-m' + mutantIdx : '') + '.cjs';
await build({
  stdin: {contents: "export {bankCategoryType} from './App.jsx';export {FinancialsPage} from './App3.jsx';export {BrainPage} from './App2.jsx';", resolveDir: src, loader: 'js'},
  bundle: true, format: 'cjs', platform: 'node', jsx: 'automatic', external: ['react', 'react-dom', 'react-dom/client'], define: {'import.meta.env': '{}'}, outfile: out,
  plugins: [{name: 'offline-only', setup(b) {
    if (mutantIdx >= 0) b.onLoad({filter: /(App[23]?\.jsx|balanceSheet\.js)$/}, (a) => {
      let contents = fs.readFileSync(a.path, 'utf8'); const [file, from, to] = MUTANTS[mutantIdx];
      if (path.basename(a.path) === file) { if (contents.split(from).length !== 2) throw new Error('mutation anchor ' + mutantIdx); contents = contents.replace(from, () => to); }
      return {contents, loader: 'jsx'};
    });
    b.onResolve({filter: /^(?:@clerk\/clerk-react|recharts|xlsx)$/}, (a) => ({path: a.path, namespace: 'stub'}));
    b.onResolve({filter: /supabase\.js$/}, () => ({path: 'db', namespace: 'stub'}));
    b.onLoad({filter: /.*/, namespace: 'stub'}, (a) => ({contents: stubs[a.path], loader: 'js'}));
  }}],
});
const dom = new JSDOM('<div id="root"></div>', {url: 'http://localhost/'});
// An animation gets one frame and then stalls, as in a background tab: the cards must be right without it.
const framed = new WeakSet();
Object.assign(globalThis, {window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, localStorage: dom.window.localStorage, sessionStorage: dom.window.sessionStorage, IS_REACT_ACT_ENVIRONMENT: true, requestAnimationFrame: (f) => { if (!framed.has(f)) { framed.add(f); setTimeout(() => f(performance.now() + 100), 0); } return 1; }, cancelAnimationFrame() {}});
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
const {FinancialsPage, BrainPage, bankCategoryType} = require('./' + out);
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 40)); });
const text = () => document.body.textContent;

assert.deepEqual(['Distributions', 'Operating - Payroll', 'Line of Credit', 'Freight'].map((c) => bankCategoryType(c, 'liability')), ['equity', 'expense', 'liability', 'liability']);

const day = new Date().getFullYear() + '-01-01';
const jobs = [
  {id: 'JOB-1', name: 'Counted school', customer: 'C1', salesRep: 'S1', createdDate: day, phase: 'Invoiced', paymentStatus: 'unpaid', docStatuses: {}},
  {id: 'JOB-2', name: 'Forgotten school', customer: 'C1', salesRep: 'S1', createdDate: day, phase: 'Invoiced', paymentStatus: 'unpaid', docStatuses: {}},
  {id: 'JOB-3', name: 'Quoted school', customer: 'C1', salesRep: 'S1', createdDate: day, phase: 'Quoting', paymentStatus: 'unpaid', docStatuses: {}},
];
const txn = (id, category, amount, type, extra = {}) => ({id, cat: 'ManualTxn', title: id, content: JSON.stringify({date: day, description: 'Entry ' + id, category, amount: String(amount), type, ...extra})});
const book = (amount) => ({amount, asOf: day, memo: '', setAt: '', setBy: 'T'});
const lines = {
  cash: book(1000), ar: book(2000.5), inventory: book(300), ap: book(400.25), commissions: book(0),
  'asset:Pershing Investments': book(5000), 'asset:Other Current Assets:Pershing Investments': book(0), 'asset:Tax Refunds:Estimated Tax Payments': book(11),
  'asset:Vehicles': book(6000), 'asset:Transfer': book(0),
  'liability:Simple IRA Payroll Deduction': book(-70), 'liability:Other Current Liabilities:Simple IRA Payroll Deduction': book(0), 'liability:Line of Credit': book(0), 'liability:Distributions': book(0),
  'equity:Capital Stock': book(100),
};
const sops = [
  {id: 'BS_BOOK_BALANCES', cat: 'Settings', content: JSON.stringify({lines})},
  {id: 'BANK_BALANCES_GLOBAL', cat: 'Settings', content: JSON.stringify({accounts: [{id: 'A', name: 'TEST CHECKING', mask: '0001', type: 'depository', subtype: 'checking', current: 1234}, {id: 'B', name: 'Savings', mask: '1', type: 'depository', subtype: 'money market', current: 40}]})},
  txn('T1', 'Other Current Assets:Pershing Investments', 1000, 'asset'), txn('T2', 'Distributions', 6000, 'liability', {plaidId: 'p'}), txn('T3', 'Operating - Payroll', 9000, 'liability'),
  txn('T4', 'Credit Card Payment', 700, 'liability'), txn('T5', 'Accounts Payable', 800, 'liability'), txn('T6', 'Other', 900, 'asset'), txn('T7', 'Line of Credit', 300, 'liability'),
  txn('T8', 'Distributions', 500, 'expense'), txn('T9', 'My Own Account', 20, 'asset'), txn('T10', 'Other Current Assets:My Own Account', 5, 'asset'), txn('T11', 'Operating - Payroll', 3, 'asset'),
];
const writes = [], notes = [];
const props = {
  jobs, lineItems: [{id: 'L1', jobId: 'JOB-1', description: 'Chairs', qtyOrdered: 1, qtyReceived: 1, qtyInvoiced: 1, unitPrice: 5000, unitCost: 0, invoiceDate: day}], vendors: [], customers: [{id: 'C1', name: 'School'}], reps: [{id: 'S1', name: 'Rep One', commissionRate: 0.05}],
  getJobItems: () => [], getJobFinancials: (id) => ({totalRevenue: 5000, totalCost: 2000, margin: 60, totalOrdered: 0, totalReceived: 0, totalInvoiced: id === 'JOB-1' ? 1 : 0}), _commissionFor: () => 150,
  _bankTxnHash: () => '', notify: (...a) => notes.push(a), triggerPrint() {}, dateFilter: 'all', jobNum: () => 1, jobReportDate: (j) => j.createdDate, customSops: sops, addSop(s) { writes.push(s); }, deleteSop(s) { writes.push(s); },
  setPage() {}, setSelectedJob() {}, setGlobalSearch() {}, currentUser: {name: 'Tester', role: 'admin'}, userRole: 'admin', confirm: async () => true, setJobs() {}, updateRep() {}, addRep() {}, deleteRep() {}, db: globalThis.__db,
};
const root = createRoot(document.getElementById('root')); const render = (p) => act(async () => root.render(React.createElement(FinancialsPage, p)));
await render(props); await settle();
const click = async (label, within = document) => { const b = [...within.querySelectorAll('button')].find((x) => x.textContent.trim() === label); assert.ok(b, 'button ' + label); await act(async () => b.click()); await settle(); };
if ([...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'YTD')) await click('YTD');
await click('P&L'); assert.doesNotMatch(text(), /Distributions|Operating - Payroll/, 'neither is a P&L line');
await click('Balance Sheet');
const rowOf = () => { const m = new Map(); [...document.querySelectorAll('span')].forEach((s) => { if (s.style.fontSize === '13.5px' && s.style.fontWeight === '600') { assert.ok(!m.has(s.textContent), 'one line for ' + s.textContent); m.set(s.textContent, s.parentElement.lastElementChild.textContent); } }); return m; };
const ORDER = [['10110 Cornerstone Bank Checking', '1,000.00'], ['10120 Cornerstone Money Market', '40.00'], ['Cash on hand', '0.00'], ['11000 Accounts Receivable', '2,000.50'], ['Inventory Asset-1', '300.00'],
  ['12000 Undeposited Funds', '0.00'], ['Pershing Investments', '5,000.00'], ['Prepaid Expenses', '0.00'], ['Tax Refunds', '0.00'], ['Estimated Tax Payments', '11.00'], ['Fidelity Investments', '0.00'], ['Loans Receivable', '0.00'], ['Loans to Shareholders', '0.00'],
  ['15001 Vehicles', '6,000.00'], ['15002 Office Equipment', '0.00'], ['17001 Accumulated Depreciation', '0.00'], ['My Own Account', '25.00'],
  ['20000 Accounts Payable', '400.25'], ['24205 Employee BCBS Medical Prem Withheld', '0.00'], ['24206 Employee Humana Prem Withheld', '0.00'], ['24301 Simple IRA Payroll Deduction', '70.00'], ['24351 Simple IRA Employer Contribution', '0.00'], ['24750 State & Federal Income Tax Pay', '0.00'],
  ['Line of Credit', '0.00'], ['30000 Opening Balance', '0.00'], ['30100 Capital Stock', '100.00'], ['32000 Retained Earnings', '0.00'], ['Distributions', '6,500.00']];
const rows = rowOf(); const seen = [...rows].filter(([n]) => !n.startsWith('Net Income'));
assert.deepEqual(seen.map(([n]) => n), ORDER.map(([n]) => n), 'QuickBooks names and order, no other lines');
for (const [n, v] of ORDER) assert.equal(rows.get(n).replace(/[-$()\u2212]/g, ''), v, n);
assert.match(rows.get('Distributions'), /[-\u2212(]/, 'distributions lower equity'); assert.match(rows.get('24301 Simple IRA Payroll Deduction'), /[-\u2212(]/);
const flat = text();
let at = -1; for (const h of ['Current Assets', 'Bank Accounts', 'Total Bank Accounts$1,040.00', 'Other Current Assets', 'Total Other Current Assets', 'Total Current Assets', 'Fixed Assets', 'Total Fixed Assets$6,000.00', 'Other Assets', 'Current Liabilities', 'Other Current Liabilities', 'Total Current Liabilities', 'Other Liabilities']) { const i = flat.indexOf(h, at + 1); assert.ok(i > at, 'section ' + h); at = i; }
// Assets: 1,040 bank + 2,000.50 + (300 + 5,000 + 11) + 6,000 + 25
const total = '14,376.50';
assert.equal(flat.split(total).length - 1 >= 2, true, 'the card and the total line agree with no animation frame'); assert.match(flat, /TOTAL ASSETS\$14,376\.50TOTAL LIABILITIES/);
assert.match(flat, /1 job is marked Invoiced with no invoiced line items/); assert.match(flat, /Forgotten school/); assert.doesNotMatch(flat, /Quoted school/);
await click('Expand All'); assert.match(text(), /TEST CHECKING \*\*\*0001/, 'the live bank account is still on its line'); assert.match(text(), /AIOS figure, not used while the book balance applies.*?\$1,234\.00/); assert.match(text(), /Entry T1/, 'entries under the parent name are on the one line');
await click('Export PDF'); const pdf = prints[0]; for (const [n] of ORDER) assert.ok(pdf.includes('>' + n.replace('&', '&amp;') + '<') || pdf.includes('>' + n.replace('&', '&amp;') + ' <'), 'PDF ' + n);
assert.ok(pdf.includes('Total Bank Accounts') && pdf.includes('$' + total)); assert.doesNotMatch(pdf, /Commissions Payable|Credit Card Payment|Operating - Payroll/);

// Each bank account takes its own balance; a name already on the sheet is not added twice; clearing clears every spelling.
const type = async (cls, v) => act(async () => { const i = document.querySelector('.' + cls); Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(i, v); i.dispatchEvent(new window.Event('input', {bubbles: true})); });
const saved = () => JSON.parse(writes.at(-1).content).lines;
const lineBox = (label) => [...document.querySelectorAll('span')].find((s) => s.style.fontSize === '13.5px' && s.textContent === label).parentElement.parentElement;
await click('Set book balance', lineBox('10120 Cornerstone Money Market')); await type('bs-book-amt', '2500'); await click('Save'); assert.equal(saved().cash_mm.amount, 2500); assert.equal(saved().cash.amount, 1000);
await click('Set book balance', lineBox('Cash on hand')); await type('bs-book-amt', '75'); await click('Save'); assert.equal(saved().cash_hand.amount, 75);
await act(async () => document.querySelector('.bs-add-liability').click()); await type('bs-book-name', 'Accounts Payable'); await type('bs-book-amt', '5'); await click('Save'); assert.equal(saved().ap.amount, 5); assert.ok(!('liability:Accounts Payable' in saved()));
await click('Clear', lineBox('Pershing Investments')); assert.deepEqual(Object.keys(saved()).filter((k) => /Pershing/.test(k)), [], 'the zero under the other name does not come back');
await act(async () => root.unmount()); document.body.innerHTML = '<div id="root"></div>';
console.log('PASS Balance Sheet page and PDF: QuickBooks sections, names, merged lines, bank accounts, plain cards and the invoiced-job warning');

function Host(p) { const [h, setH] = React.useState([]); const [l, setL] = React.useState(false); return React.createElement(BrainPage, {...props, updateJob() {}, addJob() {}, updateLineItem() {}, addLineItem() {}, deleteLineItem() {}, addCustomer() {}, updateCustomer() {}, addVendor() {}, updateVendor() {}, deleteJob() {}, setBrainQuery() {}, pendingBrainFile: null, setPendingBrainFile() {}, pendingBrainEmail: null, setPendingBrainEmail() {}, lineItemShipTos: {}, ...p, brainHistory: h, setBrainHistory: setH, brainLoading: l, setBrainLoading: setL}); }
plan = [{content: [{type: 'tool_use', id: 't1', name: 'balance_sheet_lines', input: {}}], stop_reason: 'tool_use'}];
const r2 = createRoot(document.getElementById('root')); await act(async () => r2.render(React.createElement(Host, {brainQuery: 'balance sheet'}))); await settle();
const box = document.querySelector('input[placeholder]:not([type=file])'); await act(async () => box.dispatchEvent(new window.KeyboardEvent('keydown', {key: 'Enter', bubbles: true}))); await settle(); await settle();
const res = bodies.flatMap((b) => b.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : []).filter((c) => c.type === 'tool_result')))[0]; assert.ok(res && !res.is_error, 'the Brain read the sheet');
for (const [n, v] of ORDER.filter(([n]) => !/11000|Inventory|20000/.test(n))) assert.ok(res.content.split('\n').some((l) => l.startsWith('| ' + n) && l.includes(v)), 'Brain line ' + n);
assert.doesNotMatch(res.content, /Commissions Payable|Credit Card Payment|Operating - Payroll/);
await act(async () => r2.unmount()); dom.window.close();
console.log('PASS the Brain reads the same Balance Sheet lines'); process.exit(0);
