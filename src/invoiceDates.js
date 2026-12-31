import { isBusinessDate, businessDayAfter } from './businessDate.js';

export function invoiceTermsDays(terms) {
  const value = String(terms || 'Net 30').trim();
  if (/\breceipt\b|\bC\.?O\.?D\.?\b|\bcash on delivery\b/i.test(value)) return 0;
  const net = /\bnet[\s-]*(\d{1,3})\b/i.exec(value) || /^(\d{1,3})(?:\s+days?)?$/i.exec(value);
  return net ? Number(net[1]) : 30;
}
// Issued numbers own their dates. Only the first invoice may inherit legacy base keys.
export function resolveInvoiceDates({ invoiceNum, docNum, record, draftDate }, statuses, terms, today) {
  const key = invoiceNum || docNum;
  const saved = record || {};
  const ownDate = statuses?.[key + '__date'];
  const ownDue = statuses?.[key + '__due'];
  const date = [draftDate, ownDate, saved.date, today].find(isBusinessDate) || '';
  const dueDate = [ownDue, saved.dueDate].find(isBusinessDate) || businessDayAfter(date, invoiceTermsDays(terms));
  return { date, dueDate };
}
