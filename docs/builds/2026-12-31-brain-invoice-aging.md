# Brain invoice aging, and opening an invoice already on file

Date: 2026-12-31. Requested by Maureen (email "Overdue invoices in the AIOS"). Issue #45.

## Ask

"Some of the invoices show as overdue when they aren't due yet, and the dates don't match what we have in QuickBooks." She also asked "how to open and print an existing invoice" from Documents >> Invoices.

## Cause

- The Brain's `find_overdue_invoices` counted days from the job's creation date plus terms, never from the invoice. The Oct 30 release moved the Dashboard and the Invoices tab to `overdueInvoiceRows` (each invoice's own date, due date and open balance), but the Brain kept its own older calculation. The same calculation sat in `list_invoices`, `generate_payment_reminder_email`, `detect_anomalies`, `workflow_trigger` and `predictive_flag`.
- A registered invoice row showed its lines but had no way to open the invoice. Once a job was fully invoiced, every button that built its invoice was gone.

## Change

- `src/App.jsx`: `openInvoiceRows` returns every invoice with a balance, with its own date and due date. `overdueInvoiceRows` is now a filter on it, with the same results as before.
- `src/App2.jsx`: `brainInvoiceAging` reads those rows, and all six Brain checks use it. Due today is not overdue. Payments on file come off the oldest invoice first. The overdue list also says how many invoices are open but not due yet, and names jobs it cannot age (no invoice date, or invoices that read as paid on a job still marked unpaid or partial).
- The Brain's payment reminder uses the oldest unpaid invoice's number, balance and due date. A firm or final notice is refused before the due date.
- Documents >> Invoices: **Open / Print** on each invoice on file. It opens with the number, dates, quantities and prices it was filed with, and saves nothing. An invoice logged by amount only has no button, because its lines are not known.
- Jobs invoiced in full before the register existed (Sep 9 2026) and with an invoice date on file show that invoice with Open / Print, marked as built from the job's current quantities and prices.

No schema or data changes. Bill-to, ship-to, terms and customer PO on a reopened invoice come from the job as it is today; the register does not store them.

## Checks

- `tests/reliability/invoice-aging-test.mjs`: the real BrainPage and DocumentsPage with made-up records, at 11:30 PM local time, in UTC and Central. 18 deliberate mutants fail. It also fails on the source before this change.
- `ledger-test.mjs` extracts the new `openInvoiceRows` too.
- Full reliability battery and `npm run build` on the final candidate.

## Left alone

- The Receivables aging in Financials still ages by project due date or creation date. #40 has open work on that page.
- Stored invoice dates and amounts. Nothing was compared with QuickBooks here.
