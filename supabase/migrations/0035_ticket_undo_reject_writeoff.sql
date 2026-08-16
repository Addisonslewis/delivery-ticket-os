-- Three small workflow additions to the delivery ticket status flow:
--
-- 1. REJECTED status: insurance kicked a SUBMITTED claim back for a redo /
--    more info. Reachable only from SUBMITTED; resubmitting just re-runs
--    the existing SUBMITTED transition (no new status needed for that).
-- 2. WRITTEN_OFF resolution outcome: closes a ticket with no payment
--    (self-pay patient never billed, or office gives up chasing a claim).
--    Sits alongside PAID/DENIED/PARTIAL as a fourth real outcome — still
--    requires an explicit choice, never a silent close.
-- 3. REVERTED event type: powers an "Undo" button on the ticket status
--    flow so a stray click doesn't require reconstructing history by hand.
set search_path = public;

alter table public.delivery_tickets
  drop constraint if exists delivery_tickets_status_check;
alter table public.delivery_tickets
  add constraint delivery_tickets_status_check
  check (status in ('DRAFT','SIGNED','PREPPED_FOR_INSURANCE','SUBMITTED','REJECTED','RESOLVED'));

alter table public.delivery_tickets
  drop constraint if exists delivery_tickets_resolution_outcome_check;
alter table public.delivery_tickets
  add constraint delivery_tickets_resolution_outcome_check
  check (resolution_outcome in ('PAID','DENIED','PARTIAL','WRITTEN_OFF'));

alter table public.delivery_ticket_events
  drop constraint if exists delivery_ticket_events_event_type_check;
alter table public.delivery_ticket_events
  add constraint delivery_ticket_events_event_type_check
  check (event_type in
    ('CREATED','EDITED','SIGNED','PREPPED','SUBMITTED','RESOLVED','EMAILED','PRINTED','FOLLOWED_UP','REJECTED','REVERTED'));
