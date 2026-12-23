# Midwest AIOS >> P&L shows QuickBooks account names

Maureen's Claude asked for seven categories to show under their QuickBooks account names on the P&L, without renaming the stored categories, and for "65035 Dental" (Allstate) to count on the "65035 Dental Humana" line.

- `src/pnlLabels.js` (new) holds the names. The P&L page, its PDF and the Brain's profit_and_loss use it when they group entries into lines. Totals cannot change: an entry only moves to a line with another name.

| Stored category | Line on the P&L |
|---|---|
| Revenue - Product Sales | 40000 Sales |
| COGS - Vendor Payments | 50000 Cost of Goods Sold:CGS Furnishings Sold:Furnishings Sold |
| Freight | 50000 Cost of Goods Sold:CGS Furnishings Sold:Freight |
| Labor | 50000 Cost of Goods Sold:CGS Furnishings Sold:Labor |
| CGS Commissions | 50000 Cost of Goods Sold:CGS Commissions |
| 50110 ILTPP - Commission | 50000 Cost of Goods Sold:CGS Commissions:50110 ILTPP - Commission |
| 50800 CESA Purchasing-Commissions | 50000 Cost of Goods Sold:CGS Commissions:50800 CESA Purchasing-Commissions |
| 65035 Dental, 65035 Dental Humana | 65000 Payroll Expenses:65003 Employee Benefits:65035 Dental Humana |

- The first two lines already carried those names from the Sales and Furnishings Sold changes. Customer deposits and vendor payment checks themselves stay off the P&L, as before.
- An Allstate entry shows "65035 Dental" next to its date when the dental line is opened, on the page and in the PDF.
- The Brain's answer adds which stored category each renamed line comes from, so it can still list or change those entries.
- Not changed: stored categories, Banking and its Category Totals, Bills, jobs, the Reps screen, Overview figures, the schema and all data.

`tests/reliability/pnl-names-test.mjs` runs the real Financials, Reps and Brain pages on made-up records. It failed on aadcc48 and nine deliberate mutants must fail. `pnl-commission-test.mjs` now expects the QuickBooks name in the Brain answer. `invoice-sales-test.mjs` now requires exactly one 40000 Sales line, because a leaked customer deposit would carry that name too.
