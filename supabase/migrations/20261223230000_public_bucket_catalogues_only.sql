-- MIDWEST >> after the move, the public bucket takes only what is meant to be public: vendor catalogues and planner PDFs.
-- An app tab from before the change gets "upload failed" instead of quietly making a public invoice.
alter policy "staff files: upload" on storage.objects
  with check (bucket_id = 'vendor-invoices' and name ~ '^(catalogs|planner)/' and (select mw_private.member()) is not null);
alter policy "staff files: replace" on storage.objects
  using (bucket_id = 'vendor-invoices' and name ~ '^(catalogs|planner)/' and (select mw_private.member()) is not null)
  with check (bucket_id = 'vendor-invoices' and name ~ '^(catalogs|planner)/' and (select mw_private.member()) is not null);
