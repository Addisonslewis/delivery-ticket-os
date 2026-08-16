import { notFound } from "next/navigation";
import { requireUser } from "@/lib/server-helpers";
import { fetchDeliveryTicket } from "../../../../../delivery-ticket-actions";
import { getSupabaseServer } from "@/lib/supabase/server";
import { formatBirthDate } from "@/lib/format";
import { PrintButton } from "./PrintButton";

export const dynamic = "force-dynamic";

// Deterministic, template-driven layout — no AI involved. Mirrors the
// reference mockup (Healthcare_Technologies_Delivery_Ticket_dummy.pdf) field-for-field.
// This visual layout is the "dummy" — swap it for the real letterhead
// template later without touching the underlying data model.

export default async function DeliveryTicketPrintPage({
  params,
}: {
  params: Promise<{ id: string; ticketId: string }>;
}) {
  const { id, ticketId } = await params;
  await requireUser();

  const ticket = await fetchDeliveryTicket(ticketId);
  if (!ticket || ticket.patient_id !== id) notFound();

  const supabase = await getSupabaseServer();
  const { data: patient } = await supabase
    .from("patients")
    .select("*, payer:payers(name)")
    .eq("id", id)
    .maybeSingle();
  if (!patient) notFound();

  const payerName = (patient as unknown as { payer: { name: string } | null }).payer?.name ?? "—";
  const extra = ticket.extra_fields ?? {};
  const fieldLabel = (key: string) =>
    ticket.field_schema?.find((f) => f.field_key === key)?.label ?? key;

  return (
    <div className="mx-auto max-w-3xl bg-white p-6 text-sm text-zinc-900 print:max-w-none print:p-0">
      <div className="mb-4 flex justify-end print:hidden">
        <PrintButton ticketId={ticket.id} patientId={id} />
      </div>

      <div className="border border-zinc-300 p-6 print:border-0">
        <div className="flex items-start justify-between border-b-2 border-zinc-900 pb-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">HEALTHCARE TECHNOLOGIES</h1>
            <p className="text-xs text-zinc-600">
              Medical Equipment · Home Healthcare · Pharmacy Services
            </p>
          </div>
          <div className="text-right text-xs text-zinc-600">
            <p>123 Main Street, Springfield, ST 00000</p>
            <p>Phone (555) 010-2000 · Fax (555) 010-2001</p>
            <p>www.healthtechdme.example</p>
          </div>
        </div>

        <h2 className="mt-3 text-center text-lg font-bold uppercase tracking-wide">
          Delivery Ticket / Proof of Delivery
        </h2>
        <div className="mt-2 flex justify-between text-xs">
          <span>
            <span className="font-semibold">Ticket #:</span> {ticket.ticket_number ?? "—"}
          </span>
          <span>
            <span className="font-semibold">Delivery Date:</span> {ticket.delivery_date ?? "—"}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-6">
          <div>
            <p className="border-b border-zinc-300 pb-1 text-xs font-bold uppercase">
              Patient Information
            </p>
            <dl className="mt-2 space-y-1 text-xs">
              <Row label="Patient Name" value={`${patient.first_name} ${patient.last_name}`} />
              <Row label="Patient ID / Acct #" value={patient.account_number ?? "—"} />
              <Row label="Address" value={patient.address ?? "—"} />
              <Row
                label="City/State/Zip"
                value={
                  patient.city ? `${patient.city}, ${patient.state ?? ""} ${patient.zip ?? ""}` : "—"
                }
              />
              <Row label="Phone" value={patient.phone ?? "—"} />
              <Row label="Date of Birth" value={formatBirthDate(patient.birth_date)} />
            </dl>
          </div>
          <div>
            <p className="border-b border-zinc-300 pb-1 text-xs font-bold uppercase">
              Order / Billing Information
            </p>
            <dl className="mt-2 space-y-1 text-xs">
              {Object.entries(extra).map(([key, value]) => (
                <Row key={key} label={fieldLabel(key)} value={value ? String(value) : "—"} />
              ))}
              <Row label="Payer / Insurance" value={payerName} />
            </dl>
          </div>
        </div>

        <p className="mt-4 border-b border-zinc-300 pb-1 text-xs font-bold uppercase">
          Item(s) Delivered
        </p>
        <table className="mt-2 w-full border-collapse text-xs">
          <thead>
            <tr className="border-b border-zinc-400 text-left">
              <th className="py-1 pr-2">HCPCS</th>
              <th className="py-1 pr-2">Description</th>
              <th className="py-1 pr-2">Qty</th>
              <th className="py-1 pr-2">Serial / Lot #</th>
              <th className="py-1">New/Rental</th>
            </tr>
          </thead>
          <tbody>
            {ticket.items.map((item) => (
              <tr key={item.id} className="border-b border-zinc-200">
                <td className="py-1 pr-2">{item.hcpcs_code ?? "—"}</td>
                <td className="py-1 pr-2">{item.description}</td>
                <td className="py-1 pr-2">{item.qty}</td>
                <td className="py-1 pr-2">{item.serial_lot_number ?? "—"}</td>
                <td className="py-1">{item.new_or_rental ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-4 text-xs">
          <span className="font-semibold">Delivery Method: </span>
          {ticket.delivery_method === "IN_PERSON" && "Delivered in person by our staff"}
          {ticket.delivery_method === "SHIPPED" &&
            `Shipped via common carrier${ticket.tracking_number ? ` — Tracking #: ${ticket.tracking_number}` : ""}`}
          {!ticket.delivery_method && "—"}
        </div>

        <p className="mt-4 text-[11px] italic text-zinc-600">
          By signing below, I acknowledge that I have received the item(s) listed above in good
          working condition, that I have been instructed in their proper use and care, and that
          this ticket serves as Proof of Delivery (POD) in accordance with Medicare DMEPOS
          supplier documentation standards.
        </p>

        <div className="mt-8 grid grid-cols-2 gap-8 text-xs">
          <div>
            <div className="border-b border-zinc-900 pb-6 font-medium">
              {ticket.patient_signature_name || " "}
            </div>
            <p className="mt-1 text-zinc-500">
              Patient / Designee Signature{" "}
              {ticket.patient_signature_relationship && `(${ticket.patient_signature_relationship})`}
            </p>
          </div>
          <div>
            <div className="border-b border-zinc-900 pb-6 font-medium">
              {ticket.patient_signed_at ? new Date(ticket.patient_signed_at).toLocaleDateString() : " "}
            </div>
            <p className="mt-1 text-zinc-500">Date</p>
          </div>
          <div>
            <div className="border-b border-zinc-900 pb-6 font-medium">
              {ticket.delivered_by_name || " "}
            </div>
            <p className="mt-1 text-zinc-500">Delivered By (Staff Member / Driver)</p>
          </div>
          <div>
            <div className="border-b border-zinc-900 pb-6 font-medium">
              {ticket.delivered_by_at ? new Date(ticket.delivered_by_at).toLocaleDateString() : " "}
            </div>
            <p className="mt-1 text-zinc-500">Date</p>
          </div>
        </div>

        <div className="mt-6 flex justify-between border-t border-zinc-300 pt-2 text-[10px] text-zinc-500">
          <span>Healthcare Technologies, Inc. · Retain this ticket for your records.</span>
          <span>Ticket {ticket.ticket_number} — Page 1 of 1</span>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2">
      <dt className="w-32 shrink-0 font-medium text-zinc-500">{label}:</dt>
      <dd className="text-zinc-900">{value}</dd>
    </div>
  );
}
