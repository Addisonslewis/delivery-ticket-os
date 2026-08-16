-- Narrow, purpose-built patient search for the "is this a duplicate?" check
-- in the field-flow delivery ticket form. A rep normally only sees their
-- own patients (patients_visible RLS) — but that means a rep meeting a
-- patient someone ELSE already entered would never find them, defeating
-- the point of duplicate detection. This function deliberately bypasses
-- that scoping, but returns only what's needed to visually confirm
-- identity (name, DOB, payer) — never contact info, task history, or
-- delivery tickets. Any active user may call it.
set search_path = public;

create or replace function public.search_patients_for_duplicate_check(
  p_first_name text,
  p_last_name text
)
returns table (
  id uuid,
  first_name text,
  last_name text,
  birth_date date,
  payer_name text
)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.first_name, p.last_name, p.birth_date, pa.name as payer_name
  from public.patients p
  join public.payers pa on pa.id = p.payer_id
  where public.current_user_active()
    and p.first_name ilike '%' || nullif(btrim(p_first_name), '') || '%'
    and p.last_name ilike '%' || nullif(btrim(p_last_name), '') || '%'
  order by
    (lower(p.first_name) = lower(btrim(p_first_name))
     and lower(p.last_name) = lower(btrim(p_last_name))) desc,
    p.created_at desc
  limit 5;
$$;

grant execute on function public.search_patients_for_duplicate_check(text, text) to authenticated;
