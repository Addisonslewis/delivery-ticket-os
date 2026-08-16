-- Remove Paperwork AI entirely. Explicitly out of scope for Delivery Ticket OS —
-- "No paperwork. AI is completely gone. We're not using that."
--
-- Kept on purpose (generic, load-bearing infrastructure introduced alongside
-- Paperwork AI but not specific to it):
--   - patients.drive_folder_url          (used by DriveFolderEditor.tsx)
--   - can_view_patient() / can_write_patient()  (used broadly; redefined in 0025)
--   - touch_updated_at()                 (generic updated_at trigger helper)
--   - safe_uuid()                        (generic storage-path uuid parser)

set search_path = public;

-- Storage: drop paperwork object policies, which locks the buckets down to
-- zero access (no policy = deny under RLS). Bucket rows themselves aren't
-- dropped here — local Supabase blocks direct SQL deletes on storage
-- tables ("Use the Storage API instead"), and these buckets were never
-- populated, so leaving the empty, now-inaccessible rows is harmless.
-- Remove them via Studio/Storage API if you want them gone entirely.
do $$
begin
  if to_regclass('storage.buckets') is null then
    return;
  end if;

  execute $p$drop policy if exists paperwork_source_select on storage.objects$p$;
  execute $p$drop policy if exists paperwork_source_insert on storage.objects$p$;
  execute $p$drop policy if exists paperwork_source_delete on storage.objects$p$;
  execute $p$drop policy if exists paperwork_templates_obj_select on storage.objects$p$;
  execute $p$drop policy if exists paperwork_templates_obj_write on storage.objects$p$;
end
$$;

-- Tables (drop dependents first; cascade handles their triggers/policies).
drop table if exists public.paperwork_stats cascade;
drop table if exists public.paperwork_json_templates cascade;
drop table if exists public.paperwork_logos cascade;
drop table if exists public.paperwork_jobs cascade;
drop table if exists public.paperwork_source_files cascade;
drop table if exists public.paperwork_documents cascade;
drop table if exists public.paperwork_templates cascade;
drop table if exists public.paperwork_patient_data cascade;

-- Functions specific to Paperwork AI.
drop function if exists public.record_paperwork_downloads(uuid[]);
