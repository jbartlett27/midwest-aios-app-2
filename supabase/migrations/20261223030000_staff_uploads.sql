-- MIDWEST >> signed-in staff can upload files.
-- Invoice files were only open to the public key ("allow-uploads" policies, role anon). Staff now reach the database as
-- themselves, so the same three rules are added for signed-in Midwest people and the app's own server. Additive: the public
-- key keeps what it has until the lock.
create policy "staff files: read" on storage.objects for select to authenticated
  using (bucket_id = 'vendor-invoices' and (select mw_private.member()) is not null);
create policy "staff files: upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'vendor-invoices' and (select mw_private.member()) is not null);
create policy "staff files: replace" on storage.objects for update to authenticated
  using (bucket_id = 'vendor-invoices' and (select mw_private.member()) is not null)
  with check (bucket_id = 'vendor-invoices' and (select mw_private.member()) is not null);
