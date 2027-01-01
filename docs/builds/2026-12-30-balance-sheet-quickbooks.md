# Dec 30 2026 >> Balance Sheet in QuickBooks' shape, and one sign-in for every tab

## Balance Sheet (`src/balanceSheet.js`, used by the page, its PDF and the Brain)

- **Cards** animated up to their figure, and a paused tab left them partway. They now print the line totals.
- **Bank Accounts** has three lines, each with its own book balance: `cash` (fed by the live bank link), `cash_mm` (fed by a linked money market account) and `cash_hand`.
- **Names and sections** are QuickBooks'. Stored categories and saved book balances keep their names.
- **One line per account**: a section heading or account number in front of a name is ignored. A balance under the account's own name wins. A zero under another spelling is ignored. Clear removes every spelling.
- **Distributions** are equity and lower it, however they were entered. Off the P&L.
- **Operating - Payroll** is an expense category, off the Balance Sheet. Rows saved earlier as liabilities stay off the P&L, because payroll is already entered there. A new entry typed as an expense counts.
- **Left-out lines** have no QuickBooks account. One comes back only if a balance other than zero is set on it. Entries stay in Banking.
- **Invoiced jobs with nothing invoiced** are named on the Balance Sheet and Receivables, and moving a job to Invoiced says so. Same rule as the invoice ledger (#49): an invoice on file or an invoiced line quantity counts, a document status alone does not.

## Sign-in

- The session is shared by the browser until sign-out or 30 days. Signing out signs out every tab. Signing in as someone else reloads the others.
- A busy answer from the sign-in service is asked once more, except for passkey answers, which count once, and session renewals, which keep the waits from #44.
- Each line item change rewrote its job's whole history, so a burst queued many writes on one row and slowed everything else. A burst now saves the history once.
- Not proven: that bursts explain every sign-in timeout. If they return, look at the database's compute size.

No data or schema was changed. Tests: `balance-sheet-test.mjs` (14 mutants), `shared-sign-in-test.mjs` (12 mutants). All test figures are made up.

Known, not changed: on a phone, statement rows with a long label run wider than the screen.
