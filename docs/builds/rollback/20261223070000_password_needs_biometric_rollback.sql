-- Undo of 20261223070000_password_needs_biometric.sql. Put the earlier mw-auth function back FIRST: the current one reads this table.
begin;
delete from mw_braid.reg where tbl = 'mw_password_alone';
drop function if exists public.mw_passkey_reset(text);
drop table if exists public.mw_password_alone;
commit;
