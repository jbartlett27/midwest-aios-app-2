-- Undo the private files. Move the files back FIRST (storage move API, staff-files to vendor-invoices), then run this,
-- then revert the app. This makes invoices openable by link again.
alter policy "staff files: upload" on storage.objects
  with check (bucket_id = 'vendor-invoices' and (select mw_private.member()) is not null);
alter policy "staff files: replace" on storage.objects
  using (bucket_id = 'vendor-invoices' and (select mw_private.member()) is not null)
  with check (bucket_id = 'vendor-invoices' and (select mw_private.member()) is not null);
-- Only once staff-files is empty:
-- drop policy "private files: read" on storage.objects; drop policy "private files: upload" on storage.objects;
-- drop policy "private files: replace" on storage.objects; delete from storage.buckets where id = 'staff-files';
