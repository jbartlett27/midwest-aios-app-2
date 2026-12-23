-- Run after 20261223020000_sign_in_service.sql on a throwaway database that has two people: USR-000 master and USR-003 lisa.
-- Everything happens inside one transaction that is rolled back.
begin;
do $$
declare s jsonb; r jsonb; uid uuid := gen_random_uuid(); srv uuid := gen_random_uuid(); now_s bigint := extract(epoch from now()); f text;
begin
  -- sessions
  s := public.mw_session_open('USR-003'); assert s ->> 'id' = 'USR-003' and s ->> 'session' ~ '^[0-9a-f]{64}$' and not s ? 'password', 'session open';
  r := public.mw_session_user(s ->> 'session'); assert r ->> 'id' = 'USR-003' and (r ->> 'session_age')::int < 5 and not r ? 'password', 'session user';
  assert public.mw_session_user('x') is null and public.mw_session_user(null) is null and public.mw_session_open('nobody') is null, 'bad sessions';
  perform public.mw_session_close(s ->> 'session'); assert public.mw_session_user(s ->> 'session') is null, 'session close';
  -- the counter
  for i in 1..3 loop assert public.mw_gate_hit('t', 3, 600), 'gate opens'; end loop;
  assert not public.mw_gate_hit('t', 3, 600), 'gate shuts';
  update public.mw_gate set window_start = now() - interval '11 minutes' where key = 't'; assert public.mw_gate_hit('t', 3, 600), 'gate opens again';
  -- who is asking
  insert into public.mw_identities (auth_uid, user_id) values (uid, 'USR-003'); insert into public.mw_identities (auth_uid, kind) values (srv, 'server');
  perform set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated', 'iat', now_s)::text, true);
  assert mw_private.member() = 'office' and public.mw_me() ->> 'id' = 'USR-003', 'member'; perform public.mw_pre_request();
  update public.mw_identities set tokens_after = now() + interval '5 seconds' where auth_uid = uid; assert mw_private.member() is null and public.mw_me() is null, 'ended login';
  begin perform public.mw_pre_request(); raise 'not refused'; exception when sqlstate 'PT401' then null; end;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', srv, 'role', 'authenticated', 'iat', now_s)::text, true); assert mw_private.member() = 'server', 'server';
  perform set_config('request.jwt.claims', jsonb_build_object('sub', gen_random_uuid(), 'role', 'authenticated', 'iat', now_s)::text, true); assert mw_private.member() is null, 'stranger';
  begin perform public.mw_pre_request(); raise 'not refused'; exception when sqlstate 'PT401' then null; end;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true); perform public.mw_pre_request();
  -- nobody outside the server can reach the tables or the helpers
  foreach f in array array['mw_identities','mw_passkeys','mw_passkey_challenges','mw_gate','mw_clerk_links'] loop
    assert not has_table_privilege('anon', 'public.' || f, 'select,insert,update,delete') and not has_table_privilege('authenticated', 'public.' || f, 'select,insert,update,delete'), f;
  end loop;
  for f in select p.oid::regprocedure::text from pg_proc p where p.proname in ('mw_session_user','mw_session_open','mw_session_close','mw_auth_uid','mw_gate_hit') loop
    assert not has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute') and has_function_privilege('service_role', f, 'execute'), f;
  end loop;
  assert not has_function_privilege('anon', 'public.mw_me()', 'execute'), 'mw_me is for signed-in people';
  -- a removed person is out at once
  insert into public.mw_passkeys (id, user_id, public_key, alg) values (repeat('a', 20), 'USR-003', repeat('k', 60), -7);
  delete from public.user_sessions where user_id = 'USR-003'; delete from public.users where id = 'USR-003';
  assert not exists (select 1 from public.mw_passkeys) and not exists (select 1 from public.mw_identities where auth_uid = uid), 'removed with the person';
  raise notice 'PASS sign-in database checks';
end $$;
rollback;
