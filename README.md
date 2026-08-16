# Delivery Ticket OS

A patient + delivery-ticket tracking system for durable medical equipment
(DME) providers — built for a bracing/orthotics company that delivers
equipment in the field and needs a paper trail that satisfies Medicare
DMEPOS documentation requirements.

> This is a sanitized, publicly-shareable version of a real client project.
> Company name, addresses, and infrastructure identifiers throughout are
> fictional placeholders (`Healthcare Technologies`, `healthtech.example`).
> Demo data is entirely synthetic.

## What it does

- **Delivery Ticket Maker** — a rep can meet a patient in the field, fill
  out the delivery ticket with them on the spot, capture a typed-name
  signature, and have that one action create both the patient record and
  the ticket together. No separate "create patient" step required.
- **Duplicate-patient search** — live "is this the same person?" search
  across the whole patient list (not scoped to the rep's own caseload) as
  the form is filled out, so a name typo doesn't create a duplicate record.
- **Ticket status workflow** — Draft → Signed → Prepped for insurance →
  Submitted → (Rejected by insurance → Resubmit) → Resolved, with an Undo
  button at every step and a dedicated "written off" resolution outcome
  for claims that will never get paid.
- **Office-centric dashboard** — a shared worklist grouped by intake
  pathway (referral patients needing prior authorization vs. patients
  served directly in the field), sorted by urgency, with inline
  follow-up logging.
- **Deterministic PDF generation** — the printed delivery ticket is a
  template-driven layout matching a real DMEPOS proof-of-delivery form,
  generated client-side (`window.print()` + print CSS). No AI involved
  in document generation.
- **Role-based access** — two roles (rep, office), enforced with Postgres
  Row-Level Security, not just app-layer checks. See
  `src/lib/task-permissions.ts` and the RLS policies in
  `supabase/migrations/`.

## Tech stack

- **Next.js 16** (App Router) + **React 19** + **TypeScript**
- **Tailwind CSS 4**
- **Supabase** (self-hosted: Postgres 17 + GoTrue + PostgREST), reachable
  either via the Supabase CLI locally or a real self-hosted deployment on
  AWS EC2 — see [`infra/aws/README.md`](infra/aws/README.md)
- **AWS Amplify** for frontend hosting (Next.js SSR)

## Local development

```bash
# 1. Install the Supabase CLI (brew install supabase/tap/supabase or equivalent)
supabase start          # Postgres :54322, Studio :54323, API :54321
supabase db reset        # applies every migration in supabase/migrations/, then seed.sql

# 2. Copy env vars
cp .env.example .env.local
# paste the anon key printed by `supabase status`

# 3. Run the app
npm install
npm run dev
```

Seed data creates four demo users (`dana` / `sam` / `tara` / `jack`
`@healthtech.example`, password `password123`) — two office staff, two
reps — plus a handful of synthetic patients and delivery tickets in
different workflow states.

## Deploying for real

Self-hosted Supabase on EC2 + Next.js on Amplify, with encrypted nightly
backups (S3 + Object Lock), `pgaudit` logging, and a tested restore
procedure. Full writeup, including a genuine restore drill and the bugs
it caught: [`infra/aws/README.md`](infra/aws/README.md).

## Project structure

```
src/
├── app/(app)/                          # Authenticated app shell
│   ├── page.tsx                        # Dashboard / ticket board
│   ├── delivery-tickets/new/           # Field-flow ticket generator
│   ├── delivery-ticket-actions.ts      # All ticket server actions (RLS-enforced)
│   ├── patients/[id]/                  # Patient detail + ticket card + print view
│   └── admin/                          # Field-def / task-template admin
├── lib/
│   ├── db-types.ts                     # Hand-written row types
│   ├── task-permissions.ts             # Client-safe permission predicates
│   └── supabase/                       # Server/browser Supabase clients
supabase/
├── migrations/                         # Source of truth for the schema (35 migrations)
└── seed.sql                            # Synthetic local-dev data
infra/aws/                              # Self-hosted deployment: EC2 bootstrap,
                                         # backup/restore scripts, Amplify config
```

## Notable engineering decisions

- **Snapshot pattern**: task and ticket field definitions get copied onto
  each instance at creation time, so an admin editing a template later
  doesn't retroactively change records already in flight.
- **Append-only audit log** (`delivery_ticket_events`, `task_notes`): no
  UPDATE/DELETE policy on these tables at all — accountability without
  giving anyone a way to quietly edit history.
- **Split RLS policies**: SELECT/INSERT/UPDATE as separate, additive
  policies (Postgres ORs multiple permissive policies together), so a
  narrow exception — "anyone can create a ticket, but only the assigned
  rep/office can manage it afterward" — doesn't require loosening
  everything else.
- **Security-definer helper functions** (`can_view_patient`,
  `can_write_patient`, `has_any_role`) to avoid RLS policy recursion when
  a policy needs to query the same table it's protecting.
