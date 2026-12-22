# Midwest AIOS >> P&L no longer counts commission twice

Maureen asked for the "Sales Commissions" line under Operating Expenses to come off the P&L. Commissions are booked where they are paid: checks in Banking under CGS Commissions, payroll under 65002 Compensation Expense - Employees. Those entries are typed in by hand, so they already count on the P&L. The removed line was a second figure worked out from the rep rates, and Net Income subtracted it again.

- Financials >> P&L and its PDF: the Sales Commissions line is gone, and so is the Operating Expenses heading, which held nothing else. Every other expense already sits by category above Gross Profit. Net Income is now revenue less those costs and expenses.
- The other places that show the same Net Income follow it: the Overview card, the Balance Sheet and the Brain's profit_and_loss and balance sheet answers.
- Not changed: rep rates, the Reps screen, commission statements, the Commission Summary export, the Overview commission card, the Commissions Payable line on the Balance Sheet, the schema and all stored data.
- With no separate operating section left, Net Income equals Gross Profit on this statement. Gross Profit itself is the same as before.
- Commissions Payable carries a QuickBooks book balance of zero from 2026-10-05. A Balance Sheet dated before that still shows the calculated commission as a liability, and Net Income there no longer offsets it.

tests/reliability/pnl-commission-test.mjs mounts the real Financials, Reps and Brain pages with synthetic records. It failed on 2350818 and five deliberate mutants must fail.
