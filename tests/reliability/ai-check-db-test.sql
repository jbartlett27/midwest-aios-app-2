-- Run after 20261231235000_ai_check_sign_in.sql on a throwaway database (tables users, jobs with the staff policy). Rolled back.
begin;
create temp table t_ids (k text primary key, v text); grant select on t_ids to authenticated;
do $$
declare c text; c2 text; s jsonb; uid uuid := gen_random_uuid(); f text;
begin
  c := mw_private.ai_code('checking the app');
  assert public.mw_ai_open(repeat('0', 64), 'ip') is null and public.mw_ai_open(null, 'ip') is null, 'a made up code opens nothing';
  s := public.mw_ai_open(c, '9.9.9.9'); assert s ->> 'id' = 'AI-CHECK' and s ->> 'session' ~ '^[0-9a-f]{64}$', 'opens';
  assert public.mw_ai_open(c, 'ip') is null, 'once only';
  assert not exists (select 1 from public.mw_ai_visits where code_hash = c or session_hash = s ->> 'session'), 'only hashes are kept';
  assert public.mw_ai_session(s ->> 'session') ->> 'id' = 'AI-CHECK' and public.mw_ai_session(c) is null and public.mw_ai_session(null) is null, 'session';
  c2 := mw_private.ai_code('too late'); update public.mw_ai_visits set code_until = now() where purpose = 'too late'; assert public.mw_ai_open(c2, 'ip') is null, 'a late code';
  insert into public.mw_identities (auth_uid, kind) values (uid, 'ai');
  perform set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated', 'iat', extract(epoch from now())::bigint + 1)::text, true);
  assert mw_private.member() = 'ai' and public.mw_me() ->> 'role' = 'ai' and public.mw_me() ->> 'id' is null, 'member';
  -- the switch ends it at once
  perform mw_private.ai_access(false); assert mw_private.member() is null and public.mw_ai_session(s ->> 'session') is null, 'switched off';
  begin perform mw_private.ai_code('while off'); raise 'not refused'; exception when others then assert sqlerrm like '%switched off%', sqlerrm; end;
  perform mw_private.ai_access(true); assert mw_private.member() is null, 'on again does not revive a visit';
  s := public.mw_ai_open(mw_private.ai_code('second visit'), 'ip'); perform public.mw_ai_close(s ->> 'session'); assert mw_private.member() is null, 'signed out';
  s := public.mw_ai_open(mw_private.ai_code('third visit'), 'ip'); update public.mw_ai_visits set session_until = now() where purpose = 'third visit'; assert mw_private.member() is null and public.mw_ai_session(s ->> 'session') is null, 'two hours are up';
  s := public.mw_ai_open(mw_private.ai_code('fourth visit'), 'ip'); assert mw_private.member() = 'ai', 'open for the checks below';
  -- nobody outside can make a code, throw the switch or read the visits
  foreach f in array array['mw_private.ai_code(text)', 'mw_private.ai_access(boolean)'] loop
    assert not has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('service_role', f, 'execute'), f; end loop;
  foreach f in array array['public.mw_ai_open(text,text)', 'public.mw_ai_session(text)', 'public.mw_ai_close(text)'] loop
    assert not has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute') and has_function_privilege('service_role', f, 'execute'), f; end loop;
  foreach f in array array['public.mw_ai_visits', 'public.mw_ai_switch'] loop
    assert not has_table_privilege('authenticated', f, 'select,insert,update,delete') and not has_table_privilege('anon', f, 'select,insert,update,delete'), f; end loop;
  insert into t_ids values ('sub', uid::text);
end $$;
-- files, before the request turns read only: the rule alone must stop it
set local role authenticated;
do $$ begin
  begin insert into storage.objects (bucket_id, name) values ('staff-files', 'x'); raise 'uploaded'; exception when insufficient_privilege then null; end;
  update storage.objects set name = 'changed'; assert not found, 'replaced a file';
  delete from storage.objects; assert not found, 'deleted a file';
  assert exists (select 1 from storage.objects), 'can still open files';
end $$;
-- the request as the API runs it: the check first, then the work
select public.mw_pre_request();
do $$ begin
  assert exists (select 1 from public.jobs), 'reads the jobs';
  begin insert into public.jobs values ('NEW'); raise 'inserted'; exception when read_only_sql_transaction then null; end;
  begin update public.jobs set id = 'Z' where id = 'J1'; raise 'updated'; exception when read_only_sql_transaction then null; end;
  begin delete from public.jobs where id = 'J1'; raise 'deleted'; exception when read_only_sql_transaction then null; end;
  begin perform public.t_definer_write(); raise 'wrote through a function'; exception when read_only_sql_transaction then null; end;
  begin perform set_config('transaction_read_only', 'off', true); raise 'turned writing back on'; exception when active_sql_transaction then null; end;
  raise notice 'PASS AI check database checks';
end $$;
rollback;
-- a person still writes
begin;
select set_config('request.jwt.claims', jsonb_build_object('sub', (select auth_uid from public.mw_identities where user_id = 'USR-003'), 'role', 'authenticated', 'iat', extract(epoch from now())::bigint + 1)::text, true);
set local role authenticated;
select public.mw_pre_request();
insert into public.jobs values ('STAFF'); insert into storage.objects (bucket_id, name) values ('staff-files', 'y');
rollback;
