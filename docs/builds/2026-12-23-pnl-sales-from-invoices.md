# Midwest AIOS >> P&L Sales come from invoices

Maureen's Claude asked for the P&L Sales line to work the way QuickBooks does: by invoice date, with customer deposits applied to Accounts Receivable instead of counted as income again, and the line labeled "40000 Sales".

Root cause: the old "Job Revenue" line added up whole jobs, invoiced or not, under a job date (invoice, delivery, due or created date, whichever came first). Customer deposits entered by hand under "Revenue - Product Sales" were then added on top. Bank-feed deposits were already off the P&L.

- `src/invoiceSales.js` is the one calculation. The Financials page, its PDF and the Brain's profit_and_loss all use it.
- **40000 Sales** is exactly the invoices dated in the period. The invoice register (sops cat Invoice) is the record, dated the way the printed invoice is (`resolveInvoiceDates`). A job invoiced before the register existed has one invoice, its invoice document, for the job total.
- **Sales with no invoice date on file** is a separate line, shown only when needed: jobs that were invoiced or paid but have no invoice date. The part of a job invoiced outside the register is here too. They keep the job date they had before. A deposit on a job with no invoice, a draft, or an emailed proforma is not a sale. Entering the invoice date moves them into 40000 Sales.
- Customer deposits ("Revenue - Product Sales" or "40000 Sales" entries) stay in Banking and are not income. No matching is needed. Every other income category is unchanged, including 42400 Commission Income.
- One invoice filed under two numbers (same job, date and lines, and together more than the job is worth) counts once and is named under the statement.
- Overview Revenue, Gross Profit and Net Income and the Balance Sheet Net Income follow the P&L.
- Cost on the same statement comes from the vendor bills by bill date (see 2026-12-23-furnishings-cost-from-bills.md). The two ship together: Sales by invoice date against cost by job date would misstate Net Income. The Margins total and the Vendor Spend percentages keep whole-job costs, so their rows still add up.
- Not changed: job costs, the Revenue vs Cost chart, Margins, Top Customers, Collection Rate, Receivables, the Balance Sheet A/R line, the schema and all stored data.

Known limits: credit memos are not in the invoice register, so they do not reduce Sales.

`tests/reliability/invoice-sales-test.mjs` covers the calculation, the page, the PDF, the Overview, Margins and the Brain with synthetic records. Twenty-three deliberate mutants must fail; the first restores the old job-total formula.
