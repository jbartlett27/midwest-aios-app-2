# Furniture Planner attachments (Dec 14 2026)

J asked for attachments on the Midwest quote builder (midwestaios.com/plan): a "+" on the left of the message box, like the attach button in the Brain, so customers can upload floor plans and other files.

## What shipped

- **Planner page** (`src/planner/Planner.jsx`): a round "+" left of the message box opens a small menu: "Floor plan or file" (PDF, image, DWG/DXF, Office, CSV/TXT) or "Photo of the room" (camera on phones). Files can also be dragged onto the chat or pasted. Each file uploads at once with its own progress in a tray above the box; the send button waits for uploads, and a file can be sent without typing. Sent files show in the customer's message (image preview or a file card) and on the planning quote under "Floor plans and files" (Open, Remove, "+ Add another file"). The quote also has "+ Floor plan or file" next to the project facts. Up to 10 files, 25 MB each; refused files say why.
- **The planner reads them** (`api/plan.js`): the newest message's images and PDFs go to the model as image/document blocks (cached for the tool rounds), so it can read room sizes from a floor plan and save them as project facts. Earlier files, HEIC photos, drawings and Office files are named as `[Attached: ...]` only, and the prompt forbids claiming to read a file it was not given. Cached reads count toward the daily limit.
- **Request a priced quote**: the files travel with the request: `planRequests[].attachments` on the Prospect card, named in the card notes, and listed on the planning quote PDF.
- **Staff** (`src/App2.jsx`): Prospects >> expand a card >> "PLANNER FILES" opens each file.
- **Storage** (`supabase/migrations/20261214070000_planner_attachments.sql`): private bucket `planner-attachments`, 25 MB, fixed type list. The public key may upload a new file only into `planner/<date>/<32 random hex>/<safe name>` (never overwrite) and download one file by exact path (`storage.allow_only_operation('object.get_authenticated')`). No listing, file info, update or delete. The random folder is the capability; paths live only on the customer's device and the Prospect card.

## Checks

- `tests/reliability/planner-attachments-test.mjs`: types and names, the path rule shared with the migration, the model receiving the right files, the request and PDF, and the real page in jsdom (menu, upload headers, progress, send, quote, remove, reload, previews never leaving the device). 12 deliberate mutants, all killed; added to `run.mjs`.
- Full battery and `npm run build` on the final candidate.

## Limits

- Anyone holding the public key can upload into the bucket within its type and size limits (as the planner itself is public); the server's rate limits do not cover direct uploads.
- Removing a file from the quote leaves the stored copy (customers cannot delete).
