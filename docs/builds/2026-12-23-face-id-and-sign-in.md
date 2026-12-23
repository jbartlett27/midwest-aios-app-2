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
