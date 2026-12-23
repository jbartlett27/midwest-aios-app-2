// Furnishings cost on the P&L, and the checks that pay it (Dec 2026).
// Maureen ties the AIOS P&L to QuickBooks, which counts furnishings when the vendor bill is
// entered, on the bill date, and files the check that pays it under Accounts Payable. So:
//  - the furnishings line adds up the bills on Documents >> Vendor Bills that have been entered,
//    on their bill dates, less vendor credits;
//  - freight and installation on those bills are left out, because the office books them under
//    Freight and Labor by hand. A hand entry that names the vendor and its invoice number is
//    also taken off that bill, so nothing counts twice;
//  - a check pays for a bill that already counts, so it goes to Accounts Payable, off the P&L.
// Everything here is read-only over the records passed in. The Vendor Bills page, Payables and
// the job cost figures (getJobFinancials) are separate and unchanged.
import { poBillAmount } from './poBill.js';
import { isBusinessDate } from './businessDate.js';

export const FURNISHINGS_CATEGORY = '50000 Cost of Goods Sold:CGS Furnishings Sold:Furnishings Sold';
export const ACCOUNTS_PAYABLE_CATEGORY = 'Accounts Payable';
export const VENDOR_PAYMENT_CATEGORY = 'COGS - Vendor Payments';

const cents = (n) => { const v = Number(n); return isFinite(v) ? Math.round(v * 100) / 100 : 0; };
const parse = (text) => { try { const d = JSON.parse(text || '{}'); return d && typeof d === 'object' && !Array.isArray(d) ? d : null; } catch { return null; } };
const stable = (prefix, a, b) => prefix + String(a || '').replace(/[^A-Z0-9]/gi, '').slice(-4).toUpperCase() + '-' + String(b || '').replace(/[^A-Z0-9]/gi, '').slice(-4).toUpperCase();
const day = (v) => { const s = String(v || '').slice(0, 10); return isBusinessDate(s) ? s : ''; };

// Installers bill for labor; the roller shades one of them sells are furnishings.
const INSTALLER = /install|in-stall|contractor|moving/i;
const LABOR_LINE = /^\W*(?:(?:union|white glove|field|site|b's)\s+)*(?:in-?stall(?:s|ed|ation)?|intallation|labor|assemble|assembly|unload(?:ing)?|distribute|receive|meet truck|measure|take ?down|deliver(?:y)?)\b/i;
const FREIGHT_LINE = /\bfreight\b|\blift\s?gate\b|^\W*shipping\b/i;
export function isFreightOrLabor(description, vendorName) {
  const text = String(description || '');
  if (INSTALLER.test(String(vendorName || '')) && !/shade|blind/i.test(text)) return true;
  if (LABOR_LINE.test(text)) return true;
  return FREIGHT_LINE.test(text) && !/freight included|includ\w* freight/i.test(text);
}
// A bill or credit with no line items has only its memo: it must open with the charge, because
// "38 chairs + freight" is mostly furniture.
const MEMO_CHARGE = /^\W*(?:additional\s+)?(?:freight|install|labor|shipping)/i;

const invoiceTokens = (text) => String(text || '').split(/[\s,;/&()#]+/).map(t => t.replace(/[^A-Za-z0-9]/g, '').toUpperCase().replace(/^0+/, '')).filter(t => t.length >= 4 && /\d/.test(t));
const vendorWord = (name) => (String(name || '').toLowerCase().match(/[a-z0-9]{2,}/) || [''])[0];

// booked: P&L expense entries typed in by hand or on the Bills tab, [{description, amount}].
function bookedPool(booked) {
  const pool = new Map();
  (Array.isArray(booked) ? booked : []).forEach(e => {
    const text = String((e && e.description) || '');
    // Numbers that are not the vendor's invoice: purchase orders, checks, jobs.
    const clean = text.replace(/\b(?:PO|CK|CHECK|JOB)\b\s*#?\s*[\w-]+/gi, ' ');
    const entry = { text: text.toLowerCase(), left: Math.abs(cents(e && e.amount)) };
    new Set(invoiceTokens(clean)).forEach(t => { if (!pool.has(t)) pool.set(t, []); pool.get(t).push(entry); });
  });
  return pool;
}

// What the P&L already carries by hand or from the Bills tab, as bookedPool wants it.
export function bookedEntries(txns, vendorBills) {
  return [...(txns || []).map(t => ({ description: t.description, amount: t.amount })),
    ...(vendorBills || []).map(b => ({ description: (b.vendorName || '') + ' ' + (b.ref || ''), amount: (Array.isArray(b.lines) ? b.lines : []).reduce((s, l) => s + (Number(l && l.amount) || 0), 0) }))];
}
// A bill line filed under vendor payments is furnishings cost too: one line on the P&L.
export const billLineCategory = (c) => c === VENDOR_PAYMENT_CATEGORY ? FURNISHINGS_CATEGORY : c;

// Every entered vendor bill and credit. amount is the furnishings part (negative for a credit).
export function furnishingsBills({ jobs, lineItems, vendors, statuses, sops, booked, shipKey }) {
  const st = statuses && typeof statuses === 'object' ? statuses : {};
  const records = Array.isArray(sops) ? sops : [];
  const vendorById = new Map((vendors || []).map(v => [v.id, v]));
  const jobById = new Map((jobs || []).map(j => [j.id, j]));
  const shipTos = parse((records.find(s => s && s.id === 'LINE_ITEM_SHIP_TO_GLOBAL') || {}).content) || {};
  const pool = bookedPool(booked);
  const out = [], waiting = { count: 0, amount: 0 };

  const add = (row, lineCharges) => {
    let off = Math.min(row.gross, Math.max(0, cents(lineCharges)));
    // Take off what is booked elsewhere for this invoice, using each entry only once.
    const word = vendorWord(row.vendorName);
    const entries = new Set(word ? invoiceTokens(row.invoices).flatMap(t => pool.get(t) || []) : []);
    let hand = 0;
    entries.forEach(e => {
      if (e.left <= 0 || !e.text.includes(word)) return;
      const use = Math.min(e.left, cents(row.gross - hand));
      e.left = cents(e.left - use); hand = cents(hand + use);
    });
    off = cents(Math.max(off, hand));
    const net = cents(row.gross - off);
    out.push({ ...row, elsewhere: row.isCredit ? -off : off, amount: row.isCredit ? -net : net });
  };

  const groups = new Map();
  (lineItems || []).forEach(i => {
    if (!i || !jobById.has(i.jobId)) return;
    const ship = String(shipTos[i.id] || '').trim() || String(i.shipTo || '').trim();
    const key = i.jobId + '||' + (i.vendor || '') + '||' + ship;
    if (!groups.has(key)) groups.set(key, { jobId: i.jobId, vid: i.vendor || '', ship, items: [] });
    groups.get(key).items.push(i);
  });
  groups.forEach(g => {
    if (g.items.reduce((s, i) => s + (Number(i.unitCost) || 0) * (Number(i.qtyOrdered) || 0), 0) <= 0) return;
    const job = jobById.get(g.jobId), sk = shipKey(g.ship);
    // The same bill number the Vendor Bills page builds.
    const id = stable('BILL-', g.jobId, g.vid) + (sk ? '-S' + sk : '');
    const raw = st[id], d = raw && typeof raw === 'object' ? raw : {};
    if (d.deleted === true || d.status === 'void' || raw === 'void' || raw === 'voided') return;
    const { cost } = poBillAmount(g.items, d);
    if (cost <= 0.005) return;
    const payments = Array.isArray(d.payments) ? d.payments : [];
    const entered = (typeof raw === 'string' && raw && raw !== 'new') || !!(d.status || d.vendorInvNum || payments.length || d.paid || d.checkNum || d.payDate);
    if (!entered) { waiting.count++; waiting.amount = cents(waiting.amount + cost); return; }
    const vendor = vendorById.get(g.vid);
    const vendorName = (vendor && vendor.name) || g.items[0].manufacturer || 'Unknown';
    const billDate = day(st[id + '__date']);
    const paidOn = [...payments.map(p => day(p && p.date)), day(d.payDate)].filter(Boolean).sort()[0];
    const date = billDate || g.items.map(i => day(i.poDate)).find(Boolean) || paidOn || day(job.createdDate);
    const charges = g.items.reduce((s, i) => s + (isFreightOrLabor(i.description, vendorName) ? (Number(i.unitCost) || 0) * (Number(i.qtyReceived) || 0) : 0), 0);
    const invoices = [d.vendorInvNum, ...payments.map(p => p && p.vendorInvNum)].filter(Boolean).join(' ');
    add({ id, date, dated: !!billDate, vendorName, jobId: g.jobId, jobName: job.name || '', invoices, gross: cost, isCredit: false }, charges);
  });
  records.forEach(s => {
    if (!s || (s.cat !== 'StandaloneBill' && s.cat !== 'VendorCredit')) return;
    const d = parse(s.content);
    // A bill with no project is overhead (business cards, booth rental), not furnishings sold.
    if (!d || d.void === true || !d.jobId || !jobById.has(d.jobId)) return;
    const gross = cents(d.amount);
    if (gross <= 0) return;
    const vendorName = d.vendorName || (vendorById.get(d.vendorId) || {}).name || 'Unknown';
    const billDate = day(d.creditDate), memo = String(d.memo || '');
    add({ id: s.id, date: billDate || day(d.payDate), dated: !!billDate, vendorName, jobId: d.jobId, jobName: jobById.get(d.jobId).name || '', invoices: String(d.refNumber || ''), gross, isCredit: s.cat === 'VendorCredit' },
      INSTALLER.test(vendorName) || MEMO_CHARGE.test(memo) ? gross : 0);
  });
  return { rows: out, waiting };
}

// The furnishings line for a period. from and to are YYYY-MM-DD.
export function furnishingsForPeriod(result, from, to) {
  const rows = result.rows.filter(r => r.date && r.date >= from && r.date <= to).sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  const sum = (k) => cents(rows.reduce((s, r) => s + r[k], 0));
  return { rows, total: sum('amount'), elsewhere: sum('elsewhere'), undated: rows.filter(r => !r.dated).length, waiting: result.waiting };
}

// What each check number paid, across every live bill: number -> {amount, bills, dates}.
export function checksOnBills({ jobs, lineItems, statuses, sops, shipKey }) {
  const st = statuses && typeof statuses === 'object' ? statuses : {};
  const map = new Map();
  const add = (checkNum, amount, bill, date) => {
    const n = String(checkNum == null ? '' : checkNum).replace(/\D/g, '').replace(/^0+/, '');
    if (n.length < 3) return;
    if (!map.has(n)) map.set(n, { amount: 0, bills: [], dates: [] });
    const e = map.get(n); e.amount = cents(e.amount + cents(amount));
    if (!e.bills.includes(bill)) e.bills.push(bill);
    if (day(date)) e.dates.push(day(date));
  };
  // A bill paid before the payment history existed has a check number but no amount of its own.
  let costs = null;
  const costOf = (id) => {
    if (!costs) costs = new Map(furnishingsBills({ jobs, lineItems, vendors: [], statuses: st, sops, booked: [], shipKey }).rows.map(r => [r.id, r.gross]));
    return costs.get(id);
  };
  Object.entries(st).forEach(([id, d]) => {
    if (!id.startsWith('BILL-') || !d || typeof d !== 'object' || d.deleted === true || d.status === 'void' || d.status === 'unpaid') return;
    if (Array.isArray(d.payments)) d.payments.forEach(p => { if (p) add(p.checkNum, p.amount, id, p.date); });
    else if (d.checkNum && costOf(id) !== undefined) add(d.checkNum, costOf(id), id, d.payDate);
  });
  (Array.isArray(sops) ? sops : []).forEach(s => {
    if (!s || (s.cat !== 'StandaloneBill' && s.cat !== 'VendorBill')) return;
    const d = parse(s.content);
    if (!d || d.void === true) return;
    if (s.cat === 'StandaloneBill') { if (d.paid === true) add(d.checkNum, d.amount, s.id, d.payDate); }
    else (Array.isArray(d.payments) ? d.payments : []).forEach(p => { if (p && !p.txnId && p.method === 'Check') add(p.ref, p.amount, s.id, p.date); });
  });
  return map;
}

// Bank rows whose check number and amount are the ones recorded on vendor bills and that still sit
// under a vendor-payment or empty category. A category a person chose is never overruled. Rows with
// the right number and another amount are only counted: a person decides those.
export function matchedChecks(txns, checks, checkNumberOf) {
  const matches = []; let differs = 0;
  (Array.isArray(txns) ? txns : []).forEach(t => {
    if (!t || t.type !== 'expense' || t.billId) return;
    if (![VENDOR_PAYMENT_CATEGORY, 'Uncategorized', '', undefined, null].includes(t.category)) return;
    const n = String(checkNumberOf(t.description) || '').replace(/^0+/, '');
    const paid = n ? checks.get(n) : null;
    if (!paid) return;
    const on = day(t.date);
    // Numbers start over with a new checkbook.
    if (on && paid.dates.length && !paid.dates.some(d => Math.abs(Date.parse(d) - Date.parse(on)) <= 120 * 86400000)) return;
    if (Math.abs(Math.abs(cents(t.amount)) - paid.amount) > 0.02) { differs++; return; }
    matches.push({ txn: t, bills: paid.bills });
  });
  return { matches, differs };
}

export function asAccountsPayable({ txn, bills }) {
  const { id, ...rest } = txn;
  const content = { ...rest, category: ACCOUNTS_PAYABLE_CATEGORY, type: 'expense', paysBills: bills, categoryBefore: rest.category || '' };
  return { id, title: rest.description || 'Transaction', cat: 'ManualTxn', icon: 'dollar', content: JSON.stringify(content), custom: true };
}
