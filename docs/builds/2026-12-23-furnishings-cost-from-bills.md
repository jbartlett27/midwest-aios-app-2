# Midwest AIOS >> P&L furnishings cost from vendor bills

Maureen is matching the AIOS P&L to QuickBooks. QuickBooks counts furnishings when the vendor bill is entered, by bill date, under "50000 Cost of Goods Sold:CGS Furnishings Sold:Furnishings Sold", and files the check that pays it under Accounts Payable.

## What was there

- Financials >> P&L took cost from "Job Costs by Vendor" (ordered quantities, by job date). Freight and installation in those job costs were also booked by hand under Freight and Labor, so they counted twice.
- Bank-feed checks were already off the P&L. "COGS - Vendor Payments" on the P&L held only hand-typed entries. In Banking it holds the checks.

## What changed

- `src/furnishingsCost.js` (new) works out the line for the P&L, its PDF and the Brain's profit_and_loss, so they cannot disagree.
- The line adds up entered bills on Documents >> Vendor Bills and project bills, less vendor credits, by bill date. Void and deleted bills, bills with no project, and received orders with no bill entered are left out; the last are counted in a note on the line.
- Job Costs by Vendor is off the P&L. Overview totals, the Balance Sheet net income and the Brain follow the same cost.
- Freight and installation lines on a bill are left out of furnishings. A hand entry that names the vendor and its invoice number is also taken off that bill, once.
- A bill with no bill date uses the purchase order date, then the first payment date, then the project date, and says so.
- "COGS - Vendor Payments", "Accounts Payable" and the older "Bill Payment" are never P&L costs. Matching a payment on the Bills tab now files the bank row under Accounts Payable, and a check already moved there by hand can still be matched.
- When a check's number and amount equal what is recorded on vendor bills, its bank row moves to Accounts Payable by itself if the match appears while an admin or office user has the app open. Matches that were already there when the app opened wait for a button on Financials >> Banking. Closed months, categories a person chose, and checks whose amount differs are left alone.

Not changed: getJobFinancials, job margins, commissions, the Vendor Bills page, Payables, the import plan, the schema and all stored data.

## Checks

`tests/reliability/furnishings-cost-test.mjs` runs the real module, Financials page, Brain page and app shell on made-up records; 20 deliberate mutants must fail. `pnl-commission-test.mjs` now gives its sale a vendor bill, because the P&L no longer reads job cost.

## Limits

- Freight and installation are recognized from the line description and the vendor name. If one is on a bill but not booked under Freight or Labor, it is on neither line until it is booked.
- The Overview revenue and cost chart by month is still by job.
- Not compared line by line with a QuickBooks P&L.
