-- MIDWEST >> stored passwords are scrambled, one way.
--
-- users.password held each password as typed. It now holds a bcrypt hash of a labelled SHA-256 of it: nobody, with the
-- whole table in hand, can read one back. Everyone keeps the password they have.
--   >> SHA-256 first, with Midwest's own label, so a long password is never cut short by bcrypt's 72 byte limit and a hash
--      from another system can never match here.
--   >> a trigger scrambles any password written by any route, so plain text cannot come back.
--   >> a new password is at least 8 characters. Existing shorter ones still work until they are changed.
--   >> changing a password ends that person's other sessions and their current database logins.
-- The connector (midwest-aios-mcp) must already be asking mw_check_login. This cannot be undone: there is no plain copy.
begin;
set local lock_timeout = '5s';

create or replace function mw_private.pw_seed(p text) returns text language sql immutable set search_path = '' as $$
  select encode(extensions.digest(convert_to('midwest-aios|password|v1|' || p, 'UTF8'), 'sha256'), 'hex')
$$;
create or replace function mw_private.pw_is_hash(p text) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p ~ '^\$2a\$1[0-4]\$[./A-Za-z0-9]{53}$', false)
$$;
create or replace function mw_private.pw_hash(p text) returns text language sql volatile set search_path = '' as $$
  select extensions.crypt(mw_private.pw_seed(p), extensions.gen_salt('bf', 11))
$$;
create or replace function mw_private.pw_ok(stored text, given text) returns boolean language sql stable set search_path = '' as $$
  select mw_private.pw_is_hash(stored) and extensions.crypt(mw_private.pw_seed(given), stored) = stored
$$;
revoke all on function mw_private.pw_seed(text), mw_private.pw_is_hash(text), mw_private.pw_hash(text), mw_private.pw_ok(text, text) from public, anon, authenticated;

create or replace function mw_private.pw_keep_scrambled() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.password is not null and not mw_private.pw_is_hash(new.password) then new.password := mw_private.pw_hash(new.password); end if;
  return new;
end $$;
revoke all on function mw_private.pw_keep_scrambled() from public, anon, authenticated;
drop trigger if exists users_password_scrambled on public.users;
create trigger users_password_scrambled before insert or update of password on public.users for each row execute function mw_private.pw_keep_scrambled();

-- The same answer in the same time whether the name exists or not.
create or replace function mw_private.pw_user(p_username text, p_password text) returns public.users
language plpgsql stable security definer set search_path = '' as $$
declare u public.users; good boolean;
begin
  if p_username is null or p_password is null or length(p_password) = 0 or length(p_password) > 200 or length(p_username) > 80 then return null; end if;
  select * into u from public.users where username = p_username limit 1;
  good := mw_private.pw_ok(coalesce(u.password, '$2a$11$abcdefghijklmnopqrstuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuu'), p_password);
  if u.id is null or not good then return null; end if;
  return u;
end $$;
revoke all on function mw_private.pw_user(text, text) from public, anon, authenticated;

create or replace function public.mw_check_login(p_username text, p_password text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u public.users := mw_private.pw_user(p_username, p_password);
begin
  if u.id is null then return null; end if;
  return jsonb_build_object('id', u.id, 'name', u.name, 'role', u.role);
end $$;

create or replace function public.mw_login(p_username text, p_password text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u public.users := mw_private.pw_user(p_username, p_password); tok text;
begin
  if u.id is null then return null; end if;
  delete from public.user_sessions where expires_at < now();
  tok := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.user_sessions (token_hash, user_id, expires_at)
    values (encode(extensions.digest(tok, 'sha256'), 'hex'), u.id, now() + interval '30 days');
  return public.mw_user_out(u) || jsonb_build_object('session', tok);
end $$;

create or replace function public.mw_user_save(p_session text, p_user jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare pid text; pw text; existing public.users; saved public.users;
begin
  if public.mw_session_admin(p_session) is null then return jsonb_build_object('ok', false, 'code', 'signin'); end if;
  if jsonb_typeof(p_user) is distinct from 'object' then return jsonb_build_object('ok', false); end if;
  pid := btrim(coalesce(p_user->>'id', ''));
  pw := coalesce(p_user->>'password', '');
  if pid !~ '^[A-Za-z0-9_.:@-]{1,128}$' then return jsonb_build_object('ok', false); end if;
  if pw <> '' and (length(pw) < 8 or length(pw) > 200) then return jsonb_build_object('ok', false, 'code', 'short'); end if;
  if pw <> '' then pw := mw_private.pw_hash(pw); end if;
  select * into existing from public.users where id = pid;
  if not found then
    if pw = '' or coalesce(btrim(p_user->>'username'), '') = '' or coalesce(btrim(p_user->>'name'), '') = '' then return jsonb_build_object('ok', false); end if;
    insert into public.users (id, username, password, role, rep_id, name, pages)
      values (pid, btrim(p_user->>'username'), pw, coalesce(nullif(p_user->>'role', ''), 'sales'), p_user->>'rep_id', btrim(p_user->>'name'), p_user->>'pages')
      returning * into saved;
  else
    update public.users set
      username = case when p_user ? 'username' and coalesce(btrim(p_user->>'username'), '') <> '' then btrim(p_user->>'username') else username end,
      name     = case when p_user ? 'name' and coalesce(btrim(p_user->>'name'), '') <> '' then btrim(p_user->>'name') else name end,
      role     = case when p_user ? 'role' and coalesce(p_user->>'role', '') <> '' then p_user->>'role' else role end,
      rep_id   = case when p_user ? 'rep_id' then p_user->>'rep_id' else rep_id end,
      pages    = case when p_user ? 'pages' then p_user->>'pages' else pages end,
      password = case when pw <> '' then pw else password end
    where id = pid returning * into saved;
    -- A changed password signs that person out everywhere else, and ends the database logins they are holding.
    if pw <> '' then
      delete from public.user_sessions where user_id = pid and token_hash <> encode(extensions.digest(p_session, 'sha256'), 'hex');
      update public.mw_identities set tokens_after = now() where user_id = pid;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'user', public.mw_user_out(saved));
exception when unique_violation then return jsonb_build_object('ok', false, 'code', 'taken');
end $$;

revoke execute on function public.mw_login(text, text), public.mw_check_login(text, text), public.mw_user_save(text, jsonb) from public, anon;
revoke execute on function public.mw_login(text, text) from authenticated;
grant execute on function public.mw_login(text, text) to service_role;
grant execute on function public.mw_check_login(text, text), public.mw_user_save(text, jsonb) to authenticated, service_role;

-- Scramble what is there, and prove every person's own password still opens their login before keeping it.
do $$
declare r record; n int := 0;
begin
  for r in select id, username, password from public.users where not mw_private.pw_is_hash(password) order by id loop
    update public.users set password = r.password where id = r.id;
    if (public.mw_check_login(r.username, r.password) ->> 'id') is distinct from r.id then raise exception 'the login of % would stop working', r.id; end if;
    if public.mw_check_login(r.username, r.password || 'x') is not null then raise exception 'a wrong password opened %', r.id; end if;
    n := n + 1;
  end loop;
  if exists (select 1 from public.users where not mw_private.pw_is_hash(password)) then raise exception 'a plain password is left'; end if;
end $$;
commit;
