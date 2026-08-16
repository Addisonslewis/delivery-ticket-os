-- Two real intake pathways, per the client:
--   REFERRAL — a doctor's office refers the patient; prior authorization
--     applies. Office creates the patient (setting up "an order to be
--     served"), assigns a rep, the rep later generates the delivery ticket.
--     The pre-ticket checklist (eligibility verification, physician order)
--     is real and relevant here.
--   DIRECT — a rep serves someone in the field (e.g. met at a hospital)
--     with no prior authorization. "Not practical... the company in
--     practice just skips those [steps]." Patient + ticket are created
--     together via the field flow; no pre-ticket checklist at all.
set search_path = public;

alter table public.patients
  add column if not exists intake_type text not null default 'REFERRAL'
    check (intake_type in ('REFERRAL', 'DIRECT'));

-- Eligibility verification is office's job now (an internal coordination
-- task, not something reps do — they only show up to deliver). Physician
-- order stays with DOCTOR (external party, unrelated to this change).
update public.task_templates
   set responsible_role = 'OFFICE'
 where label = 'Insurance eligibility / benefits verification'
   and responsible_role = 'REP';

drop function if exists public.create_patient_with_tasks(text, text, date, text, uuid, uuid, int);

create or replace function public.create_patient_with_tasks(
  p_first_name text,
  p_last_name text,
  p_birth_date date,
  p_referral_source text,
  p_payer_id uuid,
  p_assigned_rep_id uuid,
  p_default_due_days int,
  p_intake_type text default 'REFERRAL'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  actor_roles text[];
  v_payer_type text;
  patient_id uuid;
begin
  if actor is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if not public.current_user_active() then
    raise exception 'Account is inactive.' using errcode = '42501';
  end if;

  if nullif(btrim(p_first_name), '') is null
     or nullif(btrim(p_last_name), '') is null
     or p_payer_id is null
     or p_birth_date is null then
    raise exception 'First name, last name, birth date, and payer are required.' using errcode = '23502';
  end if;

  if p_intake_type not in ('REFERRAL', 'DIRECT') then
    raise exception 'Invalid intake type.' using errcode = '22023';
  end if;

  actor_roles := public.current_user_roles();

  select type into v_payer_type
    from public.payers
   where id = p_payer_id;

  if v_payer_type is null then
    raise exception 'Payer not found.' using errcode = 'P0002';
  end if;

  if p_assigned_rep_id is not null and not exists (
    select 1 from public.app_users u
    where u.id = p_assigned_rep_id and u.active = true
  ) then
    raise exception 'Assigned rep must be an active user.' using errcode = '23503';
  end if;

  if not (
    'OFFICE' = any(actor_roles)
    or p_assigned_rep_id = actor
  ) then
    raise exception 'Not allowed to create this patient assignment.' using errcode = '42501';
  end if;

  insert into public.patients (
    first_name,
    last_name,
    birth_date,
    referral_source,
    payer_id,
    assigned_rep_id,
    status,
    intake_type
  )
  values (
    btrim(p_first_name),
    btrim(p_last_name),
    p_birth_date,
    nullif(btrim(p_referral_source), ''),
    p_payer_id,
    p_assigned_rep_id,
    'ACTIVE',
    p_intake_type
  )
  returning id into patient_id;

  -- DIRECT patients skip the pre-ticket checklist entirely — it doesn't
  -- apply when there's no prior authorization step in practice.
  if p_intake_type = 'REFERRAL' then
    insert into public.tasks (
      patient_id,
      template_id,
      label,
      responsible_role,
      required,
      order_index,
      status,
      due_date
    )
    select
      patient_id,
      t.id,
      t.label,
      t.responsible_role,
      t.required,
      t.default_order,
      'NOT_STARTED',
      current_date + greatest(p_default_due_days, 0)
    from public.task_templates t
    where t.payer_type = v_payer_type
    order by t.default_order;
  end if;

  return patient_id;
end;
$$;

grant execute on function public.create_patient_with_tasks(
  text, text, date, text, uuid, uuid, int, text
) to authenticated;
