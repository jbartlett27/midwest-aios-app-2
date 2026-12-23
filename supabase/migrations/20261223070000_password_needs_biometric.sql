-- MIDWEST >> once a person has set up Face ID or Touch ID, their password alone no longer opens their login (J, Dec 23 2026).
-- That is the default for everyone with a passkey. A row in mw_password_alone is a person who switched it off for themselves.
-- mw_passkey_reset is the way back in for a lost device: an admin's reset (checked by the sign-in service) takes that
-- person's passkeys away, so the password works again and the setup card returns, and ends every sign-in they have open.
-- Server only, like the other sign-in tables. Rollback: docs/builds/rollback/20261223070000_password_needs_biometric_rollback.sql
begin;
set local lock_timeout = '5s';
create table public.mw_password_alone (
  user_id text primary key references public.users(id) on delete cascade,
  at      timestamptz not null default now()
);
alter table public.mw_password_alone enable row level security;
revoke all on public.mw_password_alone from public, anon, authenticated;
grant select, insert, delete on public.mw_password_alone to service_role;

create function public.mw_passkey_reset(p_user text) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from public.mw_passkeys where user_id = p_user;
  get diagnostics n = row_count;
  delete from public.mw_password_alone where user_id = p_user;
  delete from public.user_sessions where user_id = p_user;
  update public.mw_identities set tokens_after = now() where user_id = p_user;
  return n;
end $$;
revoke all on function public.mw_passkey_reset(text) from public, anon, authenticated;
grant execute on function public.mw_passkey_reset(text) to service_role;
select mw_braid.enrol('mw_password_alone');
commit;
