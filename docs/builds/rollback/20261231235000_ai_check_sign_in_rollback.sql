-- Takes the AI check sign-in out. To only switch it off, use: select mw_private.ai_access(false);
begin;
set local lock_timeout = '5s';
drop policy if exists "ai check: no upload" on storage.objects;
drop policy if exists "ai check: no replace" on storage.objects;
drop policy if exists "ai check: no delete" on storage.objects;
delete from public.mw_identities where kind = 'ai';
create or replace function mw_private.member() returns text
language sql stable security definer set search_path = '' as $$
  select case when i.kind = 'server' then 'server' else u.role end
    from public.mw_identities i left join public.users u on u.id = i.user_id
   where i.auth_uid = (select auth.uid())
     and coalesce((auth.jwt() ->> 'iat')::bigint, 0) >= floor(extract(epoch from i.tokens_after))
$$;
create or replace function public.mw_pre_request() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') = 'authenticated' and mw_private.member() is null then
    raise sqlstate 'PT401' using message = 'Sign in again.', hint = 'mw_signin';
  end if;
end $$;
drop function public.mw_ai_open(text, text), public.mw_ai_session(text), public.mw_ai_close(text);
drop function mw_private.ai_code(text), mw_private.ai_access(boolean), mw_private.ai_visit_open(), mw_private.ai_user();
drop index public.mw_identities_one_ai;
alter table public.mw_identities drop constraint mw_identities_kind_check;
alter table public.mw_identities add constraint mw_identities_kind_check check (kind in ('user', 'server'));
delete from mw_braid.reg where tbl in ('mw_ai_visits', 'mw_ai_switch');
drop table public.mw_ai_visits, public.mw_ai_switch;
notify pgrst, 'reload schema';
commit;
