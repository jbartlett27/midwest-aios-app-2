-- MIDWEST >> step 2, the lock. The public key inside the web page opens nothing any more.
--
-- Before: every business table had an "allow all" rule, so anyone holding the public key (it is in the page) could read,
-- change or delete all of it. After: a request must carry a signed-in Midwest person's own one hour login, or the app
-- server's. mw_private.member() decides, on every request.
--
--   business tables   read and write for members (what the app does today)
--   users             read for members; changes only through mw_user_save and mw_user_delete, as before
--   ledger_audit      read and add only. Nobody can edit or erase the history through the app.
--   dyfrent_outreach  closed. An old DYFRENT list, not Midwest's; nothing is deleted.
--   vendor-invoices   uploads and listing for members. Files still open by their exact link (the bucket is public).
--   functions         the public key can call none of them, except the check that runs before each request
--
-- Records are not touched. All or nothing: one transaction, and it checks itself before it commits.
-- Rollback: docs/builds/rollback/20261223040000_lock_every_table_rollback.sql
begin;
set local lock_timeout = '5s';

do $$
declare p record; t text;
begin
  if not exists (select 1 from public.mw_identities where kind = 'server') then
    raise exception 'The app server has never signed in. Release the app first.';
  end if;
  -- the old open rules
  for p in select schemaname, tablename, policyname from pg_policies
            where schemaname = 'public' or (schemaname = 'storage' and tablename = 'objects' and policyname like 'allow-uploads %') loop
    execute format('drop policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
  -- the new ones
  foreach t in array array['accounts','bank_txn_tombstones','customers','jobs','line_items','period_locks','reps','sops','vendors'] loop
    execute format('create policy "midwest staff" on public.%I for all to authenticated using ((select mw_private.member()) is not null) with check ((select mw_private.member()) is not null)', t);
  end loop;
end $$;
create policy "midwest staff read" on public.users for select to authenticated using ((select mw_private.member()) is not null);
create policy "midwest staff read" on public.ledger_audit for select to authenticated using ((select mw_private.member()) is not null);
create policy "midwest staff add" on public.ledger_audit for insert to authenticated with check ((select mw_private.member()) is not null);

revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;
revoke update, delete on public.ledger_audit from authenticated;
revoke all on public.dyfrent_outreach from authenticated;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from anon;
alter default privileges revoke execute on functions from public;

-- Functions: signed-in people and the server key keep what they had; the public key loses it.
do $$
declare f record; a boolean; s boolean;
begin
  for f in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
             and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop
    a := has_function_privilege('authenticated', f.oid, 'execute'); s := has_function_privilege('service_role', f.oid, 'execute');
    execute format('revoke execute on function %s from public, anon', f.oid::regprocedure);
    if a then execute format('grant execute on function %s to authenticated', f.oid::regprocedure); end if;
    if s then execute format('grant execute on function %s to service_role', f.oid::regprocedure); end if;
  end loop;
end $$;
revoke execute on function public.mw_login(text, text) from authenticated;   -- only the sign-in service opens sessions
grant execute on function public.mw_pre_request() to anon, authenticated, service_role;

-- A login that ended gets a clear "sign in again", never an empty list.
alter role authenticator set pgrst.db_pre_request = 'public.mw_pre_request';

-- ── it checks itself: any surprise here undoes everything above ──
do $$
declare t text; n bigint; m bigint; server uuid := (select auth_uid from public.mw_identities where kind = 'server');
  counts jsonb := '{}'; bad text;
begin
  foreach t in array array['accounts','bank_txn_tombstones','customers','jobs','line_items','period_locks','reps','sops','vendors','ledger_audit'] loop
    execute format('select count(*) from public.%I', t) into n; counts := counts || jsonb_build_object(t, n);
  end loop;
  select string_agg(c.relname, ', ') into bad from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p','v','m')
    and (has_any_column_privilege('anon', c.oid, 'select, insert, update') or has_table_privilege('anon', c.oid, 'delete, truncate') or (c.relkind in ('r','p') and not c.relrowsecurity));
  if bad is not null then raise exception 'still open to the public key: %', bad; end if;
  select string_agg(p.proname, ', ') into bad from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname <> 'mw_pre_request'
    and has_function_privilege('anon', p.oid, 'execute') and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e');
  if bad is not null then raise exception 'the public key can still call: %', bad; end if;

  -- a member sees every record
  perform set_config('request.jwt.claims', jsonb_build_object('sub', server, 'role', 'authenticated', 'iat', extract(epoch from now())::bigint + 5)::text, true);
  set local role authenticated;
  foreach t in array array['accounts','bank_txn_tombstones','customers','jobs','line_items','period_locks','reps','sops','vendors','ledger_audit'] loop
    execute format('select count(*) from public.%I', t) into m;
    if m <> (counts ->> t)::bigint then raise exception 'a member sees % of % in %', m, counts ->> t, t; end if;
  end loop;
  select count(id) into m from public.users; if m = 0 then raise exception 'a member cannot see the staff list'; end if;
  perform public.mw_pre_request();
  -- someone who made their own account does not
  perform set_config('request.jwt.claims', jsonb_build_object('sub', gen_random_uuid(), 'role', 'authenticated', 'iat', extract(epoch from now())::bigint)::text, true);
  foreach t in array array['accounts','customers','jobs','line_items','sops','vendors','ledger_audit'] loop
    execute format('select count(*) from public.%I', t) into m;
    if m <> 0 then raise exception 'a stranger sees % rows of %', m, t; end if;
  end loop;
  reset role;
end $$;

notify pgrst, 'reload config';
notify pgrst, 'reload schema';
commit;
