-- Furniture Planner attachments: let a stored file be opened again (Dec 15 2026).
--
-- Before Supabase hands over a private file, its file server asks for that file's details under a second operation name,
-- object.get_authenticated_info. The first policy allowed only object.get_authenticated, so every download answered
-- "Object not found": the planner could not read a floor plan and nobody could open one. Still one file by its exact
-- path only: no listing, change or delete.
alter policy "planner attachments: download by exact path" on storage.objects
  using (
    bucket_id = 'planner-attachments'
    and storage.allow_any_operation(array['object.get_authenticated', 'object.get_authenticated_info'])
  );
