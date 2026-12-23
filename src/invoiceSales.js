import { isBusinessDate } from './businessDate.js';
import { resolveInvoiceDates } from './invoiceDates.js';

// P&L Sales (Dec 23 2026): the invoices, by invoice date, the way QuickBooks counts a sale.
// A customer deposit is a payment against Accounts Receivable, never a second sale.
export const SALES_LABEL = '40000 Sales';
export const UNDATED_SALES_LABEL = 'Sales with no invoice date on file';
const DEPOSIT_CATEGORIES = new Set(['Revenue - Product Sales', SALES_LABEL]);
export const isCustomerDeposit = (t) => !!t && t.type === 'revenue' && DEPOSIT_CATEGORIES.has(t.category);

const tail = (v) => String(v || '').replace(/[^A-Z0-9]/gi, '').slice(-4).toUpperCase();
const num = (v) => Number(v) || 0;
const cents = (v) => Math.round(num(v) * 100) / 100;
const NOT_ISSUED = new Set(['', 'new', 'drafted', 'void', 'deleted']);
const lineKey = (r) => (Array.isArray(r.lines) && r.lines.length ? JSON.stringify(r.lines.map((l) => [l.lineItemId || l.description || '', num(l.qty), num(l.unitPrice)])) : '');

// What a line sells for each: the job total uses a fixed line price when there is one.
const priceEach = (i) => (num(i.priceExtended) > 0 ? num(i.priceExtended) / (num(i.qtyOrdered) || num(i.qtyInvoiced) || 1) : num(i.unitPrice));
// Value of the quantities billed on a job that no registered invoice covers. Compared by quantity,
// so an invoice total typed with a discount or freight never reads as a missing or extra sale.
// An invoice with no lines, or lines since removed from the job, is credited by amount.
function billedOutsideRegister(job, items, filed) {
  const ids = new Set(items.map((i) => i.id)), covered = new Map();
  let credit = 0;
  for (const inv of filed) {
    const lines = Array.isArray(inv.rawLines) ? inv.rawLines : [];
    if (!lines.length) credit += inv.amount;
    for (const l of lines) {
      if (ids.has(l.lineItemId)) covered.set(l.lineItemId, (covered.get(l.lineItemId) || 0) + num(l.qty));
      else credit += num(l.qty) * num(l.unitPrice);
    }
  }
  const value = items.reduce((s, i) => {
    const billed = job.paymentStatus === 'paid' ? Math.max(num(i.qtyOrdered), num(i.qtyInvoiced)) : num(i.qtyInvoiced);
    return s + Math.max(0, billed - (covered.get(i.id) || 0)) * priceEach(i);
  }, 0);
  return cents(value - credit);
}

// Every issued invoice, whatever its date. The register (sops cat "Invoice") is the record. A job
// invoiced before the register existed has one invoice, its invoice document, for the job total.
// date is '' when no invoice date is on file; the caller never guesses one into Sales.
export function issuedInvoices({ jobs, allJobs, lineItems, records, statuses, amountOf, getJobFinancials }) {
  const jobById = new Map((jobs || []).map((j) => [j.id, j]));
  const known = new Set((allJobs || jobs || []).map((j) => j.id));
  const seesAll = jobById.size === known.size;
  const invoices = [], duplicates = [], byJob = new Map();
  for (const r of records || []) {
    const job = jobById.get(r.jobId);
    // An invoice whose job was deleted is still a sale, but only for someone who sees every job.
    if (r.void === true || (!job && (known.has(r.jobId) || !seesAll))) continue;
    if (!byJob.has(r.jobId)) byJob.set(r.jobId, []);
    const date = resolveInvoiceDates({ invoiceNum: r.invoiceNum, docNum: r.docNum, record: r }, statuses, job?.terms, '').date;
    byJob.get(r.jobId).push({ key: r.sopId || r.id, invoiceNum: r.invoiceNum || '', job, jobId: r.jobId, name: job?.name || r.jobName || '', date, amount: cents(amountOf(r)), lines: lineKey(r), rawLines: r.lines });
  }
  for (const [jobId, list] of byJob) {
    // The same invoice filed under two numbers: same job, date and lines, and together more than
    // the whole job is worth. Counted once and reported, so real repeat invoices still count.
    const worth = num(jobById.has(jobId) ? getJobFinancials(jobId)?.totalRevenue : 0);
    let filed = list.reduce((s, x) => s + x.amount, 0);
    const seen = new Set();
    for (const inv of list) {
      const same = inv.date + '|' + inv.lines;
      if (inv.lines && seen.has(same) && worth > 0 && filed > worth + 0.5) { duplicates.push(inv); filed -= inv.amount; continue; }
      seen.add(same); invoices.push(inv);
    }
  }
  const itemsByJob = new Map();
  for (const i of lineItems || []) { if (!itemsByJob.has(i.jobId)) itemsByJob.set(i.jobId, []); itemsByJob.get(i.jobId).push(i); }
  for (const job of jobs || []) {
    const docNum = 'INV-' + tail(job.id) + '-' + tail(job.customer);
    const raw = statuses?.[docNum];
    const status = raw && typeof raw === 'object' ? raw.status : raw;
    const items = itemsByJob.get(job.id) || [];
    const worth = cents(getJobFinancials(job.id)?.totalRevenue);
    if (byJob.has(job.id)) {
      // Part of the job was invoiced outside the register (before it existed, or marked invoiced
      // without filing one). That part is a sale too, with no invoice date of its own.
      const missing = billedOutsideRegister(job, items, invoices.filter((x) => x.jobId === job.id));
      if (missing > 0.5) invoices.push({ key: 'rest:' + job.id, invoiceNum: '', job, jobId: job.id, name: (job.name || '') + ' (invoiced, not in the register)', date: '', amount: missing });
      continue;
    }
    // Emailing a proforma or credit memo also sets "sent", so "sent" alone proves nothing. Nor does
    // a part payment: a deposit taken before invoicing is not a sale yet.
    const hasDate = isBusinessDate(statuses?.[docNum + '__date']);
    const issued = (status === 'sent' ? hasDate : !NOT_ISSUED.has(String(status || ''))) || items.some((i) => num(i.qtyInvoiced) > 0) || job.paymentStatus === 'paid';
    if (!issued || Math.abs(worth) < 0.005) continue;
    const date = [statuses?.[docNum + '__date'], ...items.map((i) => i.invoiceDate).filter(isBusinessDate).sort().reverse()].find(isBusinessDate) || '';
    invoices.push({ key: 'job:' + job.id, invoiceNum: docNum, job, jobId: job.id, name: job.name || '', date, amount: worth });
  }
  return { invoices, duplicates };
}

// Sales for a period. inRange takes a YYYY-MM-DD string. total is exactly the invoices dated in the
// period. An invoiced job with no invoice date goes on its own line, under its job report date.
export function invoiceSales({ inRange, reportDate, ...source }) {
  const { invoices, duplicates } = issuedInvoices(source);
  const byDate = (a, b) => String(a.date).localeCompare(String(b.date)) || String(a.invoiceNum).localeCompare(String(b.invoiceNum));
  const sum = (rows) => cents(rows.reduce((s, r) => s + r.amount, 0));
  const dated = invoices.filter((i) => i.date && inRange(i.date)).sort(byDate);
  const undated = invoices.filter((i) => !i.date).map((i) => ({ ...i, date: String((i.job && (reportDate ? reportDate(i.job) : i.job.createdDate)) || '') })).filter((i) => inRange(i.date)).sort(byDate);
  const invoicedJobs = new Set(invoices.map((i) => i.jobId));
  return { invoices: dated, total: sum(dated), undated, undatedTotal: sum(undated), duplicates: duplicates.filter((d) => inRange(d.date)), isInvoiced: (jobId) => invoicedJobs.has(jobId) };
}
