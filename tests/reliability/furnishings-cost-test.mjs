import {signedIn} from './signed-in.mjs';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
// Furnishings cost on the P&L comes from vendor bills by bill date, and the checks that pay them go to
// Accounts Payable (Maureen, Dec 23 2026). The real module, Financials page, Brain page and app shell, made-up records.
const mutantIdx = process.argv.includes('--mutant') ? Number(process.argv[process.argv.indexOf('--mutant') + 1]) : -1;
const MUTANTS = [
  ['furnishingsCost.js', "const billDate = day(st[id + '__date']);", "const billDate = '';"],
  ['furnishingsCost.js', 'off = cents(Math.max(off, hand));', 'off = cents(off + hand);'],
  ['furnishingsCost.js', 'let off = Math.min(row.gross, Math.max(0, cents(lineCharges)));', 'let off = 0;'],
  ['furnishingsCost.js', 'e.left = cents(e.left - use); hand', 'hand'],
  ['furnishingsCost.js', '!e.text.includes(word)', 'false'],
  ['furnishingsCost.js', 'if (!entered) {', 'if (false) {'],
  ['furnishingsCost.js', "if (d.deleted === true || d.status === 'void' || raw", "if (raw"],
  ['furnishingsCost.js', 'd.void === true || !d.jobId ||', '!d.jobId ||'],
  ['furnishingsCost.js', 'amount: row.isCredit ? -net : net', 'amount: net'],
  ['furnishingsCost.js', "if (Math.abs(Math.abs(cents(t.amount)) - paid.amount) > 0.02) { differs++; return; }", ''],
  ['furnishingsCost.js', "if (![VENDOR_PAYMENT_CATEGORY, 'Uncategorized', '', undefined, null].includes(t.category)) return;", "if (t.category === ACCOUNTS_PAYABLE_CATEGORY) return;"],
  ['furnishingsCost.js', "<= 120 * 86400000", "<= 1e15"],
  ['App3.jsx', 'const totalCost=furnishings.total+manualExpenses;', 'const totalCost=filteredJobs.reduce((s,j)=>s+getJobFinancials(j.id).totalCost,0)+furnishings.total+manualExpenses;'],
  ['App3.jsx', "BILL_PAYMENT_CATEGORY,'Bill Payment',VENDOR_PAYMENT_CATEGORY]);", "BILL_PAYMENT_CATEGORY,'Bill Payment']);"],
  ['App3.jsx', "billLinkedCategory:txn.category||'',category:BILL_PAYMENT_CATEGORY", "billLinkedCategory:txn.category||'',category:txn.category"],
  ['App2.jsx', 'totalCost=furn.total+manualExp+billExp;', 'totalCost=manualExp+billExp;'],
  ['App.jsx', 'if (fresh.length) moveChecksToPayable(fresh)', 'if (false) moveChecksToPayable(fresh)'],
  ['App.jsx', 'const known = knownCheckMatches.current;', 'const known = knownCheckMatches.current || new Set();'],
  ['App3.jsx', 'const r=await fCtx.moveChecksToPayable(list);', 'const r={ok:true,moved:list.length};'],
  ['App.jsx', "const open = list.filter(m => !closed.has(String(m.txn.date || '').slice(0, 7)));", 'const open = list;'],
];
const src = path.resolve('../../src');
const chartNames = [...new Set(['App.jsx', 'App2.jsx', 'App3.jsx'].flatMap((f) => [...fs.readFileSync(src + '/' + f, 'utf8').matchAll(/import\s*\{([^}]+)\}\s*from\s*["']recharts["']/g)].flatMap((m) => m[1].split(',').map((n) => n.trim().split(/\s+as\s+/)[0]))))];
const stubs = {
  '@clerk/clerk-react': 'export const ClerkProvider=({children})=>children;export const useUser=()=>({isLoaded:true,isSignedIn:false,user:null});export const useClerk=()=>({signOut:()=>{}});export const useAuth=()=>({getToken:async()=>null});export const SignIn=()=>null;export const UserButton=()=>null;',
  recharts: chartNames.map((n) => 'export const ' + n + '=()=>null;').join('\n'),
  xlsx: 'export const read=()=>({});export const utils={};export default {read,utils};',
  db: 'export const db=globalThis.__db;',
};
const out = 'furnishings-bundle' + (mutantIdx >= 0 ? '-m' + mutantIdx : '') + '.cjs';
process.on('exit', () => { try { fs.unlinkSync(out); } catch {} });
await build({
  stdin: {contents: "export {default as App} from './App.jsx';export {FinancialsPage} from './App3.jsx';export {BrainPage} from './App2.jsx';export * as F from './furnishingsCost.js';", resolveDir: src, loader: 'js'},
  bundle: true, format: 'cjs', platform: 'node', jsx: 'automatic', external: ['react', 'react-dom', 'react-dom/client'], define: {'import.meta.env': '{}'}, outfile: out, logLevel: 'silent',
  plugins: [{name: 'offline-only', setup(b) {
    if (mutantIdx >= 0) b.onLoad({filter: /(App[23]?\.jsx|furnishingsCost\.js)$/}, (a) => {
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
Object.assign(globalThis, {window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, localStorage: dom.window.localStorage, sessionStorage: dom.window.sessionStorage, IS_REACT_ACT_ENVIRONMENT: true, requestAnimationFrame: (f) => setTimeout(() => f(performance.now() + 1e6), 0), cancelAnimationFrame: clearTimeout});
signedIn();
window.matchMedia = () => ({matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}}); globalThis.matchMedia = window.matchMedia;
window.HTMLElement.prototype.scrollIntoView = () => {}; window.scrollTo = () => {};
const prints = []; window.open = () => ({closed: false, print() {}, document: {write: (h) => prints.push(h), close() {}}});
Object.defineProperty(globalThis, 'navigator', {value: window.navigator, configurable: true});
const Y = new Date().getFullYear(), d1 = Y + '-01-01', last = (Y - 1) + '-12-20';
let loaded = null, locks = []; const bulk = [], listeners = {};
globalThis.__db = new Proxy({fetchPeriodLocks: async () => locks, loadAll: async () => loaded, saveSops: async (r) => { bulk.push(r); return {ok: true}; }, onTableChange: (t, f) => { listeners[t] = f; return () => {}; }, onPresence: () => () => {}, fetchUsers: async () => [], fetchTombstones: async () => [], fetchAccounts: async () => [], fetchSops: async () => [], sopFromDb: (s) => s}, {get: (o, k) => o[k] || (async () => ({ok: true}))});
let plan = [], bodies = [];
globalThis.fetch = async (url, opts) => {
  if (String(url).includes('/api/brain')) { bodies.push(JSON.parse(opts.body)); const d = plan.shift() || {content: [{type: 'text', text: 'Done.'}], stop_reason: 'end_turn'}; return {ok: true, status: 200, headers: {get: () => 'application/json'}, json: async () => d, text: async () => JSON.stringify(d)}; }
  return {ok: true, status: 200, headers: {get: () => 'application/json'}, json: async () => ({}), text: async () => ''};
};
const quiet = console.error; console.error = (...a) => /act\(|not wrapped/.test(String(a[0])) ? undefined : quiet(...a);
const require = createRequire(import.meta.url); const React = require('react'); const {act} = React; const {createRoot} = require('react-dom/client');
const {App, FinancialsPage, BrainPage, F} = require('./' + out);

// ---- the rules ----
const shipKey = (s) => s ? 'X' : '';
const jobs = [{id: 'JOB-1', name: 'Lincoln School', customer: 'C1', createdDate: d1, docStatuses: {}}, {id: 'JOB-2', name: 'Adams School', customer: 'C1', createdDate: d1, docStatuses: {}}];
const vendors = [{id: 'V1', name: 'Chair Co'}, {id: 'V2', name: 'Table Works'}, {id: 'V3', name: "Bob's Installation"}, {id: 'V4', name: 'Desk Mfg'}];
const li = (id, jobId, vendor, description, unitCost, qty, got = qty) => ({id, jobId, vendor, description, unitCost, qtyOrdered: qty, qtyReceived: got});
const lineItems = [
  li('1', 'JOB-1', 'V1', 'Stack chair', 100, 10), li('2', 'JOB-1', 'V1', 'Freight', 50, 1),     // bill last year 1,050, 50 freight
  li('3', 'JOB-1', 'V2', 'Table', 300, 2), li('4', 'JOB-1', 'V2', 'Tariff Surcharge', 20, 1),    // bill this year 620, 40 booked by hand
  li('5', 'JOB-2', 'V3', 'Set in place', 500, 1),                                                // installer: labor
  li('6', 'JOB-2', 'V4', 'Desk', 200, 1),                                                        // received, never entered
  li('7', 'JOB-2', 'V1', 'Bench', 70, 1), li('8', 'JOB-2', 'V2', 'Shelf', 90, 1),                // void, deleted
];
const statuses = {
  'BILL-JOB1-V1': {status: 'paid', vendorInvNum: 'CH-5501', payments: [{date: d1, amount: 1050, checkNum: '9001'}]}, 'BILL-JOB1-V1__date': last,
  'BILL-JOB1-V2': {vendorInvNum: 'TW7702', payments: [{date: d1, amount: 600, checkNum: '9002'}, {date: d1, amount: 20, checkNum: ''}]}, 'BILL-JOB1-V2__date': d1,
  'BILL-JOB2-V3': {status: 'paid', vendorInvNum: '8803'}, 'BILL-JOB2-V3__date': d1,
  'BILL-JOB2-V1': {status: 'void', vendorInvNum: '1'}, 'BILL-JOB2-V1__date': d1, 'BILL-JOB2-V2': {status: 'paid', deleted: true}, 'BILL-JOB2-V2__date': d1,
};
const rec = (id, cat, c) => ({id, cat, title: id, content: JSON.stringify(c)});
const bank = (id, description, category, amount, extra = {}) => rec(id, 'ManualTxn', {date: d1, description, category, amount: String(amount), type: 'expense', plaidId: 'p-' + id, ...extra});
const hand = (id, description, category, amount) => rec(id, 'ManualTxn', {date: d1, description, category, amount: String(amount), type: 'expense'});
const sops = [
  rec('DOC_STATUSES_GLOBAL', 'DocStatuses', statuses),
  rec('INV-1', 'Invoice', {id: 'INV-1', jobId: 'JOB-1', invoiceNum: '10001', date: d1, total: 5000, kind: 'full', lines: [{lineItemId: '1', qty: 1, unitPrice: 5000}]}),
  rec('SB-1', 'StandaloneBill', {jobId: 'JOB-2', vendorName: 'Chair Co', amount: 80, creditDate: d1, refNumber: 'CH-6000', paid: true, checkNum: '9003', payDate: d1}),
  rec('SB-2', 'StandaloneBill', {jobId: '', vendorName: 'Print Shop', amount: 999, creditDate: d1}),
  rec('SB-3', 'StandaloneBill', {jobId: 'JOB-2', vendorName: 'Chair Co', amount: 777, creditDate: d1, void: true}),
  rec('VC-1', 'VendorCredit', {jobId: 'JOB-1', vendorName: 'Table Works', amount: 30, creditDate: d1, refNumber: 'CM-1'}),
  hand('H1', 'TW7702 - Table Works (freight bill)', 'Freight', 40),
  hand('H2', 'TW7702 - Other Vendor (freight bill)', 'Freight', 5),
  hand('H3', 'Old hand entry', 'COGS - Vendor Payments', 4662),
  bank('B1', 'CK # 9001', 'COGS - Vendor Payments', 1050), bank('B2', 'CK # 9002', 'COGS - Vendor Payments', 640), bank('B3', 'CK # 9003', 'Meals', 80),
];
const parsed = sops.filter((s) => s.cat === 'ManualTxn').map((s) => ({id: s.id, ...JSON.parse(s.content)}));
const booked = F.bookedEntries(parsed.filter((t) => !t.plaidId && t.category === 'Freight'), [{vendorName: 'Chair Co', ref: 'CH-5501', lines: [{amount: 50}]}]);
const all = F.furnishingsBills({jobs, lineItems, vendors, statuses, sops, booked, shipKey});
const by = Object.fromEntries(all.rows.map((r) => [r.id, r.amount]));
assert.equal(by['BILL-JOB1-V1'], 1000, 'freight on a bill is not furnishings, and is taken off once when it is also booked by hand');
assert.equal(by['BILL-JOB1-V2'], 580, 'freight booked by hand for the same vendor invoice comes off once; a tariff surcharge stays; another vendor with that number does not count');
assert.equal(by['BILL-JOB2-V3'], 0, 'an installer bill is labor, not furnishings');
assert.deepEqual([by['SB-1'], by['VC-1'], by['SB-2'], by['SB-3'], by['BILL-JOB2-V1'], by['BILL-JOB2-V2'], by['BILL-JOB2-V4']], [80, -30, undefined, undefined, undefined, undefined, undefined], 'credits reduce it; overhead, void, deleted and never-entered bills stay out');
assert.deepEqual(all.waiting, {count: 1, amount: 200}, 'a received order with no bill entered is reported');
const now = F.furnishingsForPeriod(all, d1, Y + '-12-31'), before = F.furnishingsForPeriod(all, (Y - 1) + '-01-01', (Y - 1) + '-12-31');
assert.equal(now.total, 630, 'this year: 580 + 80 - 30, by bill date'); assert.equal(before.total, 1000, 'a bill dated last year and paid this year is last year\'s cost');
const twoBills = F.furnishingsBills({jobs, lineItems: [li('a', 'JOB-1', 'V1', 'Chair', 100, 1), li('b', 'JOB-2', 'V1', 'Chair', 100, 1)], vendors, statuses: {'BILL-JOB1-V1': {vendorInvNum: 'ZZ9911'}, 'BILL-JOB2-V1': {vendorInvNum: 'ZZ9911'}}, sops: [], booked: [{description: 'ZZ9911 Chair Co', amount: 60}], shipKey});
assert.equal(twoBills.rows.reduce((s, r) => s + r.amount, 0), 140, 'one hand entry is used once when two bills share an invoice');
for (const [text, vendor, want] of [['UPS Freight', 'X', true], ['Union Installation - Upper Campus', 'X', true], ['Unload, Distribute and Install: 32 tables', 'X', true], ['Custom countertop, install included', 'X', false], ['Assembled bookcase', 'X', false], ['Tariff Surcharge', 'X', false], ['Roller shades', 'Best Installations', false], ['Chair, freight included', 'X', false], [null, null, false]]) assert.equal(F.isFreightOrLabor(text, vendor), want, String(text));
const num = (x) => (/CK\s*#\s*(\d+)/.exec(x || '') || [])[1] || '';
const checks = F.checksOnBills({jobs, lineItems, statuses, sops, shipKey});
const found = F.matchedChecks(parsed, checks, num);
assert.deepEqual(found.matches.map((m) => m.txn.id), ['B1'], 'number and amount must agree, and a category a person chose is left alone');
assert.equal(found.differs, 1, 'same number, other amount is only counted');
assert.equal(F.matchedChecks([{id: 'old', type: 'expense', date: (Y - 3) + '-01-01', description: 'CK # 9001', category: 'COGS - Vendor Payments', amount: '1050'}], checks, num).matches.length, 0, 'an old checkbook number is not this check');
for (const bad of [null, undefined, [], [null, {}]]) assert.equal(F.matchedChecks(bad, checks, num).matches.length, 0);
console.log('PASS furnishings comes from entered bills by bill date, without freight, labor or anything booked by hand');

// ---- Financials page ----
const settle = (ms = 60) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const text = () => document.body.textContent;
const click = async (label) => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === label); assert.ok(b, 'button ' + label); await act(async () => b.click()); await settle(); };
const sale = (id) => ({totalRevenue: id === 'JOB-1' ? 5000 : 0, totalCost: 9999, margin: 0, totalOrdered: 0, totalReceived: 0});
const added = [];
const props = {jobs, lineItems, vendors, customers: [{id: 'C1', name: 'District'}], reps: [], getJobItems: (id) => lineItems.filter((i) => i.jobId === id), getJobFinancials: sale, _commissionFor: () => 0, _bankTxnHash: () => '', notify() {}, triggerPrint() {}, dateFilter: 'all', jobNum: () => 1, jobReportDate: (j) => j.createdDate, customSops: sops, addSop: (s) => added.push(s), deleteSop() {}, setPage() {}, setSelectedJob() {}, setGlobalSearch() {}, currentUser: {name: 'Tester', role: 'admin'}, userRole: 'admin', confirm: async () => true, setJobs() {}, updateRep() {}, addRep() {}, deleteRep() {}, db: globalThis.__db};
let root = createRoot(document.getElementById('root')); await act(async () => root.render(React.createElement(FinancialsPage, props))); await settle();
await click('YTD'); await click('P&L'); await click('Expand All');
assert.match(text(), /50000 Cost of Goods Sold:CGS Furnishings Sold:Furnishings Sold/); assert.doesNotMatch(text(), /Job Costs by Vendor/, 'job costs no longer count beside the bills');
const furn = 'BILL-JOB1-V2'; assert.ok(text().includes('Table Works #TW7702'), furn + ' is listed'); assert.ok(!text().includes('CH-5501'), 'last year\'s bill is not in this year');
assert.doesNotMatch(text(), /COGS - Vendor Payments|Old hand entry|CK #/, 'neither checks nor hand-entered vendor payments reach the P&L');
assert.match(text(), /NET INCOME\$4,325/, '5000 sales - 630 furnishings - 45 freight'); assert.match(text(), /1 received purchase order has no vendor bill entered yet/);
await click('Export PDF'); assert.match(prints.at(-1), /Furnishings Sold.{0,300}\$630\.00/); assert.match(prints.at(-1), /NET INCOME.{0,250}\$4325\.00/, 'the PDF matches the screen');
await act(async () => root.unmount());

// Matching a payment on the Bills tab, starting from a check already moved to Accounts Payable by hand.
document.body.innerHTML = '<div id="root"></div>';
const vb = rec('VB-1', 'VendorBill', {vendorName: 'Chair Co', ref: '1', date: d1, dueDate: d1, total: 25, lines: [{category: 'Meals', amount: 25}], payments: []});
const payable = (category) => [vb, bank('B9', 'CK # 9009 Chair Co', category, 25, category === 'Accounts Payable' ? {type: 'liability'} : {})];
for (const category of ['COGS - Vendor Payments', 'Accounts Payable']) {
  added.length = 0; document.body.innerHTML = '<div id="root"></div>'; root = createRoot(document.getElementById('root')); await act(async () => root.render(React.createElement(FinancialsPage, {...props, customSops: payable(category)}))); await settle();
  await click('Bills'); const pay = document.querySelector('.vb-pay'); assert.ok(pay, 'the open bill has a Pay button'); await act(async () => pay.click()); await settle();
  const hit = document.querySelector('.vb-match'); assert.ok(hit, 'a check under ' + category + ' can be matched'); await act(async () => hit.click()); await settle();
  await act(async () => document.querySelector('.vb-record').click()); await settle();
  const saved = JSON.parse(added.find((s) => s.id === 'B9').content); assert.equal(saved.category, 'Accounts Payable'); assert.equal(saved.billId, 'VB-1');
  await act(async () => root.unmount());
}
document.body.innerHTML = '<div id="root"></div>'; const sent = []; root = createRoot(document.getElementById('root'));
await act(async () => root.render(React.createElement(FinancialsPage, {...props, vendorChecks: found, moveChecksToPayable: async (l) => { sent.push(l); return {ok: true, moved: l.length, locked: 0}; }}))); await settle();
await click('Banking'); assert.match(text(), /1 check matches a vendor bill by check number and amount\. 1 more shares a check number/);
await click('Move to Accounts Payable'); assert.deepEqual(sent.map((l) => l.map((m) => m.txn.id)), [['B1']], 'the button moves the matched checks');
await act(async () => root.unmount());
console.log('PASS Financials P&L, PDF, bill matching and the Accounts Payable button');

// ---- Brain ----
document.body.innerHTML = '<div id="root"></div>';
function Host(p) { const [h, setH] = React.useState([]); const [l, setL] = React.useState(false); return React.createElement(BrainPage, {...props, updateJob() {}, addJob() {}, updateLineItem() {}, addLineItem() {}, deleteLineItem() {}, addCustomer() {}, updateCustomer() {}, addVendor() {}, updateVendor() {}, deleteJob() {}, setBrainQuery() {}, pendingBrainFile: null, setPendingBrainFile() {}, pendingBrainEmail: null, setPendingBrainEmail() {}, lineItemShipTos: {}, ...p, brainHistory: h, setBrainHistory: setH, brainLoading: l, setBrainLoading: setL}); }
plan = [{content: [{type: 'tool_use', id: 't1', name: 'profit_and_loss', input: {year: Y}}], stop_reason: 'tool_use'}];
root = createRoot(document.getElementById('root')); await act(async () => root.render(React.createElement(Host, {brainQuery: 'show the P&L'}))); await settle();
const box = document.querySelector('input[placeholder]:not([type=file])'); await act(async () => box.dispatchEvent(new window.KeyboardEvent('keydown', {key: 'Enter', bubbles: true}))); await settle(); await settle();
const res = bodies.flatMap((b) => b.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : []).filter((c) => c.type === 'tool_result')))[0];
assert.match(res.content, /Furnishings Sold \| \$630\.00/); assert.match(res.content, /\| Net income \| \$4,325\.00 \|/, 'the Brain gives the same P&L as the page');
await act(async () => root.unmount()); console.log('PASS Brain P&L matches the page');

// ---- the app: existing matches wait for the button, a new one moves by itself ----
document.body.innerHTML = '<div id="root"></div>';
loaded = {jobs, lineItems, vendors, customers: [{id: 'C1', name: 'District'}], reps: [], sops: [...sops, bank('B4', 'CK # 9004', 'COGS - Vendor Payments', 15), bank('B5', 'CK # 9005', 'COGS - Vendor Payments', 16, {date: last})]};
locks = [{period: last.slice(0, 7), status: 'closed'}];
root = createRoot(document.getElementById('root')); await act(async () => root.render(React.createElement(App))); await settle(200); await settle(200);
assert.equal(bulk.length, 0, 'opening the app does not recategorize checks that already matched');
const paid = (n, amount) => ({...rec('SB-' + n, 'StandaloneBill', {jobId: 'JOB-2', vendorName: 'Chair Co', amount, creditDate: last, paid: true, checkNum: String(n), payDate: last}), title: 'x'});
await act(async () => listeners.sops({type: 'INSERT', record: paid(9005, 16)})); await settle();
assert.equal(bulk.length, 0, 'a check in a closed month is left alone');
await act(async () => listeners.sops({type: 'INSERT', record: paid(9004, 15)})); await settle();
assert.equal(bulk.length, 1, 'a payment recorded with the check number moves its check'); assert.deepEqual(bulk[0].map((r) => r.id), ['B4']);
const moved = JSON.parse(bulk[0][0].content); assert.equal(moved.category, 'Accounts Payable'); assert.equal(moved.amount, '15'); assert.equal(moved.plaidId, 'p-B4'); assert.equal(moved.categoryBefore, 'COGS - Vendor Payments');
await settle(); assert.equal(bulk.length, 1, 'and only once');
await act(async () => root.unmount()); console.log('PASS a new match moves its check to Accounts Payable; older ones wait for the button');
process.exit(0);
