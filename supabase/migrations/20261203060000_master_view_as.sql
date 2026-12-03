-- View as another user (J, Dec 3 2026): the master login (USR-000) can see the app exactly as Maureen, Dave or any
-- other Midwest login sees it. Master only, checked here on the server from the signed-in session, and every start
-- and stop is written to a log nobody can edit.
--
--   mw_view_as(session, as_id, action)   action 'start': the master's session only; logs it and answers that user
--                                        (without the password) so the app can show their pages and role.
--                                        action 'stop': logs the end.
--   mw_view_as_log_read(session)         the master's session only: the last 50 starts and stops.
--
-- Rollback: drop function public.mw_view_as(text, text, text); drop function public.mw_view_as_log_read(text);
--           drop table public.mw_view_as_log;
begin;

create table if not exists public.mw_view_as_log (
  id         bigserial primary key,
  at         timestamptz not null default now(),
  by_user    text not null,
  as_user    text not null,
  as_name    text not null default '',
  action     text not null check (action in ('start', 'stop'))
);
alter table public.mw_view_as_log enable row level security;
revoke all on public.mw_view_as_log from anon, authenticated;

create or replace function public.mw_view_as(p_session text, p_as text, p_action text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me text; u public.users;
begin
  select s.user_id into me from public.user_sessions s
   where p_session ~ '^[0-9a-f]{64}$' and s.token_hash = encode(extensions.digest(p_session, 'sha256'), 'hex') and s.expires_at > now();
  if me is distinct from 'USR-000' then return jsonb_build_object('ok', false, 'code', 'master'); end if;
  if p_action not in ('start', 'stop') then return jsonb_build_object('ok', false); end if;
  select * into u from public.users where id = p_as;
  if not found or u.id = 'USR-000' then return jsonb_build_object('ok', false, 'code', 'missing'); end if;
  insert into public.mw_view_as_log (by_user, as_user, as_name, action) values (me, u.id, coalesce(u.name, ''), p_action);
  if p_action = 'stop' then return jsonb_build_object('ok', true); end if;
  return jsonb_build_object('ok', true, 'user', public.mw_user_out(u));
end $$;

create or replace function public.mw_view_as_log_read(p_session text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me text;
begin
  select s.user_id into me from public.user_sessions s
   where p_session ~ '^[0-9a-f]{64}$' and s.token_hash = encode(extensions.digest(p_session, 'sha256'), 'hex') and s.expires_at > now();
  if me is distinct from 'USR-000' then return jsonb_build_object('ok', false, 'code', 'master'); end if;
  return jsonb_build_object('ok', true, 'log', coalesce((select jsonb_agg(jsonb_build_object('at', l.at, 'as', l.as_name, 'action', l.action) order by l.id desc)
    from (select * from public.mw_view_as_log order by id desc limit 50) l), '[]'::jsonb));
end $$;

revoke all on function public.mw_view_as(text, text, text) from public;
revoke all on function public.mw_view_as_log_read(text) from public;
grant execute on function public.mw_view_as(text, text, text) to anon, authenticated;
grant execute on function public.mw_view_as_log_read(text) to anon, authenticated;

commit;
