import {signedIn} from './signed-in.mjs';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// Overdue invoices in the Brain, and reopening an invoice already on file (Maureen, Dec 31 2026).
// The Brain counted from the day a job was created, so invoices not due yet were listed as overdue.
// The real BrainPage and DocumentsPage, mounted in jsdom. Every name, number and amount is made up.
const mutantIdx = process.argv.includes('--mutant') ? Number(process.argv[process.argv.indexOf('--mutant') + 1]) : -1;
const A = '../../src/App.jsx', B = '../../src/App2.jsx';
const MUTANTS = [
  ['an invoice due today or later is not overdue', B, 'overdue:open.filter(r=>r.daysOverdue>0)', 'overdue:open.filter(r=>r.daysOverdue>-400)'],
  ['days are counted from the due date', B, 'parseLocalDate(r.dueDate).getTime())/86400000)', "parseLocalDate(r.job.createdDate).getTime())/86400000)"],
  ['jobs that cannot be aged are named', B, "if (unaged.length) msg +=", 'if (false) msg +='],
  ['the overdue list keeps to the customer asked for', B, 'aging.overdue.filter(r => wanted(r) && r.daysOverdue >= minDays)', 'aging.overdue.filter(r => r.daysOverdue >= minDays)'],
  ['the invoice list marks overdue from the due date', B, 'const overdue = !!oldest && oldest.daysOverdue > 0;', 'const overdue = !!oldest;'],
  ['a final notice is refused before the due date', B, "if (daysOverdue === 0 && (tone === 'final' || tone === 'firm')) return", 'if (false) return'],
  ['a reminder asks for the open balance', B, 'const invoicedTotal = jobOpen[0].open;', 'const invoicedTotal = jobOpen[0].record.total;'],
  ['a reminder names the invoice, not the job number', B, 'const docNum = jobOpen[0].invoiceNum;', "const docNum = _stableNumBrain('INV-', job.id, job.customer);"],
  ['the overdue total is the open balance', B, 'bucket[b] += r.open;', 'bucket[b] += r.record.total;'],
  ['a missing invoice date is never replaced by today', A, "resolveInvoiceDates({invoiceNum:record.invoiceNum,docNum:record.docNum,record},statuses,job.terms,'')", "resolveInvoiceDates({invoiceNum:record.invoiceNum,docNum:record.docNum,record},statuses,job.terms,'2026-01-01')"],
  ['a filed invoice can be opened', A, '{filedInvoiceDoc(job,r)&&<button className="inv-open"', '{false&&<button className="inv-open"'],
  ['it opens with the price it was filed at', A, 'unitPrice:price,displayPrice:price}', 'unitPrice:li?.unitPrice||price,displayPrice:li?.unitPrice||price}'],
  ['it opens with its own dates', A, "doc.filed?resolveInvoiceDates({invoiceNum:doc.filed.invoiceNum,docNum:doc.filed.docNum,record:doc.filed},docStatuses,job.terms,''):datesForDocument(doc)", 'datesForDocument(doc)'],
  ['a proforma on screen before never marks it', A, 'const asProforma=!doc.filed&&isProforma,', 'const asProforma=isProforma,'],
  ['an amount-only record is never turned into an invoice', A, 'if(!lines.length||Math.abs(invoiceLineTotal(lines)-invoiceAmount(r))>0.01)return null;', ''],
  ['a part-invoiced job is not rebuilt as an invoice', A, 'if(!billed.length||billed.some(i=>(Number(i.qtyInvoiced)||0)<(Number(i.qtyOrdered)||0)))return null;', ''],
  ['an older fully invoiced job can be opened', A, 'const u=unfiledInvoice(job);', 'const u=null;'],
  ['a line whose item was replaced prints what was filed', A, "...(same?li:{id:l.lineItemId,description:l.description||''})", '...li'],
];
const read = (f) => { const t = fs.readFileSync(f, 'utf8'); if (mutantIdx < 0 || MUTANTS[mutantIdx][1] !== f) return t; assert.equal(t.split(MUTANTS[mutantIdx][2]).length, 2, 'mutation anchor missing: ' + MUTANTS[mutantIdx][0]); return t.replace(MUTANTS[mutantIdx][2], () => MUTANTS[mutantIdx][3]); };
const chartNames = [...new Set(['App.jsx', 'App2.jsx', 'App3.jsx'].flatMap((f) => [...fs.readFileSync('../../src/' + f, 'utf8').matchAll(/import\s*\{([^}]+)\}\s*from\s*["']recharts["']/g)].flatMap((m) => m[1].split(',').map((n) => n.trim().split(/\s+as\s+/)[0]))))];
const stubs = {'@clerk/clerk-react': 'export const ClerkProvider=({children})=>children;export const useUser=()=>({isLoaded:true,isSignedIn:false,user:null});export const useClerk=()=>({signOut:()=>{}});export const useAuth=()=>({getToken:async()=>null});export const SignIn=()=>null;export const UserButton=()=>null;', recharts: chartNames.map((n) => 'export const ' + n + '=()=>null;').join('\n'), xlsx: 'export const read=()=>({});export const utils={};export default {read,utils};', db: 'export const db=globalThis.__db;'};
const bundle = 'invoice-aging-' + process.pid + '.cjs';
await build({stdin: {contents: "export {DocumentsPage} from './App.jsx';export {BrainPage} from './App2.jsx';export {FinancialsPage} from './App3.jsx';", resolveDir: '../../src', loader: 'js'}, bundle: true, format: 'cjs', platform: 'node', jsx: 'automatic', external: ['react', 'react-dom', 'react-dom/client'], define: {'import.meta.env': '{}'}, outfile: bundle, logLevel: 'silent', plugins: [{name: 'offline-only', setup(b) {
  b.onLoad({filter: /\/App2?\.jsx$/}, (a) => ({contents: read('../../src/' + a.path.split('/').pop()), loader: 'jsx', resolveDir: '../../src'}));
  b.onResolve({filter: /^(@clerk\/clerk-react|recharts|xlsx)$/}, (a) => ({path: a.path, namespace: 'stub'}));
  b.onResolve({filter: /supabase\.js$/}, () => ({path: 'db', namespace: 'stub'}));
  b.onLoad({filter: /.*/, namespace: 'stub'}, (a) => ({contents: stubs[a.path], loader: 'js'}));
}}]});
const dom = new JSDOM('<div id="root"></div>', {url: 'http://localhost/'});
Object.assign(globalThis, {FileReader: dom.window.FileReader, window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, localStorage: dom.window.localStorage, sessionStorage: dom.window.sessionStorage, IS_REACT_ACT_ENVIRONMENT: true, requestAnimationFrame: (f) => setTimeout(() => f(performance.now() + 1000), 0), cancelAnimationFrame: clearTimeout});
window.matchMedia = () => ({matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}}); globalThis.matchMedia = window.matchMedia;
Object.defineProperty(globalThis, 'navigator', {value: window.navigator, configurable: true});
globalThis.__db = new Proxy({fetchPeriodLocks: async () => []}, {get: (o, k) => o[k] || (async () => ({ok: true}))});
console.error = () => {};
// The clock stands at 11:30 PM local time on Dec 31 2026, where a UTC date would already read Jan 1.
const RealDate = Date; const NOW = new RealDate(2026, 11, 31, 23, 30).getTime();
globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(NOW); } static now() { return NOW; } };
signedIn();
const require = createRequire(import.meta.url); const React = require('react'); const {act} = React; const {createRoot} = require('react-dom/client');
let DocumentsPage, BrainPage, FinancialsPage; try { ({DocumentsPage, BrainPage, FinancialsPage} = require('./' + bundle)); } finally { fs.unlinkSync(bundle); }

// ---- made-up jobs ----
const customers = [{id: 'C-MAPL', name: 'Maple Schools', contact: 'Pat', email: 'pat@maple.test', address: '1 Elm St'}, {id: 'C-OAKC', name: 'Oak College', email: 'ap@oak.test'}];
const J = (n, name, customer, createdDate, paymentStatus = 'unpaid') => ({id: 'JOB-2026-' + n, name, customer, salesRep: 'S1', createdDate, terms: 'Net 30', phase: 'Complete', paymentStatus, docStatuses: {}});
const jobs = [
  J(101, 'Shades', 'C-MAPL', '2026-10-21'),              // created long ago, invoiced Dec 7, due Jan 6
  J(102, 'Stages', 'C-OAKC', '2026-11-11'),              // two invoices: one 20 days late, one due today; part paid
  J(103, 'Desks', 'C-MAPL', '2026-07-24'),               // invoiced before the register, 105 days late
  J(104, 'Stools', 'C-OAKC', '2026-06-01'),              // invoiced, no invoice date anywhere
  J(105, 'Lab', 'C-MAPL', '2026-06-11', 'partial'),      // payments cover the invoice, job still partial; most lines not invoiced
  J(106, 'Rugs', 'C-OAKC', '2026-05-01', 'paid'),        // paid
];
const L = (id, n, description, qtyInvoiced, unitPrice, extra = {}) => ({id, jobId: 'JOB-2026-' + n, vendor: 'V1', description, qtyOrdered: qtyInvoiced || 1, qtyReceived: qtyInvoiced, qtyInvoiced, unitPrice, unitCost: 1, ...extra});
const lineItems = [
  L('a1', 101, 'Blackout shade\nNordic', 2, 150), L('a2', 101, 'Swapped in later', 1, 40),
  L('b1', 102, 'Stage', 1, 1000),
  L('c1', 103, 'Desk', 4, 250), L('c2', 103, 'Freight', 1, 60),
  L('d1', 104, 'Stool', 3, 10),
  L('e1', 105, 'Extra billing', 1, 320), L('e2', 105, 'Cabinet', 0, 500),
  L('f1', 106, 'Rug', 1, 75),
];
const inv = (id, n, body) => ({id, cat: 'Invoice', title: id, content: JSON.stringify({id, jobId: 'JOB-2026-' + n, ...body})});
const statuses = {'INV-6103-MAPL': 'sent', 'INV-6103-MAPL__date': '2026-08-18', 'INV-6103-MAPL__due': '2026-09-17', 'INV-6105-MAPL__date': '2026-08-05', 'PAY-1': {jobId: 'JOB-2026-102', amount: 400, date: '2026-12-15'}, 'PAY-2': {jobId: 'JOB-2026-105', amount: 6000, date: '2026-09-27'}, 'PO-6103-V1': 'sent', 'PO-6101-V1': 'sent'};
const sops = () => [
  {id: 'DOC_STATUSES_GLOBAL', cat: 'DocStatuses', content: JSON.stringify(statuses)},
  // filed at $125 a shade; the job price was changed to $150 afterwards, and line a2 now holds another item
  inv('INVR-1', 101, {invoiceNum: '20701', docNum: 'INV-6101-MAPL', date: '2026-12-07', dueDate: '2027-01-06', kind: 'full', source: 'aios', total: 290, lines: [{lineItemId: 'a1', description: 'Blackout shade', qty: 2, unitPrice: 125}, {lineItemId: 'a2', description: 'Measure and install', qty: 1, unitPrice: 40}]}),
  inv('INVR-2', 102, {invoiceNum: '20683', docNum: '', date: '2026-11-11', dueDate: '', kind: 'external', source: 'external', total: 600, lines: []}),
  inv('INVR-3', 102, {invoiceNum: '20690', docNum: '', date: '2026-12-01', dueDate: '', kind: 'external', source: 'external', total: 1000, lines: []}),
  inv('INVR-4', 106, {invoiceNum: '20500', docNum: '', date: '2026-05-05', dueDate: '2026-06-04', kind: 'external', source: 'external', total: 75, lines: [{lineItemId: 'f1', description: 'Rug', qty: 1, unitPrice: 75}]}),
];

// ---- the Brain ----
let plan = [], bodies = [];
globalThis.fetch = async (url, opts) => { if (String(url) !== '/api/brain') return {ok: false, status: 404}; bodies.push(JSON.parse(opts.body)); const step = plan.shift() || {content: [{type: 'text', text: 'done'}], stop_reason: 'end_turn'}; return {ok: true, status: 200, headers: {get: () => 'application/json'}, json: async () => step}; };
const settle = async () => { for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)); }); };
const noop = () => {}; let staged = null;
const base = {jobs, allJobs: jobs, reps: [{id: 'S1', name: 'Rep'}], lineItems, vendors: [{id: 'V1', name: 'Vendor'}], customers, getJobFinancials: () => ({totalRevenue: 9999, totalCost: 1, margin: 0, totalOrdered: 1, totalReceived: 1}), getJobItems: (id) => lineItems.filter((i) => i.jobId === id), _commissionFor: () => 0, _bankTxnHash: () => '', jobReportDate: (j) => j.createdDate, jobNum: () => 1, lineItemShipTos: {}, pendingBrainFile: null, pendingBrainEmail: null};
for (const k of ['setBrainQuery', 'addSop', 'deleteSop', 'updateJob', 'addJob', 'updateLineItem', 'addLineItem', 'deleteLineItem', 'updateRep', 'addRep', 'addCustomer', 'updateCustomer', 'addVendor', 'updateVendor', 'notify', 'setPage', 'deleteJob', 'setPendingBrainFile', 'setJobs', 'forceDeleteLineItem', 'forceDeleteCustomer', 'forceDeleteVendor', 'forceDeleteRep', 'triggerPrint', 'setLineItemShipTo']) base[k] = noop;
base.setPendingBrainEmail = (e) => { staged = e; };
function Host(props) { const [h, setH] = React.useState([]); const [l, setL] = React.useState(false); return React.createElement(BrainPage, {...base, ...props, brainHistory: h, setBrainHistory: setH, brainLoading: l, setBrainLoading: setL}); }
async function tool(name, input, props = {}) {
  plan = [{content: [{type: 'tool_use', id: 'tu1', name, input}], stop_reason: 'tool_use'}]; bodies = []; staged = null; localStorage.clear(); signedIn();
  document.body.innerHTML = '<div id="root"></div>'; const root = createRoot(document.getElementById('root'));
  await act(async () => root.render(React.createElement(Host, {customSops: sops(), currentUser: {name: 'T', email: 't@example.test', role: 'admin'}, userRole: 'admin', brainQuery: 'q', ...props})));
  const box = document.querySelector('input[placeholder]:not([type=file])'); await act(async () => { box.dispatchEvent(new window.KeyboardEvent('keydown', {key: 'Enter', bubbles: true})); }); await settle(); await settle();
  // Drafting and workflow tools ask first: press the confirm button the way she would.
  const ok = [...document.querySelectorAll('button')].find((b) => /^(Confirm|Apply|Execute|Yes)/.test(b.textContent.trim())); let said = '';
  if (ok) { await act(async () => ok.click()); await settle(); said = document.body.textContent; }
  const r = said ? {content: said, is_error: /Failed: /.test(said)} : bodies.flatMap((b) => b.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : []).filter((c) => c.type === 'tool_result')))[0]; await settle(); await act(async () => root.unmount());
  assert.ok(r, name + ' ran'); return {text: String(r.content), error: !!r.is_error};
}
let r = await tool('find_overdue_invoices', {});
assert.match(r.text, /Overdue Invoices \(2 total, \$1260\.00 outstanding\)/, 'only the two late invoices, at what is still open on them: ' + r.text);
assert.match(r.text, /\| 1 \| INV-6103-MAPL \| Maple Schools \| Desks \| 2026-08-18 \| 2026-09-17 \| \$1060\.00 \| 105 \|/, 'an invoice from before the register is aged from its invoice date');
assert.match(r.text, /\| 2 \| 20683 \| Oak College \| Stages \| 2026-11-11 \| 2026-12-11 \| \$200\.00 \| 20 \|/, 'a payment comes off the oldest invoice first');
assert.match(r.text, /1-30 days: 1 invoice\(s\), \$200\.00/); assert.match(r.text, /60\+ days: 1 invoice\(s\), \$1060\.00/);
assert.doesNotMatch(r.text, /\| 20701 \|/, 'an invoice due next week is not listed as overdue, however old its job is');
assert.doesNotMatch(r.text, /\| 20690 \|/, 'an invoice due today is not overdue');
assert.match(r.text, /Not due yet:\*\* 2 open invoice\(s\), \$1290\.00\. The next one is due 2026-12-31/);
assert.match(r.text, /- Stools \(Oak College\): no invoice date on file/, 'a job with no invoice date is named, not given an age');
assert.match(r.text, /- Lab \(Maple Schools\): its invoices on file read as paid, but the job is still marked partial/);
assert.doesNotMatch(r.text, /Rugs/, 'a paid job never appears');
r = await tool('find_overdue_invoices', {customer_name: 'oak'});
assert.match(r.text, /\(1 total, \$200\.00/); assert.doesNotMatch(r.text, /Maple/);
r = await tool('find_overdue_invoices', {min_days_overdue: 0}); assert.match(r.text, /\(2 total/, 'zero days never pulls in invoices that are not late');
r = await tool('find_overdue_invoices', {min_days_overdue: 60}); assert.match(r.text, /\(1 total, \$1060/);
r = await tool('find_overdue_invoices', {}, {jobs: [jobs[0]]}); assert.match(r.text, /\(0 total, \$0\.00/); assert.match(r.text, /No overdue invoices\./); assert.doesNotMatch(r.text, /Oak/, 'a rep sees only their own jobs');
r = await tool('list_invoices', {status: 'overdue'});
assert.match(r.text, /\*\*2 invoices \(status=overdue\)/, r.text); assert.match(r.text, /yes, due 2026-09-17/); assert.doesNotMatch(r.text, /Shades/);
r = await tool('list_invoices', {status: 'unpaid'}); assert.match(r.text, /Shades.*no, due 2027-01-06/);
r = await tool('detect_anomalies', {focus: 'payments'}); assert.match(r.text, /2 overdue invoices totaling \$1,260/);
r = await tool('workflow_trigger', {workflow: 'overdue collection emails'}); assert.match(r.text, /Found 2 overdue invoices:/); assert.match(r.text, /#20683 Stages \(Oak College: \$200\.00, due 2026-12-11, 20 days past due\)/); assert.doesNotMatch(r.text, /Shades/);
r = await tool('predictive_flag', {focus: 'payment'}); assert.match(r.text, /Desks: invoice #INV-6103-MAPL, \$1060\.00 is 105 days past due/); assert.doesNotMatch(r.text, /Shades|Stools/);
r = await tool('generate_payment_reminder_email', {job_id: 'JOB-2026-102', tone: 'firm'});
assert.ok(staged, r.text); assert.equal(staged.to, 'ap@oak.test'); assert.match(staged.subject, /Invoice 20683/); assert.match(staged.body, /in the amount of \$200\.00 is now 20 days past due/); assert.match(r.text, /1 more unpaid invoice\(s\): 20690 due 2026-12-31/);
r = await tool('generate_payment_reminder_email', {job_id: 'JOB-2026-101', tone: 'final'}); assert.equal(staged, null, 'no final notice goes out before the due date'); assert.match(r.text, /20701 for Shades is not past due\. It is due 2027-01-06/);
r = await tool('generate_payment_reminder_email', {job_id: 'JOB-2026-101'}); assert.match(staged.body, /invoice 20701 for Shades in the amount of \$290\.00 is due 2027-01-06\./); assert.doesNotMatch(staged.body, /past due/);
r = await tool('generate_payment_reminder_email', {job_id: 'JOB-2026-104'}); assert.equal(staged, null); assert.match(r.text, /No unpaid invoice with an invoice date is on file for Stools/);

// ---- Documents >> Invoices: open and print an invoice already on file ----
const printed = [], saves = [];
const docProps = {...base, setJobs: noop, updateJob: (...a) => saves.push(a), updateLineItem: (...a) => saves.push(a), addSop: (...a) => saves.push(a), deleteSop: (...a) => saves.push(a), triggerPrint: (title, html) => printed.push({title, html}), confirm: async () => false, customSops: sops()};
document.body.innerHTML = '<div id="root"></div>'; localStorage.clear();
const extra = {...J(107, 'Tables', 'C-MAPL', '2026-12-01'), docStatuses: {}}; const more = L('g1', 107, 'Table', 0, 80, {qtyOrdered: 2, qtyReceived: 2});
const items2 = [...lineItems, more]; statuses['PO-6107-V1'] = 'sent';
const root = createRoot(document.getElementById('root'));
await act(async () => root.render(React.createElement(DocumentsPage, {...docProps, customSops: sops(), jobs: [...jobs, extra], lineItems: items2, getJobItems: (id) => items2.filter((i) => i.jobId === id)})));
const btn = (label, scope = document) => [...scope.querySelectorAll('button')].find((b) => b.textContent.trim() === label);
const tab = async () => { await act(async () => [...document.querySelectorAll('button')].find((b) => b.textContent.startsWith('Invoices')).click()); };
await tab();
const rowOf = (num) => [...document.querySelectorAll('tr.inv-row')].find((x) => x.textContent.includes('#' + num)); const openIn = (el) => el && el.querySelector('button.inv-open');
const text = (html) => new JSDOM(html).window.document.body.textContent;
assert.ok(rowOf('20701') && openIn(rowOf('20701')), 'a filed invoice has Open / Print on its row'); assert.equal(openIn(rowOf('20701')).textContent, 'Open / Print');
// leave a proforma preview behind first: it must not change how a filed invoice opens
await act(async () => btn('ProForma').click()); await act(async () => btn('← Back').click()); saves.length = 0;
await act(async () => openIn(rowOf('20701')).click());
assert.equal(printed.length, 1); assert.match(printed[0].title, /^Invoice - 20701$/); let t = text(printed[0].html);
assert.match(t, /DATE 12\/7\/2026/, t); assert.match(t, /DUE DATE 1\/6\/2027/, 'with its own dates'); assert.match(t, /Blackout shade/); assert.match(t, /Nordic/, 'and the full item description');
assert.match(t, /2\$125\.00\$250\.00/, 'at the price and quantity it was filed with, not the price the job has now'); assert.match(t, /Measure and install1\$40\.00/); assert.doesNotMatch(t, /Swapped in later/);
assert.match(t, /TOTAL DUE\$290\.00/); assert.match(t, /Maple Schools/); assert.doesNotMatch(t, /PRO FORMA|CREDIT MEMO|ADVANCE/i);
assert.ok(!openIn(rowOf('20683')), 'an invoice logged by amount only offers no invented invoice');
await act(async () => rowOf('20683').click()); assert.match(document.body.textContent, /amount only\. The invoice itself is in QuickBooks\./);
const cards = [...document.querySelectorAll('.inv-register')]; const cardWith = (s) => cards.map((c) => c.closest('div[style*="margin-bottom: 12px"]') || c.parentElement).find((c) => c.textContent.includes(s));
const unfiled = [...document.querySelectorAll('.inv-unfiled')]; assert.equal(unfiled.length, 1, 'only the older job that was invoiced in full can be opened'); assert.match(unfiled[0].textContent, /#INV-6103-MAPL2026-08-18 due 2026-09-17\$1,060\.00/); assert.match(unfiled[0].textContent, /current quantities and prices/);
await act(async () => openIn(unfiled[0]).click()); t = text(printed.at(-1).html); assert.match(t, /DATE 8\/18\/2026/); assert.match(t, /DUE DATE 9\/17\/2026/); assert.match(t, /Desk4\$250\.00\$1,000\.00/); assert.match(t, /TOTAL DUE\$1,060\.00/);
assert.equal(saves.length, 0, 'opening an invoice saves nothing');
await act(async () => root.unmount());
// Financials must reconcile to the same rows used by the Brain, not job revenue.
document.body.innerHTML='<div id="root"></div>';const finRoot=createRoot(document.getElementById('root'));let arPdf='';
await act(async()=>finRoot.render(React.createElement(FinancialsPage,{...base,customSops:sops(),dateFilter:'all',currentUser:{name:'T',email:'t@example.test'},userRole:'admin',triggerPrint:h=>{arPdf=h},setSelectedJob:noop})));await settle();
const arTab=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Receivables');
assert.ok(arTab,'AR tab exists');await act(async()=>arTab.click());await settle();
const agingTable=[...document.querySelectorAll('table')].find(t=>t.textContent.includes('Current')&&t.textContent.includes('1-30'));
assert.ok(agingTable,'AR aging table exists');
const cells=()=>[...agingTable.querySelectorAll('tbody tr')].map(tr=>[...tr.cells].map(td=>td.textContent.trim()));
const values=cells();
assert.ok(values.some(r=>r[0].includes('20683')&&r.some(v=>v.replace(/\.00$/,'')==='$200')), 'part-paid invoice is listed individually');
assert.ok(values.some(r=>r[0].includes('20690')&&r.some(v=>v.replace(/\.00$/,'')==='$1,000')), 'invoice due today is current');
assert.ok(values.some(r=>r[0].includes('20701')&&r.some(v=>v.replace(/\.00$/,'')==='$290')), 'newer invoice on old job uses the filed amount');
assert.ok(values.some(r=>r[0].includes('Stools')&&r.some(v=>v.replace(/\.00$/,'')==='$30')), 'undated amount remains visible');
assert.equal(values.at(-1).at(-1).replace(/\.00$/,''),'$2,580','all five open invoices, including unknown age, reconcile');
assert.doesNotMatch(agingTable.textContent,/Rugs|Lab|9,999/);
assert.match(agingTable.textContent,/Unaged/);
const row=id=>values.find(r=>r[0].includes(id));
const money=v=>v.replace(/\.00$/,'');
assert.equal(money(row('20683')[2]),'$200','partial invoice is in 1-30 bucket');
assert.equal(money(row('20690')[1]),'$1,000','due today is current');
assert.equal(money(row('20701')[1]),'$290','not yet due is current');
assert.equal(money(row('INV-6103-MAPL')[5]),'$1,060','91+ bucket is based on invoice due date');
assert.equal(money(row('Stools')[6]),'$30','unknown due date is unaged, not current');
const customerPanel=[...document.querySelectorAll('div')].find(e=>e.textContent.startsWith('AR by Customer')&&e.textContent.includes('Maple Schools')&&e.textContent.includes('Oak College')&&e.children.length===3);
assert.ok(customerPanel,'customer breakdown is present');
assert.match(customerPanel.textContent,/Maple Schools.*\$1,350/);
assert.match(customerPanel.textContent,/Oak College.*\$1,230/);
window.open=()=>({closed:false,document:{write:h=>{arPdf=h},close(){}},print(){},close(){}});
const arExport=[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Export PDF'));assert.ok(arExport);await act(async()=>arExport.click());await settle();
assert.match(arPdf,/20683/);assert.match(arPdf,/2580\.00/);assert.match(arPdf,/Unaged/);assert.doesNotMatch(arPdf,/9999/);
await act(async()=>finRoot.unmount());
console.log('PASS Brain ages every invoice from its own due date; filed and older invoices open with their own numbers, dates and prices');
process.exit(0);
