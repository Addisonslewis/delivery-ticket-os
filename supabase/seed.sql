-- ============================================================
-- Synthetic seed data for the bracing-company delivery ticket tracker.
--
-- This file is for LOCAL DEV / DEMO ONLY. It uses entirely made-up
-- patients on the reserved .example TLD. Never load this in production.
--
-- It does the following:
--   1. Creates 4 demo auth users with email/password (handy for local dev).
--      Passwords are all `password123`.
--   2. The on_auth_user_created trigger seeds matching app_users rows
--      (defaulted to REP, inactive). We then UPDATE them with the right
--      roles and active=true.
--   3. Seeds payers + a starter billing-focused task checklist (STRAWMAN —
--      would need review by a real client before real patients are
--      entered; the real brace-fulfillment + insurance-billing steps
--      would need to be confirmed against actual business process).
--   4. Seeds 6 fake patients with tasks instantiated in varied states.
-- ============================================================

set search_path = public, extensions;

-- ------------------------------------------------------------
-- 1. Auth users (LOCAL DEV ONLY — password auth)
-- ------------------------------------------------------------
-- Fixed UUIDs so we can wire foreign keys deterministically below.
--   00000000-0000-0000-0000-000000000001  Dana  (OFFICE)
--   00000000-0000-0000-0000-000000000002  Sam   (OFFICE)
--   00000000-0000-0000-0000-000000000003  Tara  (REP)
--   00000000-0000-0000-0000-000000000004  Jack  (REP)

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, confirmation_token, recovery_token,
  email_change_token_new, email_change
)
values
  (
    '00000000-0000-0000-0000-000000000001',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated',
    'dana@healthtech.example',
    extensions.crypt('password123', extensions.gen_salt('bf')),
    now(),
    jsonb_build_object('provider','email','providers',array['email']),
    jsonb_build_object('full_name','Dana Office'),
    now(), now(), '', '', '', ''
  ),
  (
    '00000000-0000-0000-0000-000000000002',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated',
    'sam@healthtech.example',
    extensions.crypt('password123', extensions.gen_salt('bf')),
    now(),
    jsonb_build_object('provider','email','providers',array['email']),
    jsonb_build_object('full_name','Sam Office'),
    now(), now(), '', '', '', ''
  ),
  (
    '00000000-0000-0000-0000-000000000003',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated',
    'tara@healthtech.example',
    extensions.crypt('password123', extensions.gen_salt('bf')),
    now(),
    jsonb_build_object('provider','email','providers',array['email']),
    jsonb_build_object('full_name','Tara Rep'),
    now(), now(), '', '', '', ''
  ),
  (
    '00000000-0000-0000-0000-000000000004',
    '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated',
    'jack@healthtech.example',
    extensions.crypt('password123', extensions.gen_salt('bf')),
    now(),
    jsonb_build_object('provider','email','providers',array['email']),
    jsonb_build_object('full_name','Jack Rep'),
    now(), now(), '', '', '', ''
  )
on conflict (id) do nothing;

-- Identity rows for the email provider so password sign-in works
insert into auth.identities (
  id, user_id, identity_data, provider, provider_id,
  last_sign_in_at, created_at, updated_at
)
select
  gen_random_uuid(),
  u.id,
  jsonb_build_object('sub', u.id::text, 'email', u.email),
  'email',
  u.id::text,
  now(), now(), now()
from auth.users u
where u.id in (
  '00000000-0000-0000-0000-000000000001',
  '00000000-0000-0000-0000-000000000002',
  '00000000-0000-0000-0000-000000000003',
  '00000000-0000-0000-0000-000000000004'
)
on conflict do nothing;

-- ------------------------------------------------------------
-- 2. Promote app_users rows the trigger just made
-- ------------------------------------------------------------
update public.app_users set
  full_name = 'Dana Office',
  roles = array['OFFICE'],
  location = 'HQ',
  active = true
where id = '00000000-0000-0000-0000-000000000001';

update public.app_users set
  full_name = 'Sam Office',
  roles = array['OFFICE'],
  location = 'HQ',
  active = true
where id = '00000000-0000-0000-0000-000000000002';

update public.app_users set
  full_name = 'Tara Rep',
  roles = array['REP'],
  location = 'Reno',
  active = true
where id = '00000000-0000-0000-0000-000000000003';

update public.app_users set
  full_name = 'Jack Rep',
  roles = array['REP'],
  location = 'Las Vegas',
  active = true
where id = '00000000-0000-0000-0000-000000000004';

-- ------------------------------------------------------------
-- 3. Payers
-- ------------------------------------------------------------
insert into public.payers (id, name, type) values
  ('10000000-0000-0000-0000-000000000001', 'Medicare',         'MEDICARE'),
  ('10000000-0000-0000-0000-000000000002', 'Nevada Medicaid',  'MEDICAID'),
  ('10000000-0000-0000-0000-000000000003', 'Anthem BCBS',      'COMMERCIAL')
on conflict (id) do nothing;

-- ------------------------------------------------------------
-- 4. Task templates — only the PRE-ticket steps live here now. Everything
--    from "delivery ticket drafted" onward is tracked on the ticket itself
--    (delivery_tickets.status), not as generic task rows — see migration
--    0028. STRAWMAN — would need review against a real client's process.
-- ------------------------------------------------------------
insert into public.task_templates
  (payer_type, label, responsible_role, required, default_order)
select payer_type, label, responsible_role, true, default_order
from (values
  ('Insurance eligibility / benefits verification', 'OFFICE', 1),
  ('Physician order / prescription for brace',       'DOCTOR', 2)
) as steps(label, responsible_role, default_order)
cross join (values ('MEDICARE'), ('MEDICAID'), ('COMMERCIAL')) as pt(payer_type);

-- ------------------------------------------------------------
-- 5. Patients
-- ------------------------------------------------------------
insert into public.patients
  (id, birth_date, first_name, last_name, payer_id, referral_source,
   assigned_rep_id, status, email, phone, address, city, state, zip, account_number)
values
  ('20000000-0000-0000-0000-000000000001', '1948-03-12', 'Alice',  'Anderson',
    '10000000-0000-0000-0000-000000000002', 'Dr. Smith clinic',
    '00000000-0000-0000-0000-000000000003', 'ACTIVE',
    'alice.anderson@mail.example', '(775) 555-0101', '14 Larkspur Ln', 'Reno', 'NV', '89501', 'MC-100001'),
  ('20000000-0000-0000-0000-000000000002', '1955-07-22', 'Bob',    'Baker',
    '10000000-0000-0000-0000-000000000002', 'Hospital referral',
    '00000000-0000-0000-0000-000000000004', 'ACTIVE',
    'bob.baker@mail.example', '(702) 555-0102', '228 Desert Rd', 'Las Vegas', 'NV', '89101', 'MC-100002'),
  ('20000000-0000-0000-0000-000000000003', '1962-11-03', 'Carol',  'Carter',
    '10000000-0000-0000-0000-000000000001', 'Self-referred',
    '00000000-0000-0000-0000-000000000003', 'ACTIVE',
    'carol.carter@mail.example', '(775) 555-0103', '77 Sierra Ave', 'Reno', 'NV', '89502', 'MC-100003'),
  ('20000000-0000-0000-0000-000000000004', '1970-01-18', 'David',  'Diaz',
    '10000000-0000-0000-0000-000000000003', 'PT clinic',
    '00000000-0000-0000-0000-000000000004', 'ACTIVE',
    'david.diaz@mail.example', '(702) 555-0104', '900 Paradise Rd', 'Las Vegas', 'NV', '89109', 'MC-100004'),
  ('20000000-0000-0000-0000-000000000005', '1943-09-30', 'Erin',   'Edwards',
    '10000000-0000-0000-0000-000000000002', 'Word of mouth',
    '00000000-0000-0000-0000-000000000003', 'APPROVED',
    'erin.edwards@mail.example', '(775) 555-0105', '5 Mill St', 'Reno', 'NV', '89503', 'MC-100005'),
  ('20000000-0000-0000-0000-000000000006', '1958-04-14', 'Frank',  'Foster',
    '10000000-0000-0000-0000-000000000002', 'Hospital referral',
    '00000000-0000-0000-0000-000000000004', 'ACTIVE',
    'frank.foster@mail.example', '(702) 555-0106', '61 Charleston Blvd', 'Las Vegas', 'NV', '89104', 'MC-100006')
on conflict (id) do nothing;

-- ------------------------------------------------------------
-- 6. Instantiate the (now 2-step) pre-ticket checklist for each patient.
-- ------------------------------------------------------------
insert into public.tasks
  (patient_id, template_id, label, responsible_role,
   required, order_index, status, due_date, created_at)
select
  p.id,
  t.id,
  t.label,
  t.responsible_role,
  t.required,
  t.default_order,
  'NOT_STARTED',
  (p.created_at::date + 14),
  now()
from public.patients p
join public.payers pa on pa.id = p.payer_id
join public.task_templates t on t.payer_type = pa.type;

-- Vary the states so the dashboard looks alive.
update public.tasks set status='APPROVED'
  where patient_id in (
    '20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002',
    '20000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000005'
  );
update public.tasks set status='IN_PROGRESS'
  where patient_id='20000000-0000-0000-0000-000000000003' and order_index = 1;
update public.tasks set priority = 5, due_date = current_date + 3
  where patient_id='20000000-0000-0000-0000-000000000006' and order_index = 2;

-- ------------------------------------------------------------
-- 7. Delivery tickets — vary status so every stage of the
--    Drafted -> Signed -> Prepped for insurance -> Submitted -> Resolved
--    lifecycle has an example. Carol and Frank have none yet (still on the
--    pre-ticket checklist).
-- ------------------------------------------------------------

-- Alice: drafted, not yet signed, overdue.
insert into public.delivery_tickets
  (id, patient_id, status, delivery_date, delivery_method, created_by, created_at, extra_fields, field_schema)
values (
  '30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001',
  'DRAFT', current_date - 2, 'IN_PERSON', '00000000-0000-0000-0000-000000000003', now() - interval '2 days',
  jsonb_build_object('ordering_physician', 'Dr. A. Kessler, DPM'),
  (select coalesce(jsonb_agg(jsonb_build_object(
    'label', label, 'field_key', field_key, 'field_type', field_type,
    'options', options, 'required', required
  ) order by order_index), '[]'::jsonb)
  from public.delivery_ticket_field_defs where active)
);
insert into public.delivery_ticket_items (ticket_id, hcpcs_code, description, qty, serial_lot_number, new_or_rental, order_index)
values ('30000000-0000-0000-0000-000000000001', 'L1833', 'Knee brace, semi-rigid, hinged, custom-fitted', 1, 'SN-482913', 'NEW', 1);
insert into public.delivery_ticket_events (ticket_id, actor_id, event_type)
values ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003', 'CREATED');

-- Bob: signed, office still prepping for insurance.
insert into public.delivery_tickets
  (id, patient_id, status, delivery_date, delivery_method,
   patient_signature_name, patient_signature_relationship, patient_acknowledged, patient_signed_at,
   delivered_by_name, delivered_by_at,
   created_by, created_at, extra_fields, field_schema)
values (
  '30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002',
  'SIGNED', current_date - 1, 'IN_PERSON',
  'Bob Baker', 'Self', true, now() - interval '1 day',
  'Jack Rep', now() - interval '1 day',
  '00000000-0000-0000-0000-000000000004', now() - interval '1 day',
  jsonb_build_object('ordering_physician', 'Dr. R. Nguyen, MD'),
  (select coalesce(jsonb_agg(jsonb_build_object(
    'label', label, 'field_key', field_key, 'field_type', field_type,
    'options', options, 'required', required
  ) order by order_index), '[]'::jsonb)
  from public.delivery_ticket_field_defs where active)
);
insert into public.delivery_ticket_items (ticket_id, hcpcs_code, description, qty, serial_lot_number, new_or_rental, order_index)
values ('30000000-0000-0000-0000-000000000002', 'L3908', 'Wrist splint, wraparound, custom-fitted', 1, 'SN-118820', 'NEW', 1);
insert into public.delivery_ticket_events (ticket_id, actor_id, event_type)
values
  ('30000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000004', 'CREATED'),
  ('30000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000004', 'SIGNED');

-- David: submitted to insurance, one follow-up logged so far, no response yet.
insert into public.delivery_tickets
  (id, patient_id, status, delivery_date, delivery_method,
   patient_signature_name, patient_signature_relationship, patient_acknowledged, patient_signed_at,
   delivered_by_name, delivered_by_at, submitted_at,
   created_by, created_at, updated_by, extra_fields, field_schema)
values (
  '30000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000004',
  'SUBMITTED', current_date - 6, 'SHIPPED',
  'David Diaz', 'Self', true, now() - interval '6 days',
  'Jack Rep', now() - interval '6 days', now() - interval '5 days',
  '00000000-0000-0000-0000-000000000004', now() - interval '6 days', '00000000-0000-0000-0000-000000000001',
  jsonb_build_object('ordering_physician', 'Dr. L. Park, DPM', 'diagnosis_icd10', 'S83.511A', 'policy_auth_number', 'AUTH-55214-B'),
  (select coalesce(jsonb_agg(jsonb_build_object(
    'label', label, 'field_key', field_key, 'field_type', field_type,
    'options', options, 'required', required
  ) order by order_index), '[]'::jsonb)
  from public.delivery_ticket_field_defs where active)
);
update public.delivery_tickets set tracking_number = '1Z999AA10123456784' where id = '30000000-0000-0000-0000-000000000003';
insert into public.delivery_ticket_items (ticket_id, hcpcs_code, description, qty, serial_lot_number, new_or_rental, order_index)
values ('30000000-0000-0000-0000-000000000003', 'L0631', 'Lumbar-sacral orthosis, sagittal control', 1, 'SN-991002', 'NEW', 1);
insert into public.delivery_ticket_events (ticket_id, actor_id, event_type, detail, created_at)
values
  ('30000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000004', 'CREATED', null, now() - interval '6 days'),
  ('30000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000004', 'SIGNED', null, now() - interval '6 days'),
  ('30000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000001', 'PREPPED', null, now() - interval '5 days'),
  ('30000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000001', 'SUBMITTED', null, now() - interval '5 days'),
  ('30000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000001', 'FOLLOWED_UP',
    jsonb_build_object('note', 'Called Anthem BCBS, said still in review, check back next week'), now() - interval '2 days');

-- George: DIRECT intake (met in the field, no prior auth), signed on delivery.
insert into public.patients
  (id, birth_date, first_name, last_name, payer_id, referral_source,
   assigned_rep_id, status, intake_type, email, phone, address, city, state, zip, account_number)
values
  ('20000000-0000-0000-0000-000000000007', '1980-05-14', 'George', 'Hendricks',
    '10000000-0000-0000-0000-000000000002', 'Met at hospital discharge',
    '00000000-0000-0000-0000-000000000003', 'ACTIVE', 'DIRECT',
    'george.h@mail.example', '(702) 555-0199', '12 Cactus Way', 'Las Vegas', 'NV', '89108', 'MC-100007')
on conflict (id) do nothing;

insert into public.delivery_tickets
  (id, patient_id, status, delivery_date, delivery_method,
   patient_signature_name, patient_signature_relationship, patient_acknowledged, patient_signed_at,
   delivered_by_name, delivered_by_at,
   created_by, created_at, extra_fields, field_schema)
values (
  '30000000-0000-0000-0000-000000000005', '20000000-0000-0000-0000-000000000007',
  'SIGNED', current_date - 1, 'IN_PERSON',
  'George Hendricks', 'Self', true, now() - interval '1 day',
  'Tara Rep', now() - interval '1 day',
  '00000000-0000-0000-0000-000000000003', now() - interval '1 day',
  jsonb_build_object('ordering_physician', 'Dr. M. Ortiz, DPM', 'diagnosis_icd10', 'S82.001A'),
  (select coalesce(jsonb_agg(jsonb_build_object(
    'label', label, 'field_key', field_key, 'field_type', field_type,
    'options', options, 'required', required
  ) order by order_index), '[]'::jsonb)
  from public.delivery_ticket_field_defs where active)
);
insert into public.delivery_ticket_items (ticket_id, hcpcs_code, description, qty, serial_lot_number, new_or_rental, order_index)
values ('30000000-0000-0000-0000-000000000005', 'L1836', 'Knee brace, rigid, without joints', 1, 'SN-882910', 'NEW', 1);
insert into public.delivery_ticket_events (ticket_id, actor_id, event_type)
values
  ('30000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000003', 'CREATED'),
  ('30000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000003', 'SIGNED');

-- Erin: fully resolved, paid.
insert into public.delivery_tickets
  (id, patient_id, status, delivery_date, delivery_method,
   patient_signature_name, patient_signature_relationship, patient_acknowledged, patient_signed_at,
   delivered_by_name, delivered_by_at,
   resolution_outcome, resolved_at, resolved_by,
   created_by, created_at, updated_by, extra_fields, field_schema)
values (
  '30000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000005',
  'RESOLVED', current_date - 14, 'IN_PERSON',
  'Erin Edwards', 'Self', true, now() - interval '14 days',
  'Tara Rep', now() - interval '14 days',
  'PAID', now() - interval '2 days', '00000000-0000-0000-0000-000000000002',
  '00000000-0000-0000-0000-000000000003', now() - interval '14 days', '00000000-0000-0000-0000-000000000002',
  jsonb_build_object('ordering_physician', 'Dr. A. Kessler, DPM', 'diagnosis_icd10', 'M25.561', 'policy_auth_number', 'AUTH-40011-A'),
  (select coalesce(jsonb_agg(jsonb_build_object(
    'label', label, 'field_key', field_key, 'field_type', field_type,
    'options', options, 'required', required
  ) order by order_index), '[]'::jsonb)
  from public.delivery_ticket_field_defs where active)
);
insert into public.delivery_ticket_items (ticket_id, hcpcs_code, description, qty, serial_lot_number, new_or_rental, order_index)
values ('30000000-0000-0000-0000-000000000004', 'L1836', 'Knee brace, rigid, without joints', 1, 'SN-773301', 'NEW', 1);
insert into public.delivery_ticket_events (ticket_id, actor_id, event_type)
values
  ('30000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000003', 'CREATED'),
  ('30000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000003', 'SIGNED'),
  ('30000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000002', 'PREPPED'),
  ('30000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000002', 'SUBMITTED'),
  ('30000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000002', 'RESOLVED');
