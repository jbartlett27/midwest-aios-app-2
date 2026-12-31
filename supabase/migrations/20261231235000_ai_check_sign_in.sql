-- MIDWEST >> a way for the AI that builds this app to look at the live app without asking J to sign in (J, Dec 31 2026).
-- It can look at everything an admin sees and can change nothing. The master login keeps its Face ID or Touch ID.
--
--   No password and no stored key. Someone who already has the Midwest database console asks it for a code:
--       select mw_private.ai_code('what I am checking');
--   The code works once, within five minutes. The sign-in service swaps it for a visit of at most two hours.
--   Only hashes are kept. The public key, staff and the app's own server cannot make a code.
--
--   Every visit is a row in mw_ai_visits: why, when, from where, when it was last used, when it ended.
--   Off, at once, ending any open visit:   select mw_private.ai_access(false);      On again: true.
--
-- Why it cannot change anything: mw_pre_request() turns the whole request read only in Postgres before anything else runs,
-- so no table, function or trigger can write. Files have their own rule below, and every staff /api route refuses it.
-- Rollback: docs/builds/rollback/20261231235000_ai_check_sign_in_rollback.sql
begin;
set local lock_timeout = '5s';

create table public.mw_ai_switch (
  one   boolean primary key default true check (one),
  is_on boolean not null default true,
  at    timestamptz not null default now()
);
insert into public.mw_ai_switch default values;

create table public.mw_ai_visits (
  id            bigint generated always as identity primary key,
  purpose       text not null check (length(purpose) between 3 and 200),
  created_at    timestamptz not null default now(),
  code_hash     text not null unique,
  code_until    timestamptz not null,
  opened_at     timestamptz,
  opened_ip     text,
  session_hash  text unique,
  session_until timestamptz,
  last_seen_at  timestamptz,
  ended_at      timestamptz
);
alter table public.mw_ai_switch enable row level security;
alter table public.mw_ai_visits enable row level security;
revoke all on public.mw_ai_switch, public.mw_ai_visits from public, anon, authenticated, service_role;

-- One more kind of database login, next to a person's and the server's.
alter table public.mw_identities drop constraint mw_identities_kind_check;
alter table public.mw_identities add constraint mw_identities_kind_check check (kind in ('user', 'server', 'ai'));
create unique index mw_identities_one_ai on public.mw_identities (kind) where kind = 'ai';

-- For the database console only.
create function mw_private.ai_code(p_purpose text) returns text
language plpgsql security definer set search_path = '' as $$
declare code text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  if not (select is_on from public.mw_ai_switch) then raise exception 'AI checks are switched off.'; end if;
  insert into public.mw_ai_visits (purpose, code_hash, code_until)
    values (btrim(p_purpose), encode(extensions.digest(code, 'sha256'), 'hex'), now() + interval '5 minutes');
  return code;
end $$;
create function mw_private.ai_access(p_on boolean) returns text
language plpgsql security definer set search_path = '' as $$
begin
  update public.mw_ai_switch set is_on = p_on, at = now() where one;
  if not p_on then update public.mw_ai_visits set ended_at = now() where ended_at is null; end if;
  return case when p_on then 'AI checks are on' else 'AI checks are off' end;
end $$;
revoke all on function mw_private.ai_code(text), mw_private.ai_access(boolean) from public, anon, authenticated, service_role;

create function mw_private.ai_visit_open() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.mw_ai_visits where session_until > now() and ended_at is null) and (select is_on from public.mw_ai_switch)
$$;
revoke all on function mw_private.ai_visit_open() from public, anon, authenticated, service_role;

-- What the app is told about the visitor. It is not in the staff list. "admin" only decides which pages are drawn.
create function mw_private.ai_user() returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('id', 'AI-CHECK', 'username', 'ai-check', 'role', 'admin', 'rep_id', null, 'name', 'AI check (view only)', 'created_at', null, 'pages', null)
$$;
revoke all on function mw_private.ai_user() from public, anon, authenticated, service_role;

-- For the sign-in service.
create function public.mw_ai_open(p_code text, p_ip text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare tok text := encode(extensions.gen_random_bytes(32), 'hex'); fresh boolean := not mw_private.ai_visit_open(); n integer;
begin
  update public.mw_ai_visits set opened_at = now(), last_seen_at = now(), opened_ip = left(p_ip, 64),
      session_hash = encode(extensions.digest(tok, 'sha256'), 'hex'), session_until = now() + interval '2 hours'
    where p_code ~ '^[0-9a-f]{64}$' and code_hash = encode(extensions.digest(p_code, 'sha256'), 'hex')
      and code_until > now() and opened_at is null and ended_at is null and (select is_on from public.mw_ai_switch);
  get diagnostics n = row_count;
  if n = 0 then return null; end if;
  -- a login left over from an earlier visit does not come back to life with this one
  if fresh then update public.mw_identities set tokens_after = now() where kind = 'ai'; end if;
  return mw_private.ai_user() || jsonb_build_object('session', tok);
end $$;
create function public.mw_ai_session(p_session text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  update public.mw_ai_visits set last_seen_at = now()
    where p_session ~ '^[0-9a-f]{64}$' and session_hash = encode(extensions.digest(p_session, 'sha256'), 'hex')
      and session_until > now() and ended_at is null and (select is_on from public.mw_ai_switch);
  get diagnostics n = row_count;
  return case when n = 1 then mw_private.ai_user() end;
end $$;
create function public.mw_ai_close(p_session text) returns void
language sql security definer set search_path = '' as $$
  update public.mw_ai_visits set ended_at = now()
    where p_session ~ '^[0-9a-f]{64}$' and session_hash = encode(extensions.digest(p_session, 'sha256'), 'hex') and ended_at is null
$$;
revoke all on function public.mw_ai_open(text, text), public.mw_ai_session(text), public.mw_ai_close(text) from public, anon, authenticated;
grant execute on function public.mw_ai_open(text, text), public.mw_ai_session(text), public.mw_ai_close(text) to service_role;

-- Who is asking. New answer: 'ai', only while a visit is open and the switch is on.
create or replace function mw_private.member() returns text
language sql stable security definer set search_path = '' as $$
  select case i.kind when 'server' then 'server' when 'ai' then case when mw_private.ai_visit_open() then 'ai' end else u.role end
    from public.mw_identities i left join public.users u on u.id = i.user_id
   where i.auth_uid = (select auth.uid())
     and coalesce((auth.jwt() ->> 'iat')::bigint, 0) >= floor(extract(epoch from i.tokens_after))
$$;
create or replace function public.mw_me() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when mw_private.member() is null then null else (
    select jsonb_build_object('kind', i.kind, 'role', mw_private.member(), 'id', u.id, 'name', u.name, 'username', u.username)
      from public.mw_identities i left join public.users u on u.id = i.user_id where i.auth_uid = (select auth.uid())) end
$$;
-- Read only for the visitor. Postgres does not let a transaction go back to writing once it has read something.
create or replace function public.mw_pre_request() returns void
language plpgsql stable security definer set search_path = '' as $$
declare who text;
begin
  if coalesce(auth.jwt() ->> 'role', '') = 'authenticated' then
    who := mw_private.member();
    if who is null then raise sqlstate 'PT401' using message = 'Sign in again.', hint = 'mw_signin'; end if;
    if who = 'ai' then perform set_config('transaction_read_only', 'on', true); end if;
  end if;
end $$;

-- Files do not pass through mw_pre_request, so they get the rule directly.
create policy "ai check: no upload" on storage.objects as restrictive for insert to authenticated with check ((select mw_private.member()) is distinct from 'ai');
create policy "ai check: no replace" on storage.objects as restrictive for update to authenticated using ((select mw_private.member()) is distinct from 'ai');
create policy "ai check: no delete" on storage.objects as restrictive for delete to authenticated using ((select mw_private.member()) is distinct from 'ai');

select mw_braid.enrol('mw_ai_visits');
select mw_braid.enrol('mw_ai_switch');
notify pgrst, 'reload schema';
commit;
