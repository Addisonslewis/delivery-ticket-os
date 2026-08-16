-- Patient contact/address info — needed for the delivery ticket (patient
-- section shows address/phone) and to email a signed ticket to the patient.
-- None of this existed before; the tracker only ever needed name + DOB.
set search_path = public;

alter table public.patients
  add column if not exists email text,
  add column if not exists phone text,
  add column if not exists address text,
  add column if not exists city text,
  add column if not exists state text,
  add column if not exists zip text,
  -- "Patient ID / Acct #" on the delivery ticket — distinct from our internal
  -- uuid, optional external/legacy account number. Mirrors the old
  -- `external_code` column (dropped in 0015) under a clearer name.
  add column if not exists account_number text;

create unique index if not exists patients_account_number_key
  on public.patients (account_number)
  where account_number is not null;
