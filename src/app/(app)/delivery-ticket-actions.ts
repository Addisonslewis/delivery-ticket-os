"use server";

import { revalidatePath } from "next/cache";
import { getSupabaseServer } from "@/lib/supabase/server";
import { DEFAULT_DUE_DAYS } from "@/lib/constants";
import type {
  DeliveryMethod,
  DeliveryTicket,
  DeliveryTicketEventType,
  DeliveryTicketFieldDef,
  DeliveryTicketFieldType,
  DeliveryTicketItem,
  NewOrRental,
  ResolutionOutcome,
} from "@/lib/db-types";

export type DeliveryTicketWithItems = DeliveryTicket & { items: DeliveryTicketItem[] };

// =====================================================================
// Reads
// =====================================================================

export async function fetchDeliveryTicketsForPatient(
  patientId: string,
): Promise<DeliveryTicketWithItems[]> {
  const supabase = await getSupabaseServer();
  const { data: tickets, error } = await supabase
    .from("delivery_tickets")
    .select("*, items:delivery_ticket_items(*)")
    .eq("patient_id", patientId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);

  const rows = (tickets ?? []) as unknown as DeliveryTicketWithItems[];
  for (const t of rows) {
    t.items.sort((a, b) => a.order_index - b.order_index);
  }
  return rows;
}

export async function fetchDeliveryTicket(
  ticketId: string,
): Promise<DeliveryTicketWithItems | null> {
  const supabase = await getSupabaseServer();
  const { data, error } = await supabase
    .from("delivery_tickets")
    .select("*, items:delivery_ticket_items(*)")
    .eq("id", ticketId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const ticket = data as unknown as DeliveryTicketWithItems;
  ticket.items.sort((a, b) => a.order_index - b.order_index);
  return ticket;
}

export async function fetchDeliveryTicketEvents(ticketId: string) {
  const supabase = await getSupabaseServer();
  const { data, error } = await supabase
    .from("delivery_ticket_events")
    .select("id, event_type, detail, created_at, actor:app_users!actor_id(full_name)")
    .eq("ticket_id", ticketId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export type TicketBoardRow = {
  patientId: string;
  patientName: string;
  payerName: string | null;
  intakeType: "REFERRAL" | "DIRECT";
  ticket: {
    id: string;
    ticketNumber: string | null;
    status: DeliveryTicket["status"];
    signedAt: string | null;
    submittedAt: string | null;
    resolutionOutcome: string | null;
    resolvedAt: string | null;
    lastFollowup: { at: string; note: string } | null;
  } | null; // null = patient has no ticket yet
};

const STATUS_URGENCY: Record<string, number> = {
  REJECTED: 500,
  SUBMITTED: 400,
  PREPPED_FOR_INSURANCE: 300,
  SIGNED: 200,
  DRAFT: 100,
};

function ticketBoardScore(row: TicketBoardRow): number {
  if (!row.ticket) return 50; // referral patient still awaiting a ticket
  const base = STATUS_URGENCY[row.ticket.status] ?? 0;
  if (row.ticket.status !== "SUBMITTED") return base;

  const submittedAt = row.ticket.submittedAt ? new Date(row.ticket.submittedAt).getTime() : 0;
  const daysSinceSubmitted = submittedAt ? (Date.now() - submittedAt) / 86_400_000 : 0;
  const followedUpRecently =
    row.ticket.lastFollowup &&
    Date.now() - new Date(row.ticket.lastFollowup.at).getTime() < 3 * 86_400_000;
  return base + daysSinceSubmitted * 10 - (followedUpRecently ? 500 : 0);
}

/**
 * Powers the dashboard ticket board. Grouped by intake pathway (REFERRAL vs
 * DIRECT), one row per non-resolved ticket, plus one row for any patient
 * with no ticket yet. Resolved tickets are deliberately excluded — they
 * live in the separate "Past tickets" view (fetchResolvedTicketBoard).
 */
export async function fetchTicketBoard(): Promise<TicketBoardRow[]> {
  const supabase = await getSupabaseServer();

  const [{ data: patients, error: pErr }, { data: tickets, error: tErr }] = await Promise.all([
    supabase
      .from("patients")
      .select("id, first_name, last_name, intake_type, payer:payers(name)")
      .order("created_at", { ascending: false }),
    supabase
      .from("delivery_tickets")
      .select(
        "id, patient_id, ticket_number, status, patient_signed_at, submitted_at, resolution_outcome, resolved_at",
      ),
  ]);
  if (pErr) throw new Error(pErr.message);
  if (tErr) throw new Error(tErr.message);

  const ticketIds = (tickets ?? []).map((t) => t.id);
  const followupsByTicket = await fetchLatestFollowups(supabase, ticketIds);

  const ticketsByPatient = new Map<string, typeof tickets>();
  for (const t of tickets ?? []) {
    const list = ticketsByPatient.get(t.patient_id) ?? [];
    list.push(t);
    ticketsByPatient.set(t.patient_id, list);
  }

  const rows: TicketBoardRow[] = [];
  for (const p of (patients ?? []) as unknown as {
    id: string;
    first_name: string;
    last_name: string;
    intake_type: "REFERRAL" | "DIRECT";
    payer: { name: string } | null;
  }[]) {
    const patientTickets = (ticketsByPatient.get(p.id) ?? []).filter(
      (t) => t.status !== "RESOLVED",
    );

    if (patientTickets.length === 0) {
      rows.push({
        patientId: p.id,
        patientName: `${p.last_name}, ${p.first_name}`,
        payerName: p.payer?.name ?? null,
        intakeType: p.intake_type,
        ticket: null,
      });
      continue;
    }

    for (const t of patientTickets) {
      rows.push({
        patientId: p.id,
        patientName: `${p.last_name}, ${p.first_name}`,
        payerName: p.payer?.name ?? null,
        intakeType: p.intake_type,
        ticket: {
          id: t.id,
          ticketNumber: t.ticket_number,
          status: t.status,
          signedAt: t.patient_signed_at,
          submittedAt: t.submitted_at,
          resolutionOutcome: t.resolution_outcome,
          resolvedAt: t.resolved_at,
          lastFollowup: followupsByTicket.get(t.id) ?? null,
        },
      });
    }
  }

  return rows.sort((a, b) => ticketBoardScore(b) - ticketBoardScore(a));
}

export async function fetchResolvedTicketBoard(): Promise<TicketBoardRow[]> {
  const supabase = await getSupabaseServer();

  const { data: tickets, error: tErr } = await supabase
    .from("delivery_tickets")
    .select(
      "id, patient_id, ticket_number, status, patient_signed_at, submitted_at, resolution_outcome, resolved_at, patient:patients(first_name, last_name, intake_type, payer:payers(name))",
    )
    .eq("status", "RESOLVED")
    .order("resolved_at", { ascending: false });
  if (tErr) throw new Error(tErr.message);

  return ((tickets ?? []) as unknown as {
    id: string;
    patient_id: string;
    ticket_number: string | null;
    status: DeliveryTicket["status"];
    patient_signed_at: string | null;
    submitted_at: string | null;
    resolution_outcome: string | null;
    resolved_at: string | null;
    patient: {
      first_name: string;
      last_name: string;
      intake_type: "REFERRAL" | "DIRECT";
      payer: { name: string } | null;
    } | null;
  }[]).map((t) => ({
    patientId: t.patient_id,
    patientName: t.patient ? `${t.patient.last_name}, ${t.patient.first_name}` : "—",
    payerName: t.patient?.payer?.name ?? null,
    intakeType: t.patient?.intake_type ?? "REFERRAL",
    ticket: {
      id: t.id,
      ticketNumber: t.ticket_number,
      status: t.status,
      signedAt: t.patient_signed_at,
      submittedAt: t.submitted_at,
      resolutionOutcome: t.resolution_outcome,
      resolvedAt: t.resolved_at,
      lastFollowup: null,
    },
  }));
}

async function fetchLatestFollowups(
  supabase: Awaited<ReturnType<typeof getSupabaseServer>>,
  ticketIds: string[],
): Promise<Map<string, { at: string; note: string }>> {
  const byTicket = new Map<string, { at: string; note: string }>();
  if (ticketIds.length === 0) return byTicket;

  const { data, error } = await supabase
    .from("delivery_ticket_events")
    .select("ticket_id, detail, created_at")
    .in("ticket_id", ticketIds)
    .eq("event_type", "FOLLOWED_UP")
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);

  for (const row of (data ?? []) as { ticket_id: string; detail: { note?: string } | null; created_at: string }[]) {
    if (byTicket.has(row.ticket_id)) continue;
    byTicket.set(row.ticket_id, { at: row.created_at, note: row.detail?.note ?? "" });
  }
  return byTicket;
}

export async function fetchActiveDeliveryTicketFieldDefs(): Promise<DeliveryTicketFieldDef[]> {
  const supabase = await getSupabaseServer();
  const { data, error } = await supabase
    .from("delivery_ticket_field_defs")
    .select("*")
    .eq("active", true)
    .order("order_index");
  if (error) throw new Error(error.message);
  return (data ?? []) as DeliveryTicketFieldDef[];
}

export type PatientDuplicateMatch = {
  id: string;
  first_name: string;
  last_name: string;
  birth_date: string | null;
  payer_name: string;
};

/**
 * Purpose-built duplicate check for the field-flow ticket form — searches
 * ALL patients regardless of who they're assigned to (a rep's normal view
 * is scoped to their own caseload, which would defeat this entirely).
 * Returns only name/DOB/payer, nothing else. See migration 0029.
 */
export async function searchPatientsForDuplicateCheck(
  firstName: string,
  lastName: string,
): Promise<PatientDuplicateMatch[]> {
  if (firstName.trim().length < 2 || lastName.trim().length < 2) return [];
  const supabase = await getSupabaseServer();
  const { data, error } = await supabase.rpc("search_patients_for_duplicate_check", {
    p_first_name: firstName,
    p_last_name: lastName,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as PatientDuplicateMatch[];
}

export async function fetchAllDeliveryTicketFieldDefs(): Promise<DeliveryTicketFieldDef[]> {
  const supabase = await getSupabaseServer();
  const { data, error } = await supabase
    .from("delivery_ticket_field_defs")
    .select("*")
    .order("order_index");
  if (error) throw new Error(error.message);
  return (data ?? []) as DeliveryTicketFieldDef[];
}

// =====================================================================
// Helpers
// =====================================================================

async function currentUserId(supabase: Awaited<ReturnType<typeof getSupabaseServer>>) {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("You must be signed in.");
  return user.id;
}

async function logEvent(
  supabase: Awaited<ReturnType<typeof getSupabaseServer>>,
  ticketId: string,
  actorId: string,
  type: DeliveryTicketEventType,
  detail?: Record<string, unknown>,
) {
  const { error } = await supabase.from("delivery_ticket_events").insert({
    ticket_id: ticketId,
    actor_id: actorId,
    event_type: type,
    detail: detail ?? null,
  });
  if (error) throw new Error(error.message);
}

export type DeliveryTicketItemInput = {
  hcpcs_code?: string | null;
  description: string;
  qty: number;
  serial_lot_number?: string | null;
  new_or_rental?: NewOrRental | null;
};

// =====================================================================
// Create
// =====================================================================

type TicketCoreInput = {
  delivery_date?: string | null;
  delivery_method?: DeliveryMethod | null;
  tracking_number?: string | null;
  extra_fields: Record<string, string | number | boolean | null>;
  items: DeliveryTicketItemInput[];
};

type SignatureInput = {
  signatureName: string;
  relationship: string;
  deliveredByName: string;
};

/** Shared by both entry points: ticket-for-an-existing-patient, and
 * ticket-that-also-creates-its-patient. Optionally signs immediately —
 * the field flow ("meet the patient, fill it out, sign it, done") doesn't
 * want a second trip back to the ticket to hit "Sign." */
async function insertTicketWithItems(
  supabase: Awaited<ReturnType<typeof getSupabaseServer>>,
  patientId: string,
  actorId: string,
  input: TicketCoreInput,
  signature?: SignatureInput,
): Promise<string> {
  const fieldDefs = await fetchActiveDeliveryTicketFieldDefs();
  const fieldSchema = fieldDefs.map((f) => ({
    label: f.label,
    field_key: f.field_key,
    field_type: f.field_type,
    options: f.options,
    required: f.required,
  }));

  const signed = !!signature?.signatureName.trim();

  const { data: ticket, error } = await supabase
    .from("delivery_tickets")
    .insert({
      patient_id: patientId,
      delivery_date: input.delivery_date || null,
      delivery_method: input.delivery_method || null,
      tracking_number: input.tracking_number || null,
      extra_fields: input.extra_fields,
      field_schema: fieldSchema,
      created_by: actorId,
      ...(signed
        ? {
            status: "SIGNED" as const,
            patient_signature_name: signature!.signatureName.trim(),
            patient_signature_relationship: signature!.relationship.trim() || "Self",
            patient_acknowledged: true,
            patient_signed_at: new Date().toISOString(),
            delivered_by_name: signature!.deliveredByName.trim() || null,
            delivered_by_at: new Date().toISOString(),
          }
        : {}),
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);

  const items = input.items.filter((i) => i.description.trim().length > 0);
  if (items.length > 0) {
    const { error: itemsErr } = await supabase.from("delivery_ticket_items").insert(
      items.map((item, idx) => ({
        ticket_id: ticket.id,
        hcpcs_code: item.hcpcs_code || null,
        description: item.description.trim(),
        qty: item.qty || 1,
        serial_lot_number: item.serial_lot_number || null,
        new_or_rental: item.new_or_rental || null,
        order_index: idx + 1,
      })),
    );
    if (itemsErr) throw new Error(itemsErr.message);
  }

  await logEvent(supabase, ticket.id, actorId, "CREATED");
  if (signed) {
    await logEvent(supabase, ticket.id, actorId, "SIGNED");
  }

  return ticket.id as string;
}

export async function createDeliveryTicket(
  patientId: string,
  input: TicketCoreInput,
  signature?: SignatureInput,
) {
  const supabase = await getSupabaseServer();
  const actorId = await currentUserId(supabase);
  const ticketId = await insertTicketWithItems(supabase, patientId, actorId, input, signature);
  revalidatePath(`/patients/${patientId}`);
  return ticketId;
}

/**
 * The primary field flow: a rep meets someone with no existing record,
 * fills out the delivery ticket with them, they sign, and that one action
 * creates the patient (with the standard pre-ticket checklist instantiated,
 * same as createPatient()) AND the delivery ticket together. Signature is
 * optional here too — leave it blank to save as a draft if they need to
 * step away before signing.
 */
export async function createPatientWithDeliveryTicket(input: {
  first_name: string;
  last_name: string;
  birth_date: string;
  payer_id: string;
  referral_source?: string | null;
  assigned_rep_id?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zip?: string | null;
  account_number?: string | null;
  ticket: TicketCoreInput;
  signature?: SignatureInput;
}) {
  const supabase = await getSupabaseServer();
  const actorId = await currentUserId(supabase);

  if (!input.first_name.trim() || !input.last_name.trim() || !input.birth_date || !input.payer_id) {
    throw new Error("First name, last name, birth date, and payer are required.");
  }

  const { data: patientId, error } = await supabase.rpc("create_patient_with_tasks", {
    p_first_name: input.first_name.trim(),
    p_last_name: input.last_name.trim(),
    p_birth_date: input.birth_date,
    p_referral_source: input.referral_source || null,
    p_payer_id: input.payer_id,
    p_assigned_rep_id: input.assigned_rep_id || actorId,
    p_default_due_days: DEFAULT_DUE_DAYS,
    // Field flow: no prior authorization in practice — skip the
    // pre-ticket checklist entirely (see migration 0032).
    p_intake_type: "DIRECT",
  });
  if (error) throw new Error(error.message);
  if (!patientId) throw new Error("Patient creation failed with no error detail.");

  const contactPatch = {
    email: input.email || null,
    phone: input.phone || null,
    address: input.address || null,
    city: input.city || null,
    state: input.state || null,
    zip: input.zip || null,
    account_number: input.account_number || null,
  };
  if (Object.values(contactPatch).some((v) => v != null)) {
    const { error: contactErr } = await supabase
      .from("patients")
      .update(contactPatch)
      .eq("id", patientId);
    if (contactErr) throw new Error(contactErr.message);
  }

  const ticketId = await insertTicketWithItems(
    supabase,
    patientId as string,
    actorId,
    input.ticket,
    input.signature,
  );

  revalidatePath("/patients");
  revalidatePath(`/patients/${patientId}`);
  return { patientId: patientId as string, ticketId };
}

// =====================================================================
// Edit — always allowed, at any status. No lock, ever (confirmed with
// client: office needs ongoing edit access to fix mistakes and add
// insurance codes after the patient has already signed).
// =====================================================================

export async function updateDeliveryTicket(
  ticketId: string,
  patientId: string,
  patch: {
    delivery_date?: string | null;
    delivery_method?: DeliveryMethod | null;
    tracking_number?: string | null;
    extra_fields?: Record<string, string | number | boolean | null>;
    // Post-hoc corrections only (e.g. a misspelled name) — the guided
    // signDeliveryTicket() action is the normal way these get set.
    patient_signature_name?: string | null;
    patient_signature_relationship?: string | null;
    delivered_by_name?: string | null;
  },
) {
  const supabase = await getSupabaseServer();
  const actorId = await currentUserId(supabase);

  const { error } = await supabase
    .from("delivery_tickets")
    .update({ ...patch, updated_by: actorId })
    .eq("id", ticketId);
  if (error) throw new Error(error.message);

  await logEvent(supabase, ticketId, actorId, "EDITED", { fields: Object.keys(patch) });
  revalidatePath(`/patients/${patientId}`);
}

export async function replaceDeliveryTicketItems(
  ticketId: string,
  patientId: string,
  items: DeliveryTicketItemInput[],
) {
  const supabase = await getSupabaseServer();
  const actorId = await currentUserId(supabase);

  const { error: delErr } = await supabase
    .from("delivery_ticket_items")
    .delete()
    .eq("ticket_id", ticketId);
  if (delErr) throw new Error(delErr.message);

  const cleaned = items.filter((i) => i.description.trim().length > 0);
  if (cleaned.length > 0) {
    const { error: insErr } = await supabase.from("delivery_ticket_items").insert(
      cleaned.map((item, idx) => ({
        ticket_id: ticketId,
        hcpcs_code: item.hcpcs_code || null,
        description: item.description.trim(),
        qty: item.qty || 1,
        serial_lot_number: item.serial_lot_number || null,
        new_or_rental: item.new_or_rental || null,
        order_index: idx + 1,
      })),
    );
    if (insErr) throw new Error(insErr.message);
  }

  await supabase.from("delivery_tickets").update({ updated_by: actorId }).eq("id", ticketId);
  await logEvent(supabase, ticketId, actorId, "EDITED", { items: true });
  revalidatePath(`/patients/${patientId}`);
}

// =====================================================================
// Workflow transitions — each stamps status + logs an event. Fields stay
// editable afterward via updateDeliveryTicket regardless of status.
// =====================================================================

export async function signDeliveryTicket(
  ticketId: string,
  patientId: string,
  input: {
    signatureName: string;
    relationship: string;
    deliveredByName: string;
  },
) {
  const supabase = await getSupabaseServer();
  const actorId = await currentUserId(supabase);

  if (!input.signatureName.trim()) throw new Error("Patient/designee name is required to sign.");

  const { error } = await supabase
    .from("delivery_tickets")
    .update({
      status: "SIGNED",
      patient_signature_name: input.signatureName.trim(),
      patient_signature_relationship: input.relationship.trim() || "Self",
      patient_acknowledged: true,
      patient_signed_at: new Date().toISOString(),
      delivered_by_name: input.deliveredByName.trim() || null,
      delivered_by_at: new Date().toISOString(),
      updated_by: actorId,
    })
    .eq("id", ticketId);
  if (error) throw new Error(error.message);

  await logEvent(supabase, ticketId, actorId, "SIGNED");
  revalidatePath(`/patients/${patientId}`);
}

export async function markTicketPrepped(ticketId: string, patientId: string) {
  const supabase = await getSupabaseServer();
  const actorId = await currentUserId(supabase);

  const { error } = await supabase
    .from("delivery_tickets")
    .update({ status: "PREPPED_FOR_INSURANCE", updated_by: actorId })
    .eq("id", ticketId);
  if (error) throw new Error(error.message);

  await logEvent(supabase, ticketId, actorId, "PREPPED");
  revalidatePath(`/patients/${patientId}`);
}

export async function markTicketSubmitted(ticketId: string, patientId: string) {
  const supabase = await getSupabaseServer();
  const actorId = await currentUserId(supabase);

  const { error } = await supabase
    .from("delivery_tickets")
    .update({ status: "SUBMITTED", submitted_at: new Date().toISOString(), updated_by: actorId })
    .eq("id", ticketId);
  if (error) throw new Error(error.message);

  await logEvent(supabase, ticketId, actorId, "SUBMITTED");
  revalidatePath(`/patients/${patientId}`);
  revalidatePath("/");
}

/** Insurance kicked a SUBMITTED claim back for a redo / more info. Note is
 * optional — the office may not always know why, and forcing one to be
 * filled out just to record the rejection isn't worth the friction. */
export async function rejectDeliveryTicket(
  ticketId: string,
  patientId: string,
  note?: string,
) {
  const supabase = await getSupabaseServer();
  const actorId = await currentUserId(supabase);

  const { error } = await supabase
    .from("delivery_tickets")
    .update({ status: "REJECTED", updated_by: actorId })
    .eq("id", ticketId);
  if (error) throw new Error(error.message);

  const trimmed = note?.trim();
  await logEvent(supabase, ticketId, actorId, "REJECTED", trimmed ? { note: trimmed } : undefined);
  revalidatePath(`/patients/${patientId}`);
  revalidatePath("/");
}

/** Linear "undo" for the status flow — steps back one stage from wherever
 * the ticket currently is, in case someone clicked too deep. RESOLVED and
 * REJECTED both only ever come from SUBMITTED, so both revert there.
 * Clears the specific fields tied to whichever step is being undone (e.g.
 * un-signing clears the signature) so the ticket doesn't show stale data
 * for a status it's no longer in — the REVERTED event log is the permanent
 * record of what happened, not the live row. */
const UNDO_PREVIOUS_STATUS: Record<string, string | undefined> = {
  SIGNED: "DRAFT",
  PREPPED_FOR_INSURANCE: "SIGNED",
  SUBMITTED: "PREPPED_FOR_INSURANCE",
  REJECTED: "SUBMITTED",
  RESOLVED: "SUBMITTED",
};

export async function undoTicketStatus(ticketId: string, patientId: string) {
  const supabase = await getSupabaseServer();
  const actorId = await currentUserId(supabase);

  const { data: current, error: fetchErr } = await supabase
    .from("delivery_tickets")
    .select("status")
    .eq("id", ticketId)
    .maybeSingle();
  if (fetchErr) throw new Error(fetchErr.message);
  if (!current) throw new Error("Ticket not found.");

  const prev = UNDO_PREVIOUS_STATUS[current.status];
  if (!prev) throw new Error("Nothing to undo.");

  const patch: Record<string, unknown> = { status: prev, updated_by: actorId };
  if (current.status === "SIGNED") {
    patch.patient_signature_name = null;
    patch.patient_signature_relationship = null;
    patch.patient_acknowledged = false;
    patch.patient_signed_at = null;
    patch.delivered_by_name = null;
    patch.delivered_by_at = null;
  } else if (current.status === "SUBMITTED") {
    patch.submitted_at = null;
  } else if (current.status === "RESOLVED") {
    patch.resolution_outcome = null;
    patch.resolved_at = null;
    patch.resolved_by = null;
  }

  const { error } = await supabase.from("delivery_tickets").update(patch).eq("id", ticketId);
  if (error) throw new Error(error.message);

  await logEvent(supabase, ticketId, actorId, "REVERTED", { from: current.status, to: prev });
  revalidatePath(`/patients/${patientId}`);
  revalidatePath("/");
}

/** Follow-up notes ride the append-only event log, so a ticket keeps its
 * full follow-up history — not just the most recent note. */
export async function logDeliveryTicketFollowup(
  ticketId: string,
  patientId: string,
  note: string,
) {
  const supabase = await getSupabaseServer();
  const actorId = await currentUserId(supabase);
  const trimmed = note.trim();
  if (!trimmed) throw new Error("Add a note before logging the follow-up.");

  await logEvent(supabase, ticketId, actorId, "FOLLOWED_UP", { note: trimmed });
  revalidatePath(`/patients/${patientId}`);
  revalidatePath("/");
}

export async function resolveDeliveryTicket(
  ticketId: string,
  patientId: string,
  outcome: ResolutionOutcome,
) {
  const supabase = await getSupabaseServer();
  const actorId = await currentUserId(supabase);

  const { error } = await supabase
    .from("delivery_tickets")
    .update({
      status: "RESOLVED",
      resolution_outcome: outcome,
      resolved_at: new Date().toISOString(),
      resolved_by: actorId,
      updated_by: actorId,
    })
    .eq("id", ticketId);
  if (error) throw new Error(error.message);

  await logEvent(supabase, ticketId, actorId, "RESOLVED", { outcome });
  revalidatePath(`/patients/${patientId}`);
}

export async function recordTicketEmailed(ticketId: string, patientId: string) {
  const supabase = await getSupabaseServer();
  const actorId = await currentUserId(supabase);
  await logEvent(supabase, ticketId, actorId, "EMAILED");
  revalidatePath(`/patients/${patientId}`);
}

export async function recordTicketPrinted(ticketId: string, patientId: string) {
  const supabase = await getSupabaseServer();
  const actorId = await currentUserId(supabase);
  await logEvent(supabase, ticketId, actorId, "PRINTED");
  revalidatePath(`/patients/${patientId}`);
}

// =====================================================================
// Admin: field defs (OFFICE only — enforced by RLS, mirrors task templates)
// =====================================================================

export async function createFieldDef(input: {
  label: string;
  field_type: DeliveryTicketFieldType;
  required: boolean;
  options?: string[] | null;
}) {
  const supabase = await getSupabaseServer();
  const label = input.label.trim();
  if (!label) throw new Error("Label is required.");

  const field_key = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  const { data: last } = await supabase
    .from("delivery_ticket_field_defs")
    .select("order_index")
    .order("order_index", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { error } = await supabase.from("delivery_ticket_field_defs").insert({
    label,
    field_key: field_key || `field_${Date.now()}`,
    field_type: input.field_type,
    required: input.required,
    options: input.options ?? null,
    order_index: (last?.order_index ?? 0) + 1,
  });
  if (error) throw new Error(error.message);
  revalidatePath("/admin");
}

export async function updateFieldDef(
  id: string,
  patch: {
    label?: string;
    field_type?: DeliveryTicketFieldType;
    required?: boolean;
    options?: string[] | null;
    active?: boolean;
  },
) {
  const supabase = await getSupabaseServer();
  const { error } = await supabase.from("delivery_ticket_field_defs").update(patch).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/admin");
}

export async function reorderFieldDefs(orderedIds: string[]) {
  const supabase = await getSupabaseServer();
  const updates = orderedIds.map((id, idx) =>
    supabase.from("delivery_ticket_field_defs").update({ order_index: idx + 1 }).eq("id", id),
  );
  const results = await Promise.all(updates);
  const failed = results.find((r) => r.error);
  if (failed?.error) throw new Error(failed.error.message);
  revalidatePath("/admin");
}

export async function deleteFieldDef(id: string) {
  const supabase = await getSupabaseServer();
  const { error } = await supabase.from("delivery_ticket_field_defs").delete().eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/admin");
}
