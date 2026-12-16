# Furniture Planner attachments: files open again, and a simple photo menu (Dec 15 2026)

J asked for attachments that work like any AI app: upload photos, files, or take a photo.

## Found on the live site

- The + was live and uploads were stored, but every download answered "Object not found", so the planner said it could not view attachments. Supabase storage checks a private file's details under `object.get_authenticated_info` before handing it over; the policy allowed only `object.get_authenticated`.
- "Photo of the room" used `capture`, so phones opened the camera only, never the photo library.
- HEIC photos and photos over 3.75 MB uploaded but could not be read by the planner.

## Changed

- `supabase/migrations/20261215235500_planner_attachments_download_fix.sql`: the download policy allows both operation names. Applied to production Dec 15 2026. Checked with the public key: exact-path download 200, list empty, overwrite refused, public URL refused.
- `src/planner/Planner.jsx`: the menu is Take a photo (touch devices), Photos, Files.
- `src/planner/attachments.js`: `readablePhoto` redraws HEIC and large photos as a JPEG of at most 3000 px before upload. A photo the browser cannot draw uploads as it is.

## Checks

`planner-attachments-test.mjs` with 18 deliberate mutants (2 new), the full battery, `npm run build`, and a 6.8 MB photo in a real browser (stored as 1.9 MB).
