// The Balance Sheet in QuickBooks' shape (Dec 30 2026). One set of rules for the page, its PDF and the Brain:
// which section an account sits in, its QuickBooks number and name, which spellings are the same account, and
// which AIOS-only lines are left out. Display only: entries and saved book balances keep their stored names.
export const DISTRIBUTIONS_CATEGORY = 'Distributions';
export const PAYROLL_CATEGORY = 'Operating - Payroll';

// The lines the app works out itself, by their book balance key. 'cash' is the checking account the live bank link feeds.
export const BS_SYSTEM = {
  cash: '10110 Cornerstone Bank Checking', cash_mm: '10120 Cornerstone Money Market', cash_hand: 'Cash on hand',
  ar: '11000 Accounts Receivable', inventory: 'Inventory Asset-1', ap: '20000 Accounts Payable', commissions: 'Commissions Payable',
};
// [stored name, QuickBooks label, section, always listed]. In QuickBooks' order.
const ACCOUNTS = {
  asset: [
    ['Undeposited Funds', '12000 Undeposited Funds', 'current', true], ['Pershing Investments', '', 'current', true], ['Prepaid Expenses', '', 'current', true],
    ['Tax Refunds', '', 'current', true], ['Estimated Tax Payments', '', 'current', false], ['Fidelity Investments', '', 'current', true],
    ['Loans Receivable', '', 'current', true], ['Loans to Shareholders', '', 'current', true],
    ['Vehicles', '15001 Vehicles', 'fixed', true], ['Office Equipment', '15002 Office Equipment', 'fixed', true], ['Accumulated Depreciation', '17001 Accumulated Depreciation', 'fixed', true],
  ],
  liability: [
    ['Employee BCBS Medical Prem Withheld', '24205 Employee BCBS Medical Prem Withheld', 'current', true], ['Employee Humana Prem Withheld', '24206 Employee Humana Prem Withheld', 'current', true],
    ['Simple IRA Payroll Deduction', '24301 Simple IRA Payroll Deduction', 'current', true], ['Simple IRA Employer Contribution', '24351 Simple IRA Employer Contribution', 'current', true],
    ['State & Federal Income Tax Pay', '24750 State & Federal Income Tax Pay', 'current', true],
  ],
  equity: [
    ['Opening Balance', '30000 Opening Balance', 'equity', true], ['Capital Stock', '30100 Capital Stock', 'equity', true],
    ['Retained Earnings', '32000 Retained Earnings', 'equity', true], [DISTRIBUTIONS_CATEGORY, '', 'equity', true],
  ],
};
// AIOS categories with no QuickBooks balance sheet account. Left out, unless someone sets a QuickBooks balance on one.
const LEFT_OUT = {
  asset: ['accounts receivable', 'other', 'transfer'],
  liability: ['accounts payable', 'credit card payment', 'owner draw', 'tax payment', 'commissions payable', 'operating - payroll'],
  equity: [],
};
const OTHER = { asset: 'Other Assets', liability: 'Other Liabilities', equity: 'Other Equity' };
const PARENTS = /^(?:current assets|bank accounts|other current assets|fixed assets|other assets|current liabilities|other current liabilities|other liabilities|equity)$/;
const plain = (s) => String(s == null ? '' : s).trim().replace(/\s+/g, ' ').replace(/^\d{4,6}\s+/, '').toLowerCase();
const known = (kind, name) => ACCOUNTS[kind].findIndex((a) => a[0].toLowerCase() === plain(name));
const cents = (n) => Math.round((Number(n) || 0) * 100) / 100;

// The account a stored name belongs to: { kind, name }. "Other Current Assets:Pershing Investments", "Pershing Investments"
// and a numbered name are one account. A parent that is not a section heading stays part of the name.
export function bsAccount(kind, stored) {
  const full = String(stored == null ? '' : stored).trim();
  const parts = full.split(':').map((p) => p.trim()).filter(Boolean);
  const last = parts[parts.length - 1] || '';
  if (kind === 'liability' && plain(last) === 'distributions') return { kind: 'equity', name: DISTRIBUTIONS_CATEGORY };
  const at = known(kind, last);
  if (at >= 0) return { kind, name: ACCOUNTS[kind][at][0] };
  while (parts.length > 1 && PARENTS.test(plain(parts[0]))) parts.shift();
  const name = parts.join(':');
  return { kind, name: !name || name === kind || name === 'Uncategorized' ? OTHER[kind] : name };
}
// asset, liability, equity or '' (not a balance sheet entry). Distributions are equity however they were entered. Payroll is
// an expense: its bank debits pay the QuickBooks payroll entries already on the P&L, so they are on neither statement twice.
export function bsKindOf(t) {
  const c = String((t && t.category) || '').trim(), type = t && t.type;
  if (type !== 'asset' && plain(c.split(':').pop()) === 'distributions') return 'equity';
  if (c === PAYROLL_CATEGORY) return '';
  if (type === 'asset' || c === 'asset') return 'asset';
  if (type === 'liability' || c === 'liability') return 'liability';
  return type === 'equity' ? 'equity' : '';
}
// Money paid out to an owner lowers equity, and the bank feed stores every amount as positive.
export const bsAmountOf = (t) => { const n = parseFloat(t && t.amount) || 0; return bsKindOf(t) === 'equity' && bsAccount('equity', t.category).name === DISTRIBUTIONS_CATEGORY ? -Math.abs(n) : n; };

const keyOf = (rawKey) => { const c = rawKey.indexOf(':'), kind = rawKey.slice(0, c); if (c < 1 || !ACCOUNTS[kind]) return rawKey; const a = bsAccount(kind, rawKey.slice(c + 1)); return a.kind + ':' + a.name; };
// Every saved key that means the same line, so clearing a line clears all its spellings.
export const bsBookKeys = (raw, key) => Object.keys(raw || {}).filter((k) => k === key || keyOf(k) === key);
// The book balance on a line: the one saved under its own name, else the newest one under another spelling. A zero
// under another spelling only blanked a duplicate line, so it says nothing about the merged one.
// A Distributions balance once saved as a liability has the opposite sign, so it is not carried over.
export function bsBook(raw, key, bookOf) {
  if (raw && raw[key]) return bookOf(key);
  return bsBookKeys(raw, key).filter((k) => k.split(':')[0] === key.split(':')[0]).map((k) => bookOf(k)).filter((b) => b && b.amount).sort((a, b) => (Number(b.applies) - Number(a.applies)) || String(b.asOf).localeCompare(String(a.asOf)))[0] || null;
}
// The key for a line someone names by hand. "Accounts Payable" is the line that is already there, not a second one.
export function bsKeyFor(kind, name) {
  const n = plain(name), sys = kind === 'asset' ? { 'bank accounts': 'cash', 'cornerstone bank checking': 'cash', 'cornerstone money market': 'cash_mm', 'cash on hand': 'cash_hand', 'accounts receivable': 'ar', 'inventory asset-1': 'inventory', 'inventory (in transit)': 'inventory' }[n] : kind === 'liability' && n === 'accounts payable' ? 'ap' : null;
  if (sys) return sys;
  const a = bsAccount(kind, name); return a.kind + ':' + a.name;
}
export const bsLabel = (key) => { if (BS_SYSTEM[key]) return BS_SYSTEM[key]; const c = key.indexOf(':'), kind = key.slice(0, c), name = key.slice(c + 1), a = ACCOUNTS[kind] && ACCOUNTS[kind].find((x) => x[0] === name); return (a && a[1]) || name; };

// Every account line, in sheet order. entries are already limited to the date and accounts of the sheet.
export function bsAccountLines(entries, raw, bookOf) {
  const lines = new Map();
  const line = (kind, name) => {
    const key = kind + ':' + name; if (lines.has(key)) return lines.get(key);
    const at = ACCOUNTS[kind].findIndex((a) => a[0] === name);
    const l = { key, kind, name, label: bsLabel(key), section: at >= 0 ? ACCOUNTS[kind][at][2] : 'other', order: at >= 0 ? at : 999, txns: [], sum: 0 };
    lines.set(key, l); return l;
  };
  Object.keys(ACCOUNTS).forEach((kind) => ACCOUNTS[kind].forEach((a) => { if (a[3]) line(kind, a[0]); }));
  (entries || []).forEach((t) => { const kind = bsKindOf(t); if (!kind) return; const a = bsAccount(kind, t.category), l = line(a.kind, a.name); l.txns.push(t); l.sum += bsAmountOf(t); });
  Object.keys(raw || {}).forEach((k) => { const key = keyOf(k), c = key.indexOf(':'); if (c < 1 || !ACCOUNTS[key.slice(0, c)]) return; const b = bookOf(k); if (b && b.applies) line(key.slice(0, c), key.slice(c + 1)); });
  return [...lines.values()].map(({ sum, ...l }) => {
    const book = bsBook(raw, l.key, bookOf), computed = cents(sum);
    return { ...l, computed, book, value: book && book.applies ? book.amount : computed };
  }).filter((l) => !LEFT_OUT[l.kind].includes(l.name.toLowerCase()) || !!(l.book && l.book.applies && l.book.amount))
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

// Live bank balances: a money market account feeds its own line, every other deposit account the checking line.
export const bsIsMoneyMarket = (a) => /money\s*market/i.test(String((a && a.subtype) || '') + ' ' + String((a && a.name) || ''));

// A job counts as invoiced once a line item is invoiced, or its invoice document has moved past new.
export function jobIsInvoiced(job, totalInvoiced, statuses) {
  if ((totalInvoiced || 0) > 0) return true;
  const tail = (s) => String(s || '').replace(/[^A-Z0-9]/gi, '').slice(-4).toUpperCase();
  const raw = (statuses || {})['INV-' + tail(job.id) + '-' + tail(job.customer)], st = raw && typeof raw === 'object' ? raw.status : raw;
  return !!st && st !== 'new';
}
