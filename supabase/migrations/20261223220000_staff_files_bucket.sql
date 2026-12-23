-- MIDWEST >> invoices, payment papers, credits, receipts and the Files tab get a private home.
-- Order: this file, then the app, then supabase/functions/mw-move-files once, then 20261223230000.
-- A private bucket opens nothing by its address. A signed-in Midwest person asks for a link that works for ten minutes.
insert into storage.buckets (id, name, public) values ('staff-files', 'staff-files', false)
  on conflict (id) do update set public = false;
create policy "private files: read" on storage.objects for select to authenticated
  using (bucket_id = 'staff-files' and (select mw_private.member()) is not null);
create policy "private files: upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'staff-files' and (select mw_private.member()) is not null);
create policy "private files: replace" on storage.objects for update to authenticated
  using (bucket_id = 'staff-files' and (select mw_private.member()) is not null)
  with check (bucket_id = 'staff-files' and (select mw_private.member()) is not null);
-- What was where before the move, to compare with afterwards. Not reachable through the API.
create table if not exists mw_private.file_move_list as
  select name, metadata->>'size' as size, metadata->>'eTag' as etag, metadata->>'mimetype' as mimetype, now() as listed_at
    from storage.objects where bucket_id = 'vendor-invoices' and name !~ '^(catalogs|planner)/';
alter table mw_private.file_move_list enable row level security;
revoke all on mw_private.file_move_list from public, anon, authenticated;
