# Standalone bill already in the line items >> no double cost

Date: 2026-12-30. Requested by Maureen (email "Woodfield ES: project cost overstated by $171.20"). J approved the switch on a decision card in the Midwest project thread.

## Problem

Woodfield ES - Chairs (JOB-2026-963) showed a cost of $3,720.20 instead of $3,549.00. The line items already price all 20 chairs at $171.20 plus $125.00 freight ($3,549.00). The backordered 20th chair was also entered as standalone bill 774970 ($171.20, paid on check 9519). getJobFinancials adds every standalone bill on a project to the line item cost, so the chair counted twice. The bill must stay on record because it was a real vendor invoice and it was paid.

## Change

- New optional field `inLineItems: true` on a StandaloneBill record (sops content JSON). No schema change.
- `getJobFinancials` (src/App.jsx) skips a StandaloneBill with `inLineItems === true`. Credits are never skipped. Void handling is unchanged.
- Vendor Bills edit window (src/App.jsx): checkbox "Already counted in this project's line items", shown for bills on a project. It saves `inLineItems` and reloads it when the bill is reopened. No-project bills never carry it.
- Job detail "Vendor Credits & Adjustments" card: a flagged bill shows "IN LINE ITEMS >> NOT ADDED", its amount is struck through, and it is left out of the net cost change.
- Brain `update_vendor_credit` (src/App2.jsx) accepts `updates.in_line_items` (standalone bills only) so the Brain can set or clear it instead of proposing a delete.
- Server cost for the Brain (api/_tools.js `costAdjustments`) skips flagged bills the same way.
- Maureen's Claude connector (repo midwest-aios-mcp-, api/_tools.js) skips flagged bills in job cost and keeps the flag when a bill is edited.

Not changed: accounts payable, Total Owed, check matching and the P&L furnishings cost. Those count what vendors billed and were paid, which is correct here (19 chairs on invoice 774758 plus 1 chair on 774970).

## Checks

- tests/reliability/standalone-in-line-items-test.mjs: real getJobFinancials slice ($3,549.00 with the flag, $3,720.20 without), server costAdjustments, the Brain tool, and the real DocumentsPage edit window (tick, save, reopen, untick). Six deliberate mutants fail.
- tests/reliability/invariants.mjs: getJobFinancials may differ from the baseline only by the approved skip.
- Full reliability battery and `npm run build` on the final candidate.
- midwest-aios-mcp-: tests/cost-adjustments-test.mjs (three mutants fail), network-test (28 mutants fail). The network test's "_tools.js unchanged" guard now ignores only this approved change.

## Data step after release

Set `inLineItems: true` on SB-MVPC0MB2-7O2Z (Doane Keyes 774970, Woodfield ES - Chairs). Everything else on the record stays as it is. Expected project cost: $3,549.00.
