-- Midwest sign-in service (J, Dec 23 2026: passkeys with Touch ID and Face ID, and a database that only answers people
-- who are signed in). Step 1 of 3, additive: it changes nothing that is running today.
--
--   mw_identities          one database login per Midwest user (their row security identity), made by the mw-auth function
--   mw_passkeys            PUBLIC keys only. A fingerprint or face never leaves the person's device.
--   mw_passkey_challenges  one-time, five minute challenges, stored as hashes
--   mw_gate                counts tries, so passwords cannot be guessed at speed
--   mw_clerk_links         which Google or Apple sign-ins belong to which Midwest user (nobody is added by signing in)
--   mw_member()            who is asking, from their database login. Every rule in step 2 is built on it.
--   mw_me()                the same answer for the app's own servers
--   mw_pre_request()       a login that is no longer good gets a clear 401 instead of an empty list
--
-- Every table here is server only: row security on, no policy, no grant to the public key or to signed-in people.
-- Rollback: 20261223020000_sign_in_service_rollback.sql in docs/builds/rollback.
begin;

create schema if not exists mw_private;
revoke all on schema mw_private from public, anon;
grant usage on schema mw_private to authenticated, service_role;

create table if not exists public.mw_identities (
  auth_uid     uuid primary key,
  user_id      text unique references public.users(id) on delete cascade,
  kind         text not null default 'user' check (kind in ('user', 'server')),
  tokens_after timestamptz not null default to_timestamp(0),
  created_at   timestamptz not null default now(),
  constraint mw_identities_shape check ((kind = 'user') = (user_id is not null))
);
create unique index if not exists mw_identities_one_server on public.mw_identities (kind) where kind = 'server';

create table if not exists public.mw_passkeys (
  id           text primary key check (id ~ '^[A-Za-z0-9_-]+$' and length(id) between 16 and 1400),
  user_id      text not null references public.users(id) on delete cascade,
  public_key   text not null check (length(public_key) between 40 and 2000),
  alg          integer not null check (alg in (-7, -8, -257)),
  sign_count   bigint not null default 0 check (sign_count >= 0),
  transports   text[] not null default '{}',
  label        text not null default 'Passkey' check (length(label) <= 60),
  method       text not null default 'Passkey' check (method in ('Face ID', 'Touch ID', 'Fingerprint', 'Windows Hello', 'Passkey')),
  provider     text not null default '',
  backed_up    boolean not null default false,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz
);
create index if not exists mw_passkeys_user on public.mw_passkeys (user_id, created_at);

create table if not exists public.mw_passkey_challenges (
  id         text primary key check (id ~ '^[0-9a-f]{64}$'),
  purpose    text not null check (purpose in ('login', 'register', 'verify')),
  user_id    text references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists mw_passkey_challenges_expiry on public.mw_passkey_challenges (expires_at);

create table if not exists public.mw_gate (
  key          text primary key,
  n            integer not null default 1,
  window_start timestamptz not null default now()
);

create table if not exists public.mw_clerk_links (
  clerk_sub  text primary key,
  user_id    text not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
-- The one Google/Apple sign-in in use is J's own, and J's login here is the master login.
insert into public.mw_clerk_links (clerk_sub, user_id)
  select 'user_3BXtuLm2RcnUBLOJnhdt9j6XCvg', 'USR-000' where exists (select 1 from public.users where id = 'USR-000')
  on conflict do nothing;

alter table public.mw_identities enable row level security;
alter table public.mw_passkeys enable row level security;
alter table public.mw_passkey_challenges enable row level security;
alter table public.mw_gate enable row level security;
alter table public.mw_clerk_links enable row level security;
revoke all on public.mw_identities, public.mw_passkeys, public.mw_passkey_challenges, public.mw_gate, public.mw_clerk_links from public, anon, authenticated;
grant select, insert, update, delete on public.mw_identities, public.mw_passkeys, public.mw_passkey_challenges, public.mw_gate, public.mw_clerk_links to service_role;

-- Who is asking: 'admin', 'office', 'sales' or 'server', or null when this login belongs to nobody at Midwest (someone
-- who made their own account with the public key), the person was removed, or the login was ended (password changed).
create or replace function mw_private.member() returns text
language sql stable security definer set search_path = '' as $$
  select case when i.kind = 'server' then 'server' else u.role end
    from public.mw_identities i left join public.users u on u.id = i.user_id
   where i.auth_uid = (select auth.uid())
     and coalesce((auth.jwt() ->> 'iat')::bigint, 0) >= floor(extract(epoch from i.tokens_after))
$$;
revoke all on function mw_private.member() from public, anon;
grant execute on function mw_private.member() to authenticated, service_role;

create or replace function public.mw_me() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when mw_private.member() is null then null else (
    select jsonb_build_object('kind', i.kind, 'role', mw_private.member(), 'id', u.id, 'name', u.name, 'username', u.username)
      from public.mw_identities i left join public.users u on u.id = i.user_id where i.auth_uid = (select auth.uid())) end
$$;
revoke all on function public.mw_me() from public, anon;
grant execute on function public.mw_me() to authenticated;

-- Runs before every request to the data API. A signed-in login that is not (or no longer) a Midwest member is told so.
-- Without this the answer would be an empty list, which the app could mistake for "there are no records".
create or replace function public.mw_pre_request() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') = 'authenticated' and mw_private.member() is null then
    raise sqlstate 'PT401' using message = 'Sign in again.', hint = 'mw_signin';
  end if;
end $$;
revoke all on function public.mw_pre_request() from public;
grant execute on function public.mw_pre_request() to anon, authenticated, service_role;

-- True while under the limit. One row per key, a fixed window.
create or replace function public.mw_gate_hit(p_key text, p_limit integer, p_seconds integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare c integer;
begin
  insert into public.mw_gate as g (key, n, window_start) values (left(p_key, 200), 1, now())
    on conflict (key) do update set
      n = case when g.window_start < now() - make_interval(secs => p_seconds) then 1 else g.n + 1 end,
      window_start = case when g.window_start < now() - make_interval(secs => p_seconds) then now() else g.window_start end
    returning n into c;
  if random() < 0.02 then delete from public.mw_gate where window_start < now() - interval '1 day'; end if;
  return c <= p_limit;
end $$;

-- The person behind a 30 day Midwest session, and how long ago it was opened.
create or replace function public.mw_session_user(p_session text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select public.mw_user_out(u) || jsonb_build_object('session_age', floor(extract(epoch from now() - s.created_at)))
    from public.user_sessions s join public.users u on u.id = s.user_id
   where p_session ~ '^[0-9a-f]{64}$' and s.token_hash = encode(extensions.digest(p_session, 'sha256'), 'hex') and s.expires_at > now()
$$;

-- A new 30 day session for a person who proved who they are with a passkey or a linked Google/Apple sign-in.
create or replace function public.mw_session_open(p_user text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u public.users; tok text;
begin
  select * into u from public.users where id = p_user;
  if not found then return null; end if;
  delete from public.user_sessions where expires_at < now();
  tok := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.user_sessions (token_hash, user_id, expires_at)
    values (encode(extensions.digest(tok, 'sha256'), 'hex'), u.id, now() + interval '30 days');
  return public.mw_user_out(u) || jsonb_build_object('session', tok);
end $$;

create or replace function public.mw_session_close(p_session text) returns void
language sql security definer set search_path = '' as $$
  delete from public.user_sessions where p_session ~ '^[0-9a-f]{64}$' and token_hash = encode(extensions.digest(p_session, 'sha256'), 'hex')
$$;

-- The database login that already carries this address (two sign-ins at the same moment make it once).
create or replace function public.mw_auth_uid(p_email text) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from auth.users where email = lower(p_email) and email like '%@login.midwestaios.invalid' limit 1
$$;

revoke all on function public.mw_gate_hit(text, integer, integer), public.mw_session_user(text), public.mw_session_open(text),
  public.mw_session_close(text), public.mw_auth_uid(text) from public, anon, authenticated;
grant execute on function public.mw_gate_hit(text, integer, integer), public.mw_session_user(text), public.mw_session_open(text),
  public.mw_session_close(text), public.mw_auth_uid(text), public.mw_login(text, text), public.mw_check_login(text, text) to service_role;

commit;
