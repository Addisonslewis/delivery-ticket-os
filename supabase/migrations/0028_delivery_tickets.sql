-- Delivery Ticket Maker.
--
-- Core structured fields (patient info pulled live from patients, items,
-- delivery method, signature, status) drive actual behavior and are real
-- columns. "Extra" fields (ordering physician, diagnosis, policy/auth#, and
-- anything the client adds later when the real template arrives) are
-- admin-configurable via delivery_ticket_field_defs and snapshotted onto
-- each ticket at creation — same reasoning as tasks snapshotting
-- task_templates (0001/0005): an admin editing the field list later must
-- not retroactively change a ticket already in progress.
--
-- Tickets are never locked. Office needs full ongoing edit access (fixing
-- typos, adding insurance codes after the patient has already signed) —
-- confirmed explicitly with the client, this is not the original PatientOS
-- FINALIZED-immutability design. Accountability instead comes from
-- delivery_ticket_events, an append-only audit log.
set search_path = public;

-- =====================================================================
-- Admin-configurable extra fields (swap-the-template mechanism).
-- =====================================================================
create table public.delivery_ticket_field_defs (
  id          uuid primary key default gen_random_uuid(),
  label       text not null,
  field_key   text not null unique,
  field_type  text not null check (field_type in ('TEXT','TEXTAREA','DROPDOWN','DATE','NUMBER','CHECKBOX')),
  options     jsonb,          -- for DROPDOWN: ["Standard","Heavy Duty",...]
  required    boolean not null default false,
  order_index int not null,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- =====================================================================
-- The ticket itself.
-- =====================================================================
create sequence if not exists public.delivery_ticket_number_seq start 1;

create table public.delivery_tickets (
  id                uuid primary key default gen_random_uuid(),
  patient_id        uuid not null references public.patients(id) on delete cascade,
  ticket_number     text unique,  -- e.g. DT-2026-0001, stamped by trigger below

  status            text not null default 'DRAFT'
                       check (status in ('DRAFT','SIGNED','PREPPED_FOR_INSURANCE','SUBMITTED','RESOLVED')),

  -- Core delivery fields (structured — drive workflow, not template content).
  delivery_date     date,
  delivery_method   text check (delivery_method in ('IN_PERSON','SHIPPED')),
  tracking_number   text,

  -- Signature: typed name + checkbox acknowledgment, not a drawn signature.
  patient_signature_name         text,
  patient_signature_relationship text,
  patient_acknowledged           boolean not null default false,
  patient_signed_at              timestamptz,
  delivered_by_name              text,
  delivered_by_at                timestamptz,

  -- Resolution requires a real outcome, not a silent close — same principle
  -- as the ER-flag design: a claim getting denied is a financial event.
  resolution_outcome text check (resolution_outcome in ('PAID','DENIED','PARTIAL')),
  resolved_at        timestamptz,
  resolved_by        uuid references public.app_users(id),

  -- Admin-configurable field values + a snapshot of the field defs that
  -- were active at creation time (label/key/type), so a later template
  -- edit doesn't rewrite what this ticket's form looked like when made.
  extra_fields  jsonb not null default '{}'::jsonb,
  field_schema  jsonb not null default '[]'::jsonb,

  pdf_storage_path text,  -- set once a PDF has actually been generated/downloaded

  created_by  uuid not null references public.app_users(id),
  updated_by  uuid references public.app_users(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  -- Resolution requires a real outcome, enforced at the DB level (not just
  -- the app layer) — same "no silent close" principle as the ER-flag design.
  constraint delivery_tickets_resolution_requires_outcome
    check (status <> 'RESOLVED' or resolution_outcome is not null)
);

create index if not exists delivery_tickets_patient_idx on public.delivery_tickets(patient_id, created_at desc);

-- Auto-generate a human-readable ticket number on insert (simple global
-- sequence — format/scheme is expected to change once the real template
-- lands; nothing downstream parses this string, it's just a label).
create or replace function public.stamp_delivery_ticket_number()
returns trigger
language plpgsql
as $$
begin
  if new.ticket_number is null then
    new.ticket_number := 'DT-' || to_char(now(), 'YYYY') || '-' ||
      lpad(nextval('public.delivery_ticket_number_seq')::text, 4, '0');
  end if;
  return new;
end;
$$;

create trigger delivery_tickets_number_stamp
  before insert on public.delivery_tickets
  for each row execute function public.stamp_delivery_ticket_number();

create trigger delivery_tickets_touch
  before update on public.delivery_tickets
  for each row execute function public.touch_updated_at();

-- =====================================================================
-- Line items — multiple per ticket.
-- =====================================================================
create table public.delivery_ticket_items (
  id                uuid primary key default gen_random_uuid(),
  ticket_id         uuid not null references public.delivery_tickets(id) on delete cascade,
  hcpcs_code        text,
  description       text not null,
  qty               int not null default 1,
  serial_lot_number text,
  new_or_rental     text check (new_or_rental in ('NEW','RENTAL')),
  order_index       int not null default 0,
  constraint delivery_ticket_items_description_present check (nullif(btrim(description), '') is not null)
);

create index if not exists delivery_ticket_items_ticket_idx on public.delivery_ticket_items(ticket_id, order_index);

-- =====================================================================
-- Append-only audit trail. No update/delete policy anywhere — permanent.
-- =====================================================================
create table public.delivery_ticket_events (
  id          uuid primary key default gen_random_uuid(),
  ticket_id   uuid not null references public.delivery_tickets(id) on delete cascade,
  actor_id    uuid not null references public.app_users(id),
  event_type  text not null check (event_type in
                ('CREATED','EDITED','SIGNED','PREPPED','SUBMITTED','RESOLVED','EMAILED','PRINTED')),
  detail      jsonb,
  created_at  timestamptz not null default now()
);

create index if not exists delivery_ticket_events_ticket_idx on public.delivery_ticket_events(ticket_id, created_at desc);

-- =====================================================================
-- RLS. Every new table defaults to RLS OFF in Postgres — must be explicit.
-- =====================================================================
alter table public.delivery_ticket_field_defs enable row level security;
alter table public.delivery_tickets           enable row level security;
alter table public.delivery_ticket_items      enable row level security;
alter table public.delivery_ticket_events     enable row level security;

-- Field defs: any active user reads; only OFFICE writes.
create policy delivery_ticket_field_defs_select on public.delivery_ticket_field_defs
  for select to authenticated
  using (public.current_user_active());

create policy delivery_ticket_field_defs_write on public.delivery_ticket_field_defs
  for all to authenticated
  using (public.current_user_active() and public.has_any_role(array['OFFICE']))
  with check (public.current_user_active() and public.has_any_role(array['OFFICE']));

-- Tickets: same visibility as their parent patient.
create policy delivery_tickets_select on public.delivery_tickets
  for select to authenticated
  using (public.current_user_active() and public.can_view_patient(patient_id));

create policy delivery_tickets_write on public.delivery_tickets
  for all to authenticated
  using (public.current_user_active() and public.can_write_patient(patient_id))
  with check (public.current_user_active() and public.can_write_patient(patient_id));

-- Items: inherit from parent ticket's patient.
create policy delivery_ticket_items_select on public.delivery_ticket_items
  for select to authenticated
  using (
    exists (
      select 1 from public.delivery_tickets t
      where t.id = delivery_ticket_items.ticket_id
        and public.can_view_patient(t.patient_id)
    )
  );

create policy delivery_ticket_items_write on public.delivery_ticket_items
  for all to authenticated
  using (
    exists (
      select 1 from public.delivery_tickets t
      where t.id = delivery_ticket_items.ticket_id
        and public.can_write_patient(t.patient_id)
    )
  )
  with check (
    exists (
      select 1 from public.delivery_tickets t
      where t.id = delivery_ticket_items.ticket_id
        and public.can_write_patient(t.patient_id)
    )
  );

-- Events: readable by anyone who can see the ticket; insert-only, no
-- update/delete policy at all — that's what makes it append-only.
create policy delivery_ticket_events_select on public.delivery_ticket_events
  for select to authenticated
  using (
    exists (
      select 1 from public.delivery_tickets t
      where t.id = delivery_ticket_events.ticket_id
        and public.can_view_patient(t.patient_id)
    )
  );

create policy delivery_ticket_events_insert on public.delivery_ticket_events
  for insert to authenticated
  with check (
    exists (
      select 1 from public.delivery_tickets t
      where t.id = delivery_ticket_events.ticket_id
        and public.can_write_patient(t.patient_id)
    )
  );

-- =====================================================================
-- Seed the admin-configurable field defs from the reference mockup
-- (the reference mockup PDF). These are just starting data —
-- OFFICE can add/edit/reorder/remove via the admin UI at any time.
-- =====================================================================
insert into public.delivery_ticket_field_defs (label, field_key, field_type, required, order_index)
values
  ('Ordering physician', 'ordering_physician', 'TEXT', true, 1),
  ('Diagnosis (ICD-10)', 'diagnosis_icd10', 'TEXT', false, 2),
  ('Policy / Auth #', 'policy_auth_number', 'TEXT', false, 3)
on conflict (field_key) do nothing;
