-- Opens the database to the public key again, exactly as it was before the lock. Only if staff cannot work.
begin;
alter role authenticator reset pgrst.db_pre_request;
do $$ declare t text; begin
  foreach t in array array['accounts','bank_txn_tombstones','customers','jobs','ledger_audit','line_items','period_locks','reps','sops','vendors'] loop
    execute format('drop policy if exists "midwest staff" on public.%I', t);
    execute format('create policy "Allow all for %s" on public.%I for all using (true) with check (true)', t, t);
    execute format('grant all on public.%I to anon, authenticated', t);
  end loop;
end $$;
drop policy if exists "midwest staff read" on public.ledger_audit;
drop policy if exists "midwest staff add" on public.ledger_audit;
drop policy if exists "midwest staff read" on public.users;
create policy "Allow all for anon" on public.users for all using (true) with check (true);
grant select (id, username, role, rep_id, name, created_at, pages) on public.users to anon;
create policy "anon read dyfrent_outreach" on public.dyfrent_outreach for select using (true);
create policy "anon insert dyfrent_outreach" on public.dyfrent_outreach for insert with check (true);
create policy "anon update dyfrent_outreach" on public.dyfrent_outreach for update using (true);
grant select, insert, update, delete on public.dyfrent_outreach to anon, authenticated;
create policy "allow-uploads 14u2qq3_0" on storage.objects for select to anon using (bucket_id = 'vendor-invoices');
create policy "allow-uploads 14u2qq3_1" on storage.objects for insert to anon with check (bucket_id = 'vendor-invoices');
create policy "allow-uploads 14u2qq3_2" on storage.objects for update to anon using (bucket_id = 'vendor-invoices');
do $$ declare f record; begin
  for f in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and has_function_privilege('authenticated', p.oid, 'execute')
            and p.proname <> 'mw_me' and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop
    execute format('grant execute on function %s to anon', f.oid::regprocedure);
  end loop;
end $$;
grant execute on function public.mw_login(text, text) to anon, authenticated;
notify pgrst, 'reload config'; notify pgrst, 'reload schema';
commit;
