// The P&L shows these categories under their QuickBooks account names (Dec 23 2026). Display only:
// entries keep their own category everywhere else (Banking, Bills, jobs, Reps), so nothing that
// groups or searches by the stored name changes.
import { FURNISHINGS_CATEGORY, VENDOR_PAYMENT_CATEGORY } from './furnishingsCost.js';
import { SALES_LABEL } from './invoiceSales.js';

const BENEFITS = '65000 Payroll Expenses:65003 Employee Benefits:';
const DENTAL_LINE = BENEFITS + '65035 Dental Humana';
const PNL_NAMES = new Map([
  ['Revenue - Product Sales', SALES_LABEL],
  [VENDOR_PAYMENT_CATEGORY, FURNISHINGS_CATEGORY],
  ['Freight', '50000 Cost of Goods Sold:CGS Furnishings Sold:Freight'],
  ['Labor', '50000 Cost of Goods Sold:CGS Furnishings Sold:Labor'],
  ['CGS Commissions', '50000 Cost of Goods Sold:CGS Commissions'],
  ['50110 ILTPP - Commission', '50000 Cost of Goods Sold:CGS Commissions:50110 ILTPP - Commission'],
  ['50800 CESA Purchasing-Commissions', '50000 Cost of Goods Sold:CGS Commissions:50800 CESA Purchasing-Commissions'],
  // Allstate dental keeps its own name on its entries and counts on the Humana line.
  ['65035 Dental', DENTAL_LINE],
  ['65035 Dental Humana', DENTAL_LINE],
  [BENEFITS + '65035 Dental', DENTAL_LINE],
]);

// The P&L line a stored category counts on.
export const pnlLineName = (category) => PNL_NAMES.get(category) || category;

// For an entry inside a line it shares with another account: its own account name, or ''.
export const ownAccountName = (category) => /(^|:)65035 Dental$/.test(String(category || '')) ? '65035 Dental' : '';
