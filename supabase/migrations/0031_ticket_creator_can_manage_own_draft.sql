-- Small, explicitly requested loosening: a rep who creates a ticket for a
-- patient that isn't theirs (covering someone else's delivery) can still
-- come back and manage that ticket later (sign a draft, fix a typo) even
-- though they're not the assigned rep. Ongoing management by the assigned
-- rep/office is unchanged — this just adds "or I created it" as another way in.
set search_path = public;

drop policy if exists delivery_tickets_update on public.delivery_tickets;
create policy delivery_tickets_update on public.delivery_tickets
  for update to authenticated
  using (
    public.current_user_active()
    and (public.can_write_patient(patient_id) or created_by = auth.uid())
  )
  with check (
    public.current_user_active()
    and (public.can_write_patient(patient_id) or created_by = auth.uid())
  );
