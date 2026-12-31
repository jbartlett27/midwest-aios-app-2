# Dec 31 2026 >> the AI can look at the live app by itself

J asked for a way for the AI that builds this app to see that the live site works, without asking J to sign in. The master login keeps its Face ID or Touch ID.

What it is

- A view-only visitor called "AI check (view only)". It sees what an admin sees. It is not in the staff list.
- No password and no stored key. The Midwest database console makes a code that works once, within five minutes. Only someone already trusted with that console can make one. The visit it opens lasts an hour at most.
- It has its own small service, `supabase/functions/mw-ai`. The staff sign-in service (`mw-auth`) is unchanged.
- It cannot change records: `mw_pre_request()` turns each of its requests read only in Postgres before anything runs. Files have their own rule. Every staff `/api` route refuses it, so it cannot send email, take payments, reach the bank or use the paid AI.
- The Brain, file scanning and the DYFRENT Network tabs are therefore not covered by a check.

Using it

1. `select mw_private.ai_code('what I am checking');`
2. `MW_AI_CODE=<the code> node tools/ai-check.mjs --out /tmp/ai-check "Dashboard" "Jobs"`

Each run also tries to change records and send an email, and fails if anything is allowed. The machine needs to reach midwestaios.com and kogjthgceejpzxnekprr.supabase.co. Pictures hold real client records: never commit or post them.

Controls

- Who looked, when and why: `select id, purpose, opened_at, ended_at from public.mw_ai_visits order by id desc;`
- Off at once, ending any open visit: `select mw_private.ai_access(false);` On again: `true`.
- Take it out: `docs/builds/rollback/20261231235000_ai_check_sign_in_rollback.sql`.

Release order: the migration, the `mw-ai` function, then the app. Tests: `ai-check-test.mjs`, `sign-in-app-test.mjs`, and `ai-check-db-test.sql` on a throwaway Postgres.
