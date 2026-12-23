# Dec 23 2026 >> Face ID sign-in and a database login for each person

What changed

- Signing in (password, Face ID, Touch ID, a passkey, or a linked Google/Apple account) goes through the sign-in service, `supabase/functions/mw-auth`. It hands back a one hour database login that belongs to that person. The app renews it by itself from the 30 day Midwest session.
- `src/session.js` holds that login and adds it to every Midwest request. `src/passkeys.jsx` is the button, the popup card, the "Finish your setup" row and the list of a person's passkeys.
- Every staff `/api` route asks `api/_staff.js` who is calling. The database answers. No signed-in person, no work done.
- The planner and the daily reminders use the server's own login, proven by the token Vercel signs for each production call.
- Google and Apple open only the logins in `mw_clerk_links`. Signing in never adds a person.
- The app no longer shows sample data when the database cannot be read. It says so and offers to try again.

Rules to keep

- Never send a request to Midwest with the bare public key from signed-in code. Use `authFetch`.
- A new staff route starts with `const me = await requireStaff(req, res); if (!me) return;`.
- A new table needs a policy for `mw_private.member()`; see the lock migration.
- `tests/reliability/sign-in-*.mjs` run in the battery. `sign-in-db-test.sql` runs on a throwaway Postgres only.

Undo: revert the app commit first, then `docs/builds/rollback/`.

## The lock, the passwords, the braid and the key memory (same day)

- **Lock** (`20261223040000`): every table answers only signed-in Midwest staff. The public key alone gets nothing.
- **Passwords** (`20261223050000`): stored scrambled (bcrypt), 8 characters or more for new ones. Cannot be undone; people keep the password they have.
- **Braid** (`20261223060000`): every insert, change and delete leaves a SHA-256 seal on two of five hash chains, `strand = floor(5 * frac(n * (1 - 1/phi)))` and the next one clockwise. Woven every minute, checked every 13 minutes against every live record. Admins see the result under the key button. Model: DYFRENT `issue4179_db_braid.sql`, cut down.
- **Key memory** (same file): each change to a person's login or passkeys keeps the copies before it. Layer n is at most newest / Fibonacci(n), so a stack stays under 3.36 times its newest copy (DYFRENT `COMPACTION-BOUND.md`). The copy before the newest is always whole.

What it is not: the seals show tampering, they do not hide data or stop someone who owns the whole database account. 3.36 is a limit on size, not a lock.

Working with it

- See the last check: `select ok, at, report from mw_braid.checks order by id desc limit 1;`
- Give a person back their sign-in as it was: `select layer, kind, at from mw_braid.key_layers where user_id = '...' order by layer;` then `select mw_braid.key_restore('...', layer);`
- A new table joins by itself at the next check. Before dropping or renaming one: `delete from mw_braid.reg where tbl = '...';`
- After a deliberate repair with triggers off, seal that table again: `select mw_braid.enrol('...');`
- `braid-db-test.sql` and `password-db-test.sql` run on a throwaway Postgres only.

## The password needs Face ID or Touch ID too (same day)

- Once a person has a passkey, the right password (or a linked Google sign-in) answers `second`: no session exists until the passkey answers. On by default for everyone with a passkey; nobody else is affected.
- The switch is in "Your sign-in" (the key button): "Always ask for Face ID or Touch ID". Turning it off needs the passkey. A row in `mw_password_alone` means off. Removing the last passkey clears it, so setting one up again turns it back on.
- Where the password is only half, it cannot add or remove a passkey either.
- Lost device: an admin opens Users & Permissions, Edit, "Reset Face ID or Touch ID". That needs the admin's own passkey, takes the person's passkeys away, and signs them out everywhere. The master login (`USR-000`) can only be reset in the database: `select public.mw_passkey_reset('USR-000');`
- Not covered: the Claude connector's own authorize page has its access code and takes no passkey.
- Release order: migration `20261223070000`, then the app, then the `mw-auth` function.

## The DYFRENT key on the seals (same day)

- Every 13 minutes the five strand heads become one hash, and DYFRENT signs it (`mw-braid-sign` job, `supabase/functions/mw-witness`, migration `20261223210000`). The signed line is kept in `mw_braid.signed` and sealed onto the strands too.
- DYFRENT's own hash is SHA-256 underneath. The key is what is new: it signs with DYFRENT's clock and exists only on DYFRENT's servers. So someone who owns the whole Midwest database can no longer change a record and quietly work out the seals again: they cannot make DYFRENT's signatures for the past. Every older seal still checks.
- Only a hash leaves Midwest. No records, no names. Midwest holds no secret for this, only DYFRENT's public key, pinned in `mw-witness/core.js` and checked before a line is kept.
- If DYFRENT cannot be reached, nothing in Midwest stops. The seals carry on and the next turn signs again.
- See the last one: `select id, at, line from mw_braid.signed order by id desc limit 1;`
- If DYFRENT changes its key: add the new public key from `https://www.dyfrent.app/.well-known/dyfrent-proof-keys.json` to `KEYS` in `core.js`, keep the old one so old lines still check, and redeploy with JWT checking off (the function takes no input and the database limits it to once in 10 minutes).
- Turn it off: `select cron.unschedule('mw-braid-sign');` or `docs/builds/rollback/20261223210000_braid_dyfrent_key_rollback.sql`.
- The API refuses an UPDATE with no WHERE, inside functions too (`safeupdate`). Test anything called through the API with that in mind.

The first signed line, kept here so it also exists outside the database (it covers the first 10,750 events):

`dyf1::9e91cb2e5dd29c244e7a1a89ba21d7507f4c4fa6a115a477551117a8773d6de6?t=2026-12-23T21:02:19.139Z&in=text&of=c2390e9ecd91b66a84257c93d35cf428fc0ed2041dcc0ebfee2c13863d798245&presence=no&sig=tYj6gJkv2lh4iVgxNjo99Ki0xP07pSvcIGE9aehKi363zElO1qJJ5KEbPE0vDVmebgTsdZiAMGuknJN212BfCA`

What it is not: encryption. The owner of the database can still read it, and could wipe it, but not change it without it showing.

## Uploaded files are private (same day)

- Invoices, payment papers, credits, receipts, attached bills and the Files tab live in the private `staff-files` bucket. A copied address opens nothing. The app asks for a link as the signed-in person, and that link works for ten minutes. Code: `src/staffFiles.js`.
- Addresses saved before the change still work inside the app: it reads the path from them and looks in the private bucket.
- `vendor-invoices` stays public and now takes only `catalogs/` and `planner/`, because the planner and customers open those without a sign-in.
- Any new code that reads a saved file uses `fetchFile` or `openableUrl`, and `<StaffFile>` to show one. An ordinary link works by itself.
- The Claude connector may still show a saved address. It opens in the app, not from the chat.
- Order: `20261223220000`, the app, `mw-move-files` once, `20261223230000`. The list from before the move is in `mw_private.file_move_list`.
