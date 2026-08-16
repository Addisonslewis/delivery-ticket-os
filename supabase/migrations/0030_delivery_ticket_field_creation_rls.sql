-- Fix a real gap found via live testing: the field-flow explicitly wants
-- "a rep can meet whoever's in front of them and record the delivery," but
-- delivery_tickets' write policy required being the patient's assigned rep
-- — which blocks exactly that scenario (a different rep covering, or the
-- duplicate-check search finding someone else's patient).
--
-- Split policy, not a blanket loosening:
--   CREATE a ticket (+ its items/events) — any active user, for any patient.
--     Whoever is physically present to witness the delivery is who creates
--     the record; that isn't necessarily the patient's assigned rep.
--   MANAGE a ticket afterward (edit, prep, submit, resolve) — unchanged,
--     still restricted to the assigned rep or OFFICE (can_write_patient).
--   SEE a ticket — the normal assigned-rep/office visibility, PLUS whoever
--     created it (so the field rep can see their own work even if the
--     patient isn't theirs).
set search_path = public;

-- Was the current user the one who created this ticket?
create or replace function public.created_delivery_ticket(p_ticket_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.delivery_tickets t
    where t.id = p_ticket_id and t.created_by = auth.uid()
  );
$$;

grant execute on function public.created_delivery_ticket(uuid) to authenticated;

-- =====================================================================
-- delivery_tickets: split the old single "write" (FOR ALL) policy.
-- =====================================================================
drop policy if exists delivery_tickets_select on public.delivery_tickets;
drop policy if exists delivery_tickets_write on public.delivery_tickets;

create policy delivery_tickets_select on public.delivery_tickets
  for select to authenticated
  using (
    public.current_user_active()
    and (public.can_view_patient(patient_id) or created_by = auth.uid())
  );

create policy delivery_tickets_insert on public.delivery_tickets
  for insert to authenticated
  with check (public.current_user_active());

create policy delivery_tickets_update on public.delivery_tickets
  for update to authenticated
  using (public.current_user_active() and public.can_write_patient(patient_id))
  with check (public.current_user_active() and public.can_write_patient(patient_id));

-- =====================================================================
-- delivery_ticket_items: same split, keyed off the parent ticket.
-- =====================================================================
drop policy if exists delivery_ticket_items_select on public.delivery_ticket_items;
drop policy if exists delivery_ticket_items_write on public.delivery_ticket_items;

create policy delivery_ticket_items_select on public.delivery_ticket_items
  for select to authenticated
  using (
    exists (
      select 1 from public.delivery_tickets t
      where t.id = delivery_ticket_items.ticket_id
        and (public.can_view_patient(t.patient_id) or t.created_by = auth.uid())
    )
  );

create policy delivery_ticket_items_insert on public.delivery_ticket_items
  for insert to authenticated
  with check (
    exists (
      select 1 from public.delivery_tickets t
      where t.id = delivery_ticket_items.ticket_id
        and (public.can_write_patient(t.patient_id) or t.created_by = auth.uid())
    )
  );

create policy delivery_ticket_items_update on public.delivery_ticket_items
  for update to authenticated
  using (
    exists (
      select 1 from public.delivery_tickets t
      where t.id = delivery_ticket_items.ticket_id
        and (public.can_write_patient(t.patient_id) or t.created_by = auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.delivery_tickets t
      where t.id = delivery_ticket_items.ticket_id
        and (public.can_write_patient(t.patient_id) or t.created_by = auth.uid())
    )
  );

create policy delivery_ticket_items_delete on public.delivery_ticket_items
  for delete to authenticated
  using (
    exists (
      select 1 from public.delivery_tickets t
      where t.id = delivery_ticket_items.ticket_id
        and (public.can_write_patient(t.patient_id) or t.created_by = auth.uid())
    )
  );

-- =====================================================================
-- delivery_ticket_events: select/insert only (append-only), same split.
-- =====================================================================
drop policy if exists delivery_ticket_events_select on public.delivery_ticket_events;
drop policy if exists delivery_ticket_events_insert on public.delivery_ticket_events;

create policy delivery_ticket_events_select on public.delivery_ticket_events
  for select to authenticated
  using (
    exists (
      select 1 from public.delivery_tickets t
      where t.id = delivery_ticket_events.ticket_id
        and (public.can_view_patient(t.patient_id) or t.created_by = auth.uid())
    )
  );

create policy delivery_ticket_events_insert on public.delivery_ticket_events
  for insert to authenticated
  with check (
    exists (
      select 1 from public.delivery_tickets t
      where t.id = delivery_ticket_events.ticket_id
        and (public.can_write_patient(t.patient_id) or t.created_by = auth.uid())
    )
  );

-- =====================================================================
-- patients: the redirect after creating a field-flow ticket lands on the
-- patient's own page (to print/show the ticket), and the print view reads
-- patient demographics directly (name/DOB/address aren't duplicated onto
-- the ticket). Without this, a rep who just successfully created a ticket
-- for someone else's existing patient would immediately hit a 404 on their
-- own confirmation page. Read-only: this does NOT touch patients_writable,
-- so a non-assigned creator can view but never edit or delete the patient.
-- Additive policy — Postgres OR's multiple permissive policies together,
-- so this doesn't replace patients_visible, just extends it.
-- =====================================================================
create policy patients_visible_via_created_ticket on public.patients
  for select to authenticated
  using (
    public.current_user_active()
    and exists (
      select 1 from public.delivery_tickets dt
      where dt.patient_id = patients.id and dt.created_by = auth.uid()
    )
  );
