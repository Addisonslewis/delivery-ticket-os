-- Remove the ATP role/credential tier entirely and collapse the org model to
-- two roles: REP (owns their own patients only) and OFFICE (sees/writes
-- everything, billing + admin). This branch is for a bracing company, not
-- power wheelchairs — there is no credentialed reviewer in this workflow,
-- so the whole ATP-approval-gate mechanism, the manager reporting hierarchy,
-- and every assigned_atp_id/supervising_atp_id/requires_atp_review column
-- are dead weight. Also collapses MANAGER/BOSS into OFFICE — a single
-- "sees everything" tier, since the manager_id hierarchy served no purpose
-- once there's no scoped "my reports" visibility distinction left to make.
--
-- Order matters: redefine every policy/function that touches a column below
-- BEFORE dropping that column, since RLS quals (unlike plain function
-- bodies) are parsed expressions with real dependencies on the columns they
-- reference.

set search_path = public;

-- =====================================================================
-- 1. Shared patient-visibility helpers (used directly by tasks/task_notes/
--    task_link_events, and indirectly — via can_view_patient/can_write_patient
--    — by every paperwork_* / storage policy from 0017-0023). Redefining
--    these two functions alone fixes every downstream paperwork policy
--    without touching those files at all.
-- =====================================================================
create or replace function public.can_view_patient(p_patient_id uuid)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.patients p
    where p.id = p_patient_id
      and (
        public.has_any_role(array['OFFICE'])
        or p.assigned_rep_id = auth.uid()
      )
  );
$$;

create or replace function public.can_write_patient(p_patient_id uuid)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.patients p
    where p.id = p_patient_id
      and (
        public.has_any_role(array['OFFICE'])
        or p.assigned_rep_id = auth.uid()
      )
  );
$$;

-- =====================================================================
-- 2. Task approval gate — the ATP credential requirement is gone, so there
--    is nothing left to gate. Keep only the completion-metadata stamping.
-- =====================================================================
drop trigger if exists tasks_approval_gate on public.tasks;
drop function if exists public.enforce_task_approval_gate();

create or replace function public.stamp_task_completion()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status in ('APPROVED','DONE_PENDING_REVIEW')
     and (old.status is distinct from new.status) then
    new.completed_at := now();
    new.completed_by := auth.uid();
  end if;
  return new;
end;
$$;

create trigger tasks_completion_stamp
  before update on public.tasks
  for each row execute function public.stamp_task_completion();

-- =====================================================================
-- 3. Notifications — drop the rep<->ATP "counterparty" restriction.
--    Recipient must now simply be the assigned rep or an active OFFICE user.
-- =====================================================================
create or replace function public.insert_task_notification(
  p_recipient_id uuid,
  p_task_id uuid,
  p_patient_id uuid,
  p_type text,
  p_task_label text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if not public.current_user_active() then
    raise exception 'Account is inactive.' using errcode = '42501';
  end if;

  if p_recipient_id is null or p_recipient_id = actor then
    return;
  end if;

  if p_type not in (
    'TASK_STARTED',
    'TASK_LINK_ADDED',
    'TASK_SENT_FOR_SIGNATURE',
    'TASK_SUBMITTED_FOR_REVIEW',
    'TASK_APPROVED',
    'TASK_NOTE_ADDED'
  ) then
    raise exception 'Invalid notification type.' using errcode = '22023';
  end if;

  -- Actor must be allowed to work this patient.
  if not public.can_write_patient(p_patient_id) then
    raise exception 'Not allowed to notify on this patient.' using errcode = '42501';
  end if;

  -- Recipient must be the assigned rep on this case, or an active OFFICE user.
  if not exists (
    select 1
      from public.patients p
     where p.id = p_patient_id
       and p.assigned_rep_id = p_recipient_id
  ) and not exists (
    select 1
      from public.app_users u
     where u.id = p_recipient_id
       and u.active = true
       and 'OFFICE' = any(u.roles)
  ) then
    return;
  end if;

  insert into public.notifications (
    recipient_id,
    actor_id,
    task_id,
    patient_id,
    type,
    task_label
  )
  values (
    p_recipient_id,
    actor,
    p_task_id,
    p_patient_id,
    p_type,
    nullif(btrim(p_task_label), '')
  );
end;
$$;

-- =====================================================================
-- 4. RLS — app_users, payers, task_templates
-- =====================================================================
drop policy if exists app_users_select on public.app_users;
create policy app_users_select on public.app_users
  for select to authenticated
  using (
    id = auth.uid()
    or (
      public.current_user_active()
      and (
        active = true
        or public.has_any_role(array['OFFICE'])
      )
    )
  );

drop policy if exists payers_select on public.payers;
create policy payers_select on public.payers
  for select to authenticated
  using (public.current_user_active());

drop policy if exists payers_boss_write on public.payers;
create policy payers_office_write on public.payers
  for all to authenticated
  using (public.current_user_active() and public.has_any_role(array['OFFICE']))
  with check (public.current_user_active() and public.has_any_role(array['OFFICE']));

drop policy if exists task_templates_select on public.task_templates;
create policy task_templates_select on public.task_templates
  for select to authenticated
  using (public.current_user_active());

drop policy if exists task_templates_admin_write on public.task_templates;
create policy task_templates_office_write on public.task_templates
  for all to authenticated
  using (public.current_user_active() and public.has_any_role(array['OFFICE']))
  with check (public.current_user_active() and public.has_any_role(array['OFFICE']));

-- =====================================================================
-- 5. RLS — patients (inline predicate; can_view_patient/can_write_patient
--    take a patient id and would be circular to call from patients' own
--    policies, so this stays direct).
-- =====================================================================
drop policy if exists patients_visible on public.patients;
create policy patients_visible on public.patients
  for select to authenticated
  using (
    public.current_user_active()
    and (
      public.has_any_role(array['OFFICE'])
      or assigned_rep_id = auth.uid()
    )
  );

drop policy if exists patients_writable on public.patients;
create policy patients_writable on public.patients
  for all to authenticated
  using (
    public.current_user_active()
    and (
      public.has_any_role(array['OFFICE'])
      or assigned_rep_id = auth.uid()
    )
  )
  with check (
    public.current_user_active()
    and (
      public.has_any_role(array['OFFICE'])
      or assigned_rep_id = auth.uid()
    )
  );

-- =====================================================================
-- 6. RLS — tasks, task_link_events, task_notes (now via the shared helpers)
-- =====================================================================
drop policy if exists tasks_visible on public.tasks;
create policy tasks_visible on public.tasks
  for select to authenticated
  using (public.current_user_active() and public.can_view_patient(patient_id));

drop policy if exists tasks_writable on public.tasks;
create policy tasks_writable on public.tasks
  for all to authenticated
  using (public.current_user_active() and public.can_write_patient(patient_id))
  with check (public.current_user_active() and public.can_write_patient(patient_id));

drop policy if exists task_link_events_visible on public.task_link_events;
create policy task_link_events_visible on public.task_link_events
  for select to authenticated
  using (
    exists (
      select 1 from public.tasks t
      where t.id = task_link_events.task_id
        and public.can_view_patient(t.patient_id)
    )
  );

drop policy if exists task_link_events_insert on public.task_link_events;
create policy task_link_events_insert on public.task_link_events
  for insert to authenticated
  with check (
    exists (
      select 1 from public.tasks t
      where t.id = task_link_events.task_id
        and public.can_write_patient(t.patient_id)
    )
  );

drop policy if exists task_notes_visible on public.task_notes;
create policy task_notes_visible on public.task_notes
  for select to authenticated
  using (
    exists (
      select 1 from public.tasks t
      where t.id = task_notes.task_id
        and public.can_view_patient(t.patient_id)
    )
  );

drop policy if exists task_notes_insert on public.task_notes;
create policy task_notes_insert on public.task_notes
  for insert to authenticated
  with check (
    exists (
      select 1 from public.tasks t
      where t.id = task_notes.task_id
        and public.can_write_patient(t.patient_id)
    )
  );

-- =====================================================================
-- 7. Drop the now-unused reports_to_me() helper and manager/ATP columns.
-- =====================================================================
drop function if exists public.reports_to_me(uuid);

alter table public.app_users drop column if exists manager_id;
alter table public.app_users drop column if exists supervising_atp_id;

alter table public.patients drop column if exists assigned_atp_id;

alter table public.task_templates drop column if exists requires_atp_review;
alter table public.tasks drop column if exists requires_atp_review;

-- =====================================================================
-- 8. Constraints — roles and responsible_role no longer include ATP;
--    responsible_role gains OFFICE (billing/insurance-facing checklist steps).
-- =====================================================================
alter table public.app_users
  drop constraint if exists app_users_roles_valid,
  add constraint app_users_roles_valid
  check (roles <@ array['REP','OFFICE']::text[]);

alter table public.task_templates
  drop constraint if exists task_templates_responsible_role_check,
  add constraint task_templates_responsible_role_check
  check (responsible_role in ('DOCTOR','PT','REP','FRONT_DESK','OFFICE'));

alter table public.tasks
  drop constraint if exists tasks_responsible_role_check,
  add constraint tasks_responsible_role_check
  check (responsible_role in ('DOCTOR','PT','REP','FRONT_DESK','OFFICE'));

-- =====================================================================
-- 9. update_app_user() — drop manager_id/supervising_atp_id params, OFFICE-only.
-- =====================================================================
drop function if exists public.update_app_user(uuid, text[], uuid, uuid, boolean, text, text);

create or replace function public.update_app_user(
  p_user_id uuid,
  p_roles text[] default null,
  p_active boolean default null,
  p_location text default null,
  p_full_name text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  target_roles text[];
  next_roles text[];
begin
  if actor is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if not public.current_user_active() then
    raise exception 'Account is inactive.' using errcode = '42501';
  end if;

  if not public.has_any_role(array['OFFICE']) then
    raise exception 'Not allowed to update this user.' using errcode = '42501';
  end if;

  select roles into target_roles
    from public.app_users
   where id = p_user_id;

  if target_roles is null then
    raise exception 'User not found.' using errcode = 'P0002';
  end if;

  next_roles := coalesce(p_roles, target_roles);
  if not (next_roles <@ array['REP','OFFICE']::text[]) then
    raise exception 'Invalid role.' using errcode = '23514';
  end if;

  update public.app_users
     set roles = next_roles,
         active = coalesce(p_active, active),
         location = coalesce(p_location, location),
         full_name = coalesce(p_full_name, full_name)
   where id = p_user_id;
end;
$$;

grant execute on function public.update_app_user(uuid, text[], boolean, text, text)
  to authenticated;

-- =====================================================================
-- 10. create_patient_with_tasks() — no ATP assignment step at all.
-- =====================================================================
drop function if exists public.create_patient_with_tasks(text, text, date, text, uuid, uuid, uuid, int);

create or replace function public.create_patient_with_tasks(
  p_first_name text,
  p_last_name text,
  p_birth_date date,
  p_referral_source text,
  p_payer_id uuid,
  p_assigned_rep_id uuid,
  p_default_due_days int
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
    status
  )
  values (
    btrim(p_first_name),
    btrim(p_last_name),
    p_birth_date,
    nullif(btrim(p_referral_source), ''),
    p_payer_id,
    p_assigned_rep_id,
    'ACTIVE'
  )
  returning id into patient_id;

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

  return patient_id;
end;
$$;

grant execute on function public.create_patient_with_tasks(
  text, text, date, text, uuid, uuid, int
) to authenticated;
