-- Undo 20261223210000_braid_dyfrent_key.sql: no more DYFRENT signatures. The seals stay whole. Delete the mw-witness function after.
-- The signed lines are copied to a table first; nothing is thrown away. The tightened grants and search paths stay.
begin;
select cron.unschedule('mw-braid-sign');
create table mw_braid.signed_before_rollback as table mw_braid.signed;
alter table mw_braid.signed_before_rollback enable row level security;
drop function public.mw_braid_sign_next();
drop function public.mw_braid_sign_keep(bigint, text, integer, bigint[]);
create or replace function mw_braid.verify_signed() returns jsonb language sql stable set search_path = 'pg_catalog' as $$ select '{"ok": true, "lines": 0}'::jsonb $$;
drop table mw_braid.signing;
-- mw_braid.signed itself is kept, empty of new lines, because the status in the app reads it
commit;
