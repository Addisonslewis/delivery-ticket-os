-- Support for the redesigned dashboard ticket board:
--   - submitted_at: a real "Submitted" column (was only inferable from status)
--   - FOLLOWED_UP event type: follow-up notes ride the existing append-only
--     delivery_ticket_events log, so a ticket keeps a full follow-up
--     history, not just the latest note.
--   - Self-Pay / Unknown payer: an honest alternative to a required field
--     with no real answer yet, instead of reps entering a real payer as a
--     placeholder (which would look like confirmed data and could cause a
--     real billing error later).
set search_path = public;

alter table public.delivery_tickets
  add column if not exists submitted_at timestamptz;

alter table public.delivery_ticket_events
  drop constraint if exists delivery_ticket_events_event_type_check,
  add constraint delivery_ticket_events_event_type_check
  check (event_type in
    ('CREATED','EDITED','SIGNED','PREPPED','SUBMITTED','RESOLVED','EMAILED','PRINTED','FOLLOWED_UP'));

insert into public.payer_types (code, display_name, sort_order) values
  ('SELF_PAY', 'Self-Pay / Unknown', 4)
on conflict (code) do update
  set display_name = excluded.display_name,
      sort_order = excluded.sort_order;

insert into public.payers (name, type)
select 'Self-Pay / Unknown', 'SELF_PAY'
where not exists (select 1 from public.payers where type = 'SELF_PAY');
