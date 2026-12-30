import {signedIn} from './signed-in.mjs';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
// The real FinancialsPage, BrainPage and CommissionsPage in jsdom with synthetic records and no network.
// Commissions are booked where they are paid, so the P&L must not add a second, calculated commission.
const mutantIdx = process.argv.includes('--mutant') ? Number(process.argv[process.argv.indexOf('--mutant') + 1]) : -1;
const MUTANTS = [
  ['App3.jsx', 'const netIncome=grossProfit;', 'const netIncome=grossProfit-totalComm;'],
  ['App3.jsx', "      html+='<tr style=\"border-top:3px double #222;background:#f0fdf4\">", "      html+=_pdfCat('Sales Commissions','',totalComm);\n      html+='<tr style=\"border-top:3px double #222;background:#f0fdf4\">"],
  ['App3.jsx', "        c.txns.map(t=>_drillChild('et_'+t.id,", "        <span>Sales Commissions</span>,c.txns.map(t=>_drillChild('et_'+t.id,"],
  ['App2.jsx', 'net:totalRev-totalCost,', 'net:totalRev-totalCost-150,'],
  ['App2.jsx', "' |\\n| Net income | '", "' |\\n| Commissions | $150.00 |\\n| Net income | '"],
];
const src = path.resolve('../../src');
const chartNames = [...new Set(['App.jsx', 'App2.jsx', 'App3.jsx'].flatMap((f) => [...fs.readFileSync(src + '/' + f, 'utf8').matchAll(/import\s*\{([^}]+)\}\s*from\s*["']recharts["']/g)].flatMap((m) => m[1].split(',').map((n) => n.trim().split(/\s+as\s+/)[0]))))];
const stubs = {
  '@clerk/clerk-react': 'export const ClerkProvider=({children})=>children;export const useUser=()=>({isLoaded:true,isSignedIn:false,user:null});export const useClerk=()=>({signOut:()=>{}});export const useAuth=()=>({getToken:async()=>null});export const SignIn=()=>null;export const UserButton=()=>null;',
  recharts: chartNames.map((n) => 'export const ' + n + '=()=>null;').join('\n'),
  xlsx: 'export const read=()=>({});export const utils={};export default {read,utils};',
  db: 'export const db=globalThis.__db;',
};
const out = 'pnl-commission-bundle' + (mutantIdx >= 0 ? '-m' + mutantIdx : '') + '.cjs';
await build({
  stdin: {contents: "import './App.jsx';export {FinancialsPage} from './App3.jsx';export {BrainPage,CommissionsPage} from './App2.jsx';", resolveDir: src, loader: 'js'},
  bundle: true, format: 'cjs', platform: 'node', jsx: 'automatic', external: ['react', 'react-dom', 'react-dom/client'], define: {'import.meta.env': '{}'}, outfile: out,
  plugins: [{name: 'offline-only', setup(b) {
    if (mutantIdx >= 0) b.onLoad({filter: /App[23]\.jsx$/}, (a) => {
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

// One $5,000 sale costing $2,000; a commission check of $400 and a $600 payroll entry, both booked by hand.
// Rep rate 5% of the $3,000 profit = $150 calculated commission. Net income must be 5000-2000-400-600 = 2000.
// The $2,000 cost is a vendor bill entered on Documents >> Vendor Bills (Dec 2026: the P&L reads bills, not job costs).
const year = new Date().getFullYear(), day = year + '-01-01';
const job = {id: 'JOB-1', name: 'Test school', customer: 'C1', salesRep: 'S1', createdDate: day, terms: 'Net 30', phase: 'Paid', paymentStatus: 'paid', docStatuses: {}};
const txn = (id, category, amount) => ({id, cat: 'ManualTxn', title: id, content: JSON.stringify({date: day, description: 'Entry ' + id, category, amount: String(amount), type: 'expense'})});
const items = [{id: 'L1', jobId: 'JOB-1', vendor: 'V1', description: 'Chairs', unitCost: 200, qtyOrdered: 10, qtyReceived: 10}];
const sops = [{id: 'DOC_STATUSES_GLOBAL', cat: 'DocStatuses', content: JSON.stringify({'BILL-JOB1-V1': {status: 'paid', vendorInvNum: 'A1001'}, 'BILL-JOB1-V1__date': day})}, txn('TXN-1', 'CGS Commissions', 400), txn('TXN-2', '65002 Compensation Expense - Employees', 600)];
const props = {
  jobs: [job], lineItems: items, vendors: [{id: 'V1', name: 'Chair Co'}], customers: [{id: 'C1', name: 'School'}], reps: [{id: 'S1', name: 'Rep One', territory: 'IL', commissionRate: 0.05}],
  getJobItems: () => [], getJobFinancials: () => ({totalRevenue: 5000, totalCost: 2000, margin: 60, totalOrdered: 0, totalReceived: 0}), _commissionFor: (id, rate) => 3000 * rate,
  _bankTxnHash: () => '', notify() {}, triggerPrint() {}, dateFilter: 'all', jobNum: () => 1, jobReportDate: (j) => j.createdDate, customSops: sops, addSop() {}, deleteSop() {},
  setPage() {}, setSelectedJob() {}, setGlobalSearch() {}, currentUser: {name: 'Tester', role: 'admin'}, userRole: 'admin', confirm: async () => true, setJobs() {}, updateRep() {}, addRep() {}, deleteRep() {}, db: globalThis.__db,
};
const mount = async (C, p) => { const r = createRoot(document.getElementById('root')); await act(async () => r.render(React.createElement(C, p))); await settle(); return r; };
const click = async (label) => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === label); assert.ok(b, 'button ' + label); await act(async () => b.click()); await settle(); };

let root = await mount(FinancialsPage, props);
if ([...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'YTD')) await click('YTD');
await click('P&L'); await click('Expand All');
assert.match(text(), /CGS Commissions/, 'the commission check stays on the P&L');
assert.match(text(), /65002 Compensation Expense - Employees/, 'payroll stays on the P&L');
assert.doesNotMatch(text(), /Sales Commissions/, 'no calculated commission line on the P&L');
assert.doesNotMatch(text(), /OPERATING EXPENSES/, 'no empty Operating Expenses heading');
assert.match(text(), /GROSS PROFIT\$2,000(?:\.00)?40\.0%/, 'gross profit is unchanged');
assert.match(text(), /NET INCOME\$2,000/, 'net income does not subtract the calculated commission');
assert.doesNotMatch(text(), /1,850/, 'the double-counted net income is gone');
await click('Export PDF');
assert.equal(prints.length, 1); const pdf = prints[0];
assert.match(pdf, /CGS Commissions/); assert.doesNotMatch(pdf, /Sales Commissions|OPERATING EXPENSES/, 'the PDF has no calculated commission line');
assert.match(pdf, /NET INCOME.{0,250}\$2000\.00/, 'the PDF net income matches the screen');
await click('Balance Sheet');
assert.match(text(), /24351 Simple IRA Employer Contribution/); assert.doesNotMatch(text(), /Commissions Payable/, 'no QuickBooks account, so no Balance Sheet line');
await click('Overview'); assert.match(text(), /COMMISSIONS\$150/, 'the Overview commission figure is untouched');
await act(async () => root.unmount()); document.body.innerHTML = '<div id="root"></div>';
console.log('PASS P&L screen and PDF leave out the calculated commission; booked commissions still count');

root = await mount(CommissionsPage, props);
assert.match(text(), /Rep One/); assert.match(text(), /\$150/, 'the Reps screen still works out commission from the rep rate');
await act(async () => root.unmount()); document.body.innerHTML = '<div id="root"></div>';
console.log('PASS Reps screen still tracks commission');

function Host(p) { const [h, setH] = React.useState([]); const [l, setL] = React.useState(false); return React.createElement(BrainPage, {...props, updateJob() {}, addJob() {}, updateLineItem() {}, addLineItem() {}, deleteLineItem() {}, addCustomer() {}, updateCustomer() {}, addVendor() {}, updateVendor() {}, deleteJob() {}, setBrainQuery() {}, pendingBrainFile: null, setPendingBrainFile() {}, pendingBrainEmail: null, setPendingBrainEmail() {}, lineItemShipTos: {}, ...p, brainHistory: h, setBrainHistory: setH, brainLoading: l, setBrainLoading: setL}); }
plan = [{content: [{type: 'tool_use', id: 't1', name: 'profit_and_loss', input: {year}}], stop_reason: 'tool_use'}];
root = await mount(Host, {brainQuery: 'show the P&L'});
const box = document.querySelector('input[placeholder]:not([type=file])'); await act(async () => box.dispatchEvent(new window.KeyboardEvent('keydown', {key: 'Enter', bubbles: true}))); await settle(); await settle();
const res = bodies.flatMap((b) => b.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : []).filter((c) => c.type === 'tool_result')))[0];
assert.ok(res && !res.is_error, 'the Brain ran the P&L');
assert.match(res.content, /\| Net income \| \$2,000\.00 \|/, 'the Brain gives the same net income as the page');
assert.match(res.content, /Expense: 50000 Cost of Goods Sold:CGS Commissions \| \$400\.00/); assert.doesNotMatch(res.content, /\| Commissions \|/, 'the Brain has no calculated commission line');
await act(async () => root.unmount()); dom.window.close();
console.log('PASS Brain P&L matches the page');
