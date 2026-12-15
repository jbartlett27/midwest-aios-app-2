-- Furniture Planner attachments (J, Dec 14 2026): customers on midwestaios.com/plan can attach floor plans, photos,
-- drawings and documents to their planning quote with the "+" button in the chat.
--
-- A private bucket. The public key may only:
--   upload   a new file (never overwrite) into planner/<date>/<32 random hex>/<safe file name>, within the size and
--            type limits below, and
--   download one file by its exact path (object.get_authenticated). The 128-bit random folder in every path is the
--            capability: paths are kept only on the customer's device and on the Prospect card the request makes.
-- It can never list the bucket, read file details, change or delete a file. Nothing here touches other buckets.

begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('planner-attachments', 'planner-attachments', false, 26214400, array[
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif',
  'application/pdf',
  'image/vnd.dwg', 'image/vnd.dxf',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/csv', 'text/plain'
])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "planner attachments: upload new files" on storage.objects;
create policy "planner attachments: upload new files" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'planner-attachments'
    and name ~ '^planner/[0-9]{4}-[0-9]{2}-[0-9]{2}/[0-9a-f]{32}/[A-Za-z0-9][A-Za-z0-9._-]{0,99}$'
  );

drop policy if exists "planner attachments: download by exact path" on storage.objects;
create policy "planner attachments: download by exact path" on storage.objects
  for select to anon, authenticated
  using (
    bucket_id = 'planner-attachments'
    and storage.allow_only_operation('object.get_authenticated')
  );

commit;
