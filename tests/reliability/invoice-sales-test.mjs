import {signedIn} from './signed-in.mjs';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
// The real FinancialsPage, BrainPage and CommissionsPage in jsdom with synthetic records and no network.
// Sales on the P&L are the invoices dated in the period. Customer deposits settle Accounts Receivable.
const mutantIdx = process.argv.includes('--mutant') ? Number(process.argv[process.argv.indexOf('--mutant') + 1]) : -1;
const MUTANTS = [
  ['App3.jsx', 'const totalRev=sales.total+sales.undatedTotal+manualRevenue;', 'const totalRev=filteredJobs.reduce((s,j)=>s+getJobFinancials(j.id).totalRevenue,0)+manualRevenue;'],
  ['App3.jsx', "t.type==='revenue'&&_isManualPL(t)&&!isCustomerDeposit(t)).reduce", "t.type==='revenue'&&_isManualPL(t)).reduce"],
  ['App3.jsx', "t.type==='revenue'&&_isManualPL(t)&&!isCustomerDeposit(t)).forEach", "t.type==='revenue'&&_isManualPL(t)).forEach"],
  ['App2.jsx', 'if(isCustomerDeposit(t)){deposits++;depositTotal+=a}else ', ''],
  ['App2.jsx', 'const totalRev=sales.total+sales.undatedTotal+manualRev,', 'const totalRev=pj.reduce((s,j)=>s+getJobFinancials(j.id).totalRevenue,0)+manualRev,'],
  ['invoiceSales.js', "SALES_LABEL = '40000 Sales'", "SALES_LABEL = 'Job Revenue'"],
  ['invoiceSales.js', 'invoices.filter((i) => i.date && inRange(i.date))', 'invoices.filter((i) => i.date)'],
  ['invoiceSales.js', 'if (byJob.has(job.id)) {', 'if (false) {'],
  ['invoiceSales.js', 'if (missing > 0.5)', 'if (false)'],
  ['invoiceSales.js', "job.paymentStatus === 'paid' ? Math.max(num(i.qtyOrdered), num(i.qtyInvoiced)) : num(i.qtyInvoiced)", 'num(i.qtyInvoiced)'],
  ['invoiceSales.js', "billed - (covered.get(i.id) || 0)", 'billed'],
  ['invoiceSales.js', "return cents(value - credit);", 'return cents(value);'],
  ['invoiceSales.js', "num(i.priceExtended) > 0 ? ", 'false ? '],
  ['invoiceSales.js', "(status === 'sent' ? hasDate : ", '(false ? hasDate : '],
  ['invoiceSales.js', "num(i.qtyInvoiced) > 0) || job.paymentStatus === 'paid'", "num(i.qtyInvoiced) > 0) || job.paymentStatus !== 'unpaid'"],
  ['invoiceSales.js', "|| items.some((i) => num(i.qtyInvoiced) > 0) ||", '||'],
  ['invoiceSales.js', '&& filed > worth + 0.5', ''],
  ['invoiceSales.js', 'seen.has(same) &&', 'false &&'],
  ['invoiceSales.js', 'if (!issued || Math.abs(worth) < 0.005) continue;', ''],
  ['invoiceSales.js', "const undated = invoices.filter((i) => !i.date)", "const undated = invoices.filter((i) => false)"],
  ['invoiceSales.js', '(!job && (known.has(r.jobId) || !seesAll))', 'false'],
  ['App3.jsx', 'fmt(jobViewRev)}</td>', 'fmt(totalRev)}</td>'],
  ['App3.jsx', '<AnimatedNumber value={jobViewCost}', '<AnimatedNumber value={totalCost}'],
];
const src = path.resolve('../../src');
const chartNames = [...new Set(['App.jsx', 'App2.jsx', 'App3.jsx'].flatMap((f) => [...fs.readFileSync(src + '/' + f, 'utf8').matchAll(/import\s*\{([^}]+)\}\s*from\s*["']recharts["']/g)].flatMap((m) => m[1].split(',').map((n) => n.trim().split(/\s+as\s+/)[0]))))];
const stubs = {
  '@clerk/clerk-react': 'export const ClerkProvider=({children})=>children;export const useUser=()=>({isLoaded:true,isSignedIn:false,user:null});export const useClerk=()=>({signOut:()=>{}});export const useAuth=()=>({getToken:async()=>null});export const SignIn=()=>null;export const UserButton=()=>null;',
  recharts: chartNames.map((n) => 'export const ' + n + '=()=>null;').join('\n'),
  xlsx: 'export const read=()=>({});export const utils={};export default {read,utils};',
  db: 'export const db=globalThis.__db;',
};
const out = 'invoice-sales-bundle' + (mutantIdx >= 0 ? '-m' + mutantIdx : '') + '.cjs';
await build({
  stdin: {contents: "import './App.jsx';export {issuedInvoices,invoiceSales} from './invoiceSales.js';export {FinancialsPage} from './App3.jsx';export {BrainPage} from './App2.jsx';", resolveDir: src, loader: 'js'},
  bundle: true, format: 'cjs', platform: 'node', jsx: 'automatic', external: ['react', 'react-dom', 'react-dom/client'], define: {'import.meta.env': '{}'}, outfile: out,
  plugins: [{name: 'offline-only', setup(b) {
    if (mutantIdx >= 0) b.onLoad({filter: /(App[23]\.jsx|invoiceSales\.js)$/}, (a) => {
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
const {FinancialsPage, BrainPage, issuedInvoices, invoiceSales} = require('./' + out);
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 60)); });
const text = () => document.body.textContent;

// Synthetic books. The period under test is January of this year; every invoice is written by hand below.
const Y = new Date().getFullYear(), jan = Y + '-01-', prior = (Y - 1) + '-12-20';
const J = (n, over) => ({id: 'JOB-' + n, name: 'Job ' + n, customer: 'C-' + n, salesRep: 'S1', createdDate: jan + '01', terms: 'Net 30', phase: 'Invoiced', paymentStatus: 'unpaid', docStatuses: {}, ...over});
const jobs = [
  J('A001'),                                              // two part invoices, one dated in the period
  J('A002', {paymentStatus: 'paid'}),                     // invoiced last year, paid by a January deposit
  J('A003'),                                              // before the register: invoice document dated in the period
  J('A004', {paymentStatus: 'paid'}),                     // paid, no invoice date anywhere
  J('A005', {phase: 'Quoting'}),                          // never invoiced
  J('A006'),                                              // the same invoice filed under two numbers
  J('A007'),                                              // two real invoices that happen to be alike
];
const worth = {'JOB-A001': 1000, 'JOB-A002': 7000, 'JOB-A003': 300, 'JOB-A004': 450, 'JOB-A005': 90000, 'JOB-A006': 80, 'JOB-A007': 50};
const cost = {'JOB-A005': 90};
// P&L cost is the vendor bill dated in January ($600), whatever the job cost says ($90).
const items = [{id: 'L-B', jobId: 'JOB-A005', vendor: 'V1', description: 'Chairs', unitCost: 60, unitPrice: 0, qtyOrdered: 10, qtyReceived: 10}];
const inv = (id, jobId, invoiceNum, date, total, lines) => ({id, cat: 'Invoice', title: invoiceNum, content: JSON.stringify({id, invoiceNum, jobId, docNum: 'INV-' + jobId.slice(-4) + '-' + jobId.slice(-4), date, total, kind: 'full', lines: lines || [{lineItemId: 'L-' + id, qty: 1, unitPrice: total}]})});
const same = (n, p) => [{lineItemId: 'L-' + n, qty: 1, unitPrice: p}];
const txn = (id, category, amount, type, extra) => ({id, cat: 'ManualTxn', title: id, content: JSON.stringify({date: jan + '05', description: 'Entry ' + id, category, amount: String(amount), type, ...extra})});
const sops = [
  inv('I1', 'JOB-A001', '10001', jan + '01', 600), inv('I2', 'JOB-A001', '10002', Y + '-02-01', 400),
  inv('I3', 'JOB-A002', '10003', prior, 7000),
  inv('I4', 'JOB-A006', '10004', jan + '10', 80, same('dup', 80)), inv('I5', 'JOB-A006', '10005', jan + '10', 80, same('dup', 80)),
  inv('I6', 'JOB-A007', '10006', jan + '31', 25, same('rep', 25)), inv('I7', 'JOB-A007', '10007', jan + '31', 25, same('rep', 25)),
  {id: 'BAD', title: 'BAD', cat: 'Invoice', content: '{not json'}, {id: 'NUL', title: 'NUL', cat: 'Invoice', content: 'null'},
  {id: 'DOC_STATUSES_GLOBAL', title: 'Statuses', cat: 'DocStatuses', content: JSON.stringify({'INV-A003-A003': 'approved', 'INV-A003-A003__date': jan + '31', 'INV-A004-A004': 'approved', 'BILL-A005-V1': {status: 'paid', vendorInvNum: 'CH100'}, 'BILL-A005-V1__date': jan + '08'})},
  txn('TXN-1', 'Revenue - Product Sales', 7000, 'revenue'),               // pays invoice 10003
  txn('TXN-2', 'Revenue - Product Sales', 1234, 'revenue', {plaidId: 'p1'}), // bank feed, already off the P&L
  txn('TXN-3', '42400 Commission Income', 111, 'revenue'),                // not an invoice: still income
  txn('TXN-4', 'Office Expense', 11, 'expense'),
];
const fin = (id) => ({totalRevenue: worth[id] || 0, totalCost: cost[id] || 0, margin: 0, totalOrdered: 0, totalReceived: 0, totalInvoiced: 0});
const records = sops.filter((s) => s.cat === 'Invoice').map((s) => { try { return JSON.parse(s.content); } catch { return null; } }).filter(Boolean);
const statuses = JSON.parse(sops.find((s) => s.id === 'DOC_STATUSES_GLOBAL').content);
const between = (a, b) => (d) => d >= a && d <= b;
const source = {jobs, allJobs: jobs, lineItems: [], records, statuses, amountOf: (r) => r.total, getJobFinancials: fin, reportDate: (j) => j.createdDate};

// The calculation: Sales is exactly the invoices dated in the period, whatever the period.
let s = invoiceSales({...source, inRange: between(jan + '01', jan + '31')});
assert.equal(s.total, 600 + 80 + 25 + 25 + 300, 'January sales are the invoices dated in January, first and last day included');
assert.equal(s.undatedTotal, 450, 'a paid job with no invoice date is kept apart');
assert.deepEqual(s.duplicates.map((d) => d.invoiceNum), ['10005'], 'only the repeated invoice is dropped');
assert.equal(s.isInvoiced('JOB-A005'), false, 'a quote is not a sale');
assert.equal(invoiceSales({...source, inRange: between(Y + '-02-01', Y + '-02-28')}).total, 400, 'the second part invoice counts in its own month');
assert.equal(invoiceSales({...source, inRange: between((Y - 1) + '-12-01', (Y - 1) + '-12-31')}).total, 7000, 'an invoice paid later stays in its invoice month');
assert.equal(invoiceSales({...source, records: [{id: 'x', jobId: 'JOB-A003', invoiceNum: '9', date: 'soon', total: 300}], statuses: {}, inRange: between(jan + '01', jan + '31')}).undatedTotal, 300 + 450 + 7000, 'an unreadable date is no date');
assert.equal(invoiceSales({...source, records: [{id: 'x', jobId: 'GONE', invoiceNum: '9', date: jan + '02', total: 5}], inRange: between(jan + '02', jan + '02')}).total, 5, 'an invoice outlives its deleted job');
assert.equal(invoiceSales({...source, jobs: [jobs[0]], inRange: between(jan + '01', jan + '31')}).total, 600, 'a limited login sees only its own jobs');
assert.deepEqual(issuedInvoices({jobs: null, records: null, statuses: null, amountOf: () => 0, getJobFinancials: () => null}), {invoices: [], duplicates: []}, 'no data is no sales');
// Invoicing outside the register, deposits before invoicing, and emailed proformas.
const one = (job, over) => { const r = invoiceSales({jobs: [job], lineItems: [], records: [], statuses: {}, amountOf: (x) => x.total, getJobFinancials: () => ({totalRevenue: 10000}), reportDate: (j) => j.createdDate, inRange: () => true, ...over}); return [r.total, r.undatedTotal]; };
const reg = [{id: 'r', jobId: 'JOB-B1', invoiceNum: '1', date: jan + '05', total: 4000}], line = (q, over) => [{id: 'L1', jobId: 'JOB-B1', unitPrice: 1000, qtyOrdered: 10, qtyInvoiced: q, ...over}];
const lined = (qty, total, id = 'L1') => [{...reg[0], total, lines: [{lineItemId: id, qty, unitPrice: 1000}]}];
assert.deepEqual(one(J('B1'), {records: reg, lineItems: line(10)}), [4000, 6000], 'invoiced quantities beyond the register are shown, not lost');
assert.deepEqual(one(J('B1', {paymentStatus: 'paid'}), {records: lined(4, 4000), lineItems: line(0)}), [4000, 6000], 'a job paid in full was invoiced in full');
assert.deepEqual(one(J('B1'), {records: reg, lineItems: line(4)}), [4000, 0], 'the part not invoiced yet is not a sale');
assert.deepEqual(one(J('B1'), {records: lined(10, 9500), lineItems: line(10)}), [9500, 0], 'a discounted invoice for every line leaves nothing over');
assert.deepEqual(one(J('B1'), {records: lined(4, 4500), lineItems: line(10)}), [4500, 6000], 'freight on one invoice does not hide part of another');
assert.deepEqual(one(J('B1'), {records: lined(10, 10000, 'OLD'), lineItems: line(10)}), [10000, 0], 'a line re-entered on the job is not billed twice');
assert.deepEqual(one(J('B1'), {records: lined(1, 2500), lineItems: line(2, {unitPrice: 0, priceExtended: 5000, qtyOrdered: 2})}), [2500, 2500], 'a fixed line price is used');
assert.deepEqual(one(J('B1'), {lineItems: line(1, {unitPrice: 0, priceExtended: 10000, invoiceDate: jan + '09'})}), [10000, 0], 'a line with only a fixed price is still an invoice');
assert.deepEqual(one(J('B1', {paymentStatus: 'partial'})), [0, 0], 'a deposit before invoicing is not a sale');
const doc = 'INV-' + 'JOBB1'.slice(-4) + '-CB1';
assert.deepEqual(one(J('B1'), {statuses: {[doc]: 'sent', [doc + '__proforma__date']: jan + '05'}}), [0, 0], 'an emailed proforma is not a sale');
assert.deepEqual(one(J('B1'), {statuses: {[doc]: 'sent', [doc + '__date']: jan + '05'}}), [10000, 0], 'a sent invoice with its invoice date is');
assert.deepEqual(one(J('B1'), {statuses: {[doc]: 'approved'}}), [0, 10000], 'an approved invoice with no date is kept apart');
console.log('PASS invoice sales: by invoice date, once each, undated kept apart');

const props = {
  jobs, allJobs: jobs, lineItems: items, vendors: [{id: 'V1', name: 'Chair Co'}], customers: [], reps: [{id: 'S1', name: 'Rep One', territory: 'IL', commissionRate: 0}],
  getJobItems: () => [], getJobFinancials: fin, _commissionFor: () => 0,
  _bankTxnHash: () => '', notify() {}, triggerPrint() {}, dateFilter: 'all', jobNum: () => 1, jobReportDate: (j) => j.createdDate, customSops: sops, addSop() {}, deleteSop() {},
  setPage() {}, setSelectedJob() {}, setGlobalSearch() {}, currentUser: {name: 'Tester', role: 'admin'}, userRole: 'admin', confirm: async () => true, setJobs() {}, updateRep() {}, addRep() {}, deleteRep() {}, db: globalThis.__db,
};
const mount = async (C, p) => { const r = createRoot(document.getElementById('root')); await act(async () => r.render(React.createElement(C, p))); await settle(); return r; };
const click = async (label) => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === label); assert.ok(b, 'button ' + label); await act(async () => b.click()); await settle(); };
const setDate = async (el, v) => { Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(el, v); await act(async () => { el.dispatchEvent(new window.Event('input', {bubbles: true})); el.dispatchEvent(new window.Event('change', {bubbles: true})); el.dispatchEvent(new window.FocusEvent('focusout', {bubbles: true})); }); await settle(); };

// January: 1,030 sales + 450 undated + 111 commission income = 1,591 revenue; 611 costs; 980 net.
let root = await mount(FinancialsPage, props);
const dates = [...document.querySelectorAll('input[type=date]')]; assert.ok(dates.length >= 2, 'From and To');
await setDate(dates[0], jan + '01'); await setDate([...document.querySelectorAll('input[type=date]')][1], jan + '31');
await click('P&L'); await click('Expand All');
assert.match(text(), /40000 Sales5 invoices.{0,12}\$1,030/, 'the Sales line reads 40000 Sales and equals the invoices dated in the period');
assert.doesNotMatch(text(), /Job Revenue/, 'the old line is gone');
assert.match(text(), /#10001 Job A001/); assert.doesNotMatch(text().split('COST OF GOODS SOLD')[0], /#10002|#10003|Job A005/, 'other periods and quotes are not listed');
assert.match(text(), /Sales with no invoice date on file1 invoice.{0,12}\$450/, 'undated invoices are visible, not dropped');
assert.match(text(), /42400 Commission Income/, 'other income still counts');
assert.doesNotMatch(text(), /Revenue - Product Sales/, 'the deposit is not a second sale');
assert.equal([...document.querySelectorAll('span')].filter((e) => e.textContent === '40000 Sales').length, 1, 'a deposit does not come back as a second 40000 Sales line');
assert.match(text(), /1 customer deposit totaling \$7,000(?:\.00)? applied to Accounts Receivable/, 'the page says where the deposit went');
assert.match(text(), /Invoice #10005 .{0,60}counted once/); assert.match(text(), /Furnishings Sold1 bill.{0,12}\$600/, 'cost is the vendor bill, by bill date');
assert.doesNotMatch(text(), /Job costs still follow/, 'the old cost note is gone');
assert.match(text(), /REVENUE\$1,591/); assert.match(text(), /NET INCOME\$980/);
await click('Export PDF');
assert.match(prints[0], /40000 Sales.{0,160}\$1030\.00/, 'the PDF shows the same Sales line'); assert.match(prints[0], /NET INCOME.{0,250}\$980\.00/); assert.match(prints[0], /applied to Accounts Receivable/);
await click('Overview'); assert.match(text(), /REVENUE\$1,591(?:\.00)?6 invoices/, 'the Overview agrees');
await click('Margins'); assert.match(text(), /TOTAL\$105,991(?:\.00)?\$101/, 'the job by job Margins total still adds up whole jobs, sales and costs');
await act(async () => root.unmount()); document.body.innerHTML = '<div id="root"></div>';
console.log('PASS P&L page, PDF and Overview take Sales from invoices and leave deposits in Accounts Receivable');

function Host(p) { const [h, setH] = React.useState([]); const [l, setL] = React.useState(false); return React.createElement(BrainPage, {...props, updateJob() {}, addJob() {}, updateLineItem() {}, addLineItem() {}, deleteLineItem() {}, addCustomer() {}, updateCustomer() {}, addVendor() {}, updateVendor() {}, deleteJob() {}, setBrainQuery() {}, pendingBrainFile: null, setPendingBrainFile() {}, pendingBrainEmail: null, setPendingBrainEmail() {}, lineItemShipTos: {}, ...p, brainHistory: h, setBrainHistory: setH, brainLoading: l, setBrainLoading: setL}); }
plan = [{content: [{type: 'tool_use', id: 't1', name: 'profit_and_loss', input: {month: Y + '-01'}}], stop_reason: 'tool_use'}];
root = await mount(Host, {brainQuery: 'show the P&L'});
const box = document.querySelector('input[placeholder]:not([type=file])'); await act(async () => box.dispatchEvent(new window.KeyboardEvent('keydown', {key: 'Enter', bubbles: true}))); await settle(); await settle();
const res = bodies.flatMap((b) => b.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : []).filter((c) => c.type === 'tool_result')))[0];
assert.ok(res && !res.is_error, 'the Brain ran the P&L: ' + res?.content);
assert.match(res.content, /\| 40000 Sales \(5 invoices by invoice date\) \| \$1,030\.00 \|/);
assert.match(res.content, /\| Total revenue \| \$1,591\.00 \|/, 'the Brain matches the page'); assert.match(res.content, /\| Net income \| \$980\.00 \|/);
assert.doesNotMatch(res.content, /Revenue - Product Sales/); assert.match(res.content, /1 customer deposit totaling \$7,000\.00 applied to Accounts Receivable/);
await act(async () => root.unmount()); dom.window.close();
console.log('PASS Brain P&L matches the page');
