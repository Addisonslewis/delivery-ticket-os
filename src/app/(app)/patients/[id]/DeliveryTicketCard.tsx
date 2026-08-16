"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { DeliveryMethod, DeliveryTicketItem, NewOrRental, ResolutionOutcome } from "@/lib/db-types";
import { TICKET_STATUS_CLASS, TICKET_STATUS_LABEL } from "@/lib/delivery-ticket-format";
import {
  markTicketPrepped,
  markTicketSubmitted,
  rejectDeliveryTicket,
  replaceDeliveryTicketItems,
  resolveDeliveryTicket,
  signDeliveryTicket,
  undoTicketStatus,
  updateDeliveryTicket,
  type DeliveryTicketItemInput,
  type DeliveryTicketWithItems,
} from "../../delivery-ticket-actions";

function itemsToInput(items: DeliveryTicketItem[]): DeliveryTicketItemInput[] {
  return items.map((i) => ({
    hcpcs_code: i.hcpcs_code,
    description: i.description,
    qty: i.qty,
    serial_lot_number: i.serial_lot_number,
    new_or_rental: i.new_or_rental,
  }));
}

export function DeliveryTicketCard({
  ticket,
  canEdit,
}: {
  ticket: DeliveryTicketWithItems;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState(false);
  const [signing, setSigning] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [rejectNote, setRejectNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [deliveryDate, setDeliveryDate] = useState(ticket.delivery_date ?? "");
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod | "">(
    ticket.delivery_method ?? "",
  );
  const [trackingNumber, setTrackingNumber] = useState(ticket.tracking_number ?? "");
  const [extraFields, setExtraFields] = useState<Record<string, string>>(
    Object.fromEntries(
      Object.entries(ticket.extra_fields ?? {}).map(([k, v]) => [k, v == null ? "" : String(v)]),
    ),
  );
  const [items, setItems] = useState<DeliveryTicketItemInput[]>(
    itemsToInput(ticket.items).length > 0
      ? itemsToInput(ticket.items)
      : [{ description: "", qty: 1 }],
  );
  const [signatureName, setSignatureName] = useState(ticket.patient_signature_name ?? "");
  const [relationship, setRelationship] = useState(
    ticket.patient_signature_relationship ?? "Self",
  );
  const [deliveredByName, setDeliveredByName] = useState(ticket.delivered_by_name ?? "");
  const [outcome, setOutcome] = useState<ResolutionOutcome>("PAID");

  const afterMutation = () => {
    setError(null);
    router.refresh();
  };

  const saveEdits = () =>
    start(async () => {
      setError(null);
      try {
        await updateDeliveryTicket(ticket.id, ticket.patient_id, {
          delivery_date: deliveryDate || null,
          delivery_method: (deliveryMethod || null) as DeliveryMethod | null,
          tracking_number: trackingNumber || null,
          extra_fields: extraFields,
          patient_signature_name: signatureName || null,
          patient_signature_relationship: relationship || null,
          delivered_by_name: deliveredByName || null,
        });
        await replaceDeliveryTicketItems(ticket.id, ticket.patient_id, items);
        setEditing(false);
        afterMutation();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Save failed");
      }
    });

  const doSign = () =>
    start(async () => {
      setError(null);
      try {
        await signDeliveryTicket(ticket.id, ticket.patient_id, {
          signatureName,
          relationship,
          deliveredByName,
        });
        setSigning(false);
        afterMutation();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not sign");
      }
    });

  const doPrep = () =>
    start(async () => {
      setError(null);
      try {
        await markTicketPrepped(ticket.id, ticket.patient_id);
        afterMutation();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Update failed");
      }
    });

  const doSubmit = () =>
    start(async () => {
      setError(null);
      try {
        await markTicketSubmitted(ticket.id, ticket.patient_id);
        afterMutation();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Update failed");
      }
    });

  const doResolve = () =>
    start(async () => {
      setError(null);
      try {
        await resolveDeliveryTicket(ticket.id, ticket.patient_id, outcome);
        setResolving(false);
        afterMutation();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not resolve");
      }
    });

  const doReject = () =>
    start(async () => {
      setError(null);
      try {
        await rejectDeliveryTicket(ticket.id, ticket.patient_id, rejectNote);
        setRejecting(false);
        setRejectNote("");
        afterMutation();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not record rejection");
      }
    });

  const doUndo = () =>
    start(async () => {
      setError(null);
      try {
        await undoTicketStatus(ticket.id, ticket.patient_id);
        afterMutation();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not undo");
      }
    });

  const updateItem = (idx: number, patch: Partial<DeliveryTicketItemInput>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };
  const addItem = () => setItems((prev) => [...prev, { description: "", qty: 1 }]);
  const removeItem = (idx: number) => setItems((prev) => prev.filter((_, i) => i !== idx));

  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-mono text-sm font-semibold text-zinc-900">
            {ticket.ticket_number ?? "(no number)"}
          </span>
          <span
            className={
              "rounded px-2 py-0.5 text-xs font-medium " + TICKET_STATUS_CLASS[ticket.status]
            }
          >
            {TICKET_STATUS_LABEL[ticket.status]}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/patients/${ticket.patient_id}/delivery-tickets/${ticket.id}/print`}
            target="_blank"
            className="min-h-8 rounded-md border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
          >
            Print / PDF
          </Link>
          {canEdit && !editing && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="min-h-8 rounded-md border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
            >
              Edit
            </button>
          )}
        </div>
      </div>

      {error && (
        <p className="mt-2 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}

      {!editing ? (
        <>
          <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-xs font-medium uppercase text-zinc-400">Delivery date</dt>
              <dd className="text-zinc-800">{ticket.delivery_date ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase text-zinc-400">Method</dt>
              <dd className="text-zinc-800">
                {ticket.delivery_method === "IN_PERSON"
                  ? "In person"
                  : ticket.delivery_method === "SHIPPED"
                    ? `Shipped${ticket.tracking_number ? ` (${ticket.tracking_number})` : ""}`
                    : "—"}
              </dd>
            </div>
            {Object.entries(ticket.extra_fields ?? {}).map(([key, value]) => {
              const def = ticket.field_schema?.find((f) => f.field_key === key);
              if (!value) return null;
              return (
                <div key={key}>
                  <dt className="text-xs font-medium uppercase text-zinc-400">
                    {def?.label ?? key}
                  </dt>
                  <dd className="text-zinc-800">{String(value)}</dd>
                </div>
              );
            })}
          </dl>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[36rem] text-sm">
              <thead className="text-left text-xs uppercase text-zinc-400">
                <tr>
                  <th className="py-1 pr-2">HCPCS</th>
                  <th className="py-1 pr-2">Description</th>
                  <th className="py-1 pr-2">Qty</th>
                  <th className="py-1 pr-2">Serial / Lot #</th>
                  <th className="py-1">New/Rental</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {ticket.items.map((item) => (
                  <tr key={item.id}>
                    <td className="py-1 pr-2 text-zinc-700">{item.hcpcs_code ?? "—"}</td>
                    <td className="py-1 pr-2 text-zinc-800">{item.description}</td>
                    <td className="py-1 pr-2 text-zinc-700">{item.qty}</td>
                    <td className="py-1 pr-2 text-zinc-700">{item.serial_lot_number ?? "—"}</td>
                    <td className="py-1 text-zinc-700">{item.new_or_rental ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-3 rounded-md border border-zinc-100 bg-zinc-50 p-2.5 text-xs text-zinc-600">
            {ticket.patient_acknowledged ? (
              <>
                Signed by <span className="font-medium">{ticket.patient_signature_name}</span>{" "}
                ({ticket.patient_signature_relationship}) ·{" "}
                {ticket.patient_signed_at && new Date(ticket.patient_signed_at).toLocaleString()}
                {ticket.delivered_by_name && <> · Delivered by {ticket.delivered_by_name}</>}
              </>
            ) : (
              "Not yet signed."
            )}
          </div>

          {canEdit && (
            <div className="mt-3 flex flex-wrap gap-2">
              {ticket.status === "DRAFT" && !signing && (
                <button
                  type="button"
                  onClick={() => setSigning(true)}
                  className="min-h-9 rounded-md bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-400"
                >
                  Sign ticket
                </button>
              )}
              {ticket.status === "SIGNED" && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={doPrep}
                  className="min-h-9 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  Mark prepped for insurance
                </button>
              )}
              {ticket.status === "PREPPED_FOR_INSURANCE" && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={doSubmit}
                  className="min-h-9 rounded-md bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
                >
                  Mark submitted to payer
                </button>
              )}
              {(ticket.status === "SUBMITTED" || ticket.status === "REJECTED") &&
                !resolving &&
                !rejecting && (
                  <button
                    type="button"
                    onClick={() => setResolving(true)}
                    className="min-h-9 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    Resolve claim
                  </button>
                )}
              {ticket.status === "SUBMITTED" && !resolving && !rejecting && (
                <button
                  type="button"
                  onClick={() => setRejecting(true)}
                  className="min-h-9 rounded-md border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                >
                  Rejected by insurance
                </button>
              )}
              {ticket.status === "REJECTED" && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={doSubmit}
                  className="min-h-9 rounded-md bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
                >
                  Resubmit to payer
                </button>
              )}
              {ticket.status !== "DRAFT" && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={doUndo}
                  className="min-h-9 rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-50 disabled:opacity-50"
                  title="Step this ticket back one status"
                >
                  Undo
                </button>
              )}
            </div>
          )}

          {rejecting && (
            <div className="mt-3 space-y-2 rounded-lg border border-red-200 bg-red-50/50 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-red-900">
                Rejected by insurance
              </p>
              <label className="block text-xs font-medium text-zinc-700">
                Note (optional)
                <textarea
                  value={rejectNote}
                  onChange={(e) => setRejectNote(e.target.value)}
                  rows={2}
                  placeholder="Why was it rejected? Missing docs, wrong code, etc."
                  className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-sm shadow-sm"
                />
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={pending}
                  onClick={doReject}
                  className="min-h-9 rounded-md bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
                >
                  {pending ? "Saving…" : "Confirm rejection"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRejecting(false);
                    setRejectNote("");
                  }}
                  className="min-h-9 rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {signing && (
            <div className="mt-3 space-y-2 rounded-lg border border-amber-200 bg-amber-50/50 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-amber-900">
                Patient signature
              </p>
              <p className="text-sm text-zinc-600">
                Typed name serves as the signature. This locks in who
                acknowledged receipt and when — the rest of the ticket stays
                editable afterward.
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="block text-xs font-medium text-zinc-700">
                  Patient / designee name
                  <input
                    value={signatureName}
                    onChange={(e) => setSignatureName(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-2 py-1.5 text-sm"
                  />
                </label>
                <label className="block text-xs font-medium text-zinc-700">
                  Relationship to patient
                  <input
                    value={relationship}
                    onChange={(e) => setRelationship(e.target.value)}
                    placeholder="Self"
                    className="mt-1 w-full rounded-md border border-zinc-300 px-2 py-1.5 text-sm"
                  />
                </label>
                <label className="block text-xs font-medium text-zinc-700 sm:col-span-2">
                  Staff member's name
                  <input
                    value={deliveredByName}
                    onChange={(e) => setDeliveredByName(e.target.value)}
                    className="mt-1 w-full rounded-md border border-zinc-300 px-2 py-1.5 text-sm"
                  />
                </label>
              </div>
              <label className="flex items-center gap-2 text-sm text-zinc-700">
                <input type="checkbox" checked readOnly className="size-4" />
                I acknowledge receipt of the item(s) listed above in good working condition.
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={pending || !signatureName.trim()}
                  onClick={doSign}
                  className="min-h-9 rounded-md bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-400 disabled:opacity-50"
                >
                  {pending ? "Signing…" : "Confirm signature"}
                </button>
                <button
                  type="button"
                  onClick={() => setSigning(false)}
                  className="min-h-9 rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {resolving && (
            <div className="mt-3 space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-emerald-900">
                Resolve claim
              </p>
              <label className="block text-xs font-medium text-zinc-700">
                Outcome
                <select
                  value={outcome}
                  onChange={(e) => setOutcome(e.target.value as ResolutionOutcome)}
                  className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-sm sm:w-48"
                >
                  <option value="PAID">Paid</option>
                  <option value="PARTIAL">Partial</option>
                  <option value="DENIED">Denied</option>
                  <option value="WRITTEN_OFF">Written off (no payment)</option>
                </select>
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={pending}
                  onClick={doResolve}
                  className="min-h-9 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  {pending ? "Saving…" : "Confirm resolution"}
                </button>
                <button
                  type="button"
                  onClick={() => setResolving(false)}
                  className="min-h-9 rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="mt-3 space-y-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <label className="block text-xs font-medium text-zinc-700">
              Delivery date
              <input
                type="date"
                value={deliveryDate}
                onChange={(e) => setDeliveryDate(e.target.value)}
                className="mt-1 w-full rounded-md border border-zinc-300 px-2 py-1.5 text-sm"
              />
            </label>
            <label className="block text-xs font-medium text-zinc-700">
              Delivery method
              <select
                value={deliveryMethod}
                onChange={(e) => setDeliveryMethod(e.target.value as DeliveryMethod)}
                className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-sm"
              >
                <option value="">— select —</option>
                <option value="IN_PERSON">In person</option>
                <option value="SHIPPED">Shipped</option>
              </select>
            </label>
            {deliveryMethod === "SHIPPED" && (
              <label className="block text-xs font-medium text-zinc-700">
                Tracking #
                <input
                  value={trackingNumber}
                  onChange={(e) => setTrackingNumber(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 px-2 py-1.5 text-sm"
                />
              </label>
            )}
          </div>

          {ticket.field_schema?.map((f) => (
            <label key={f.field_key} className="block text-xs font-medium text-zinc-700">
              {f.label}
              <input
                value={extraFields[f.field_key] ?? ""}
                onChange={(e) =>
                  setExtraFields((prev) => ({ ...prev, [f.field_key]: e.target.value }))
                }
                className="mt-1 w-full rounded-md border border-zinc-300 px-2 py-1.5 text-sm"
              />
            </label>
          ))}

          <div>
            <p className="text-xs font-medium uppercase text-zinc-400">Items</p>
            <div className="mt-1.5 space-y-2">
              {items.map((item, idx) => (
                <div key={idx} className="grid grid-cols-2 gap-2 rounded-md border border-zinc-200 p-2 sm:grid-cols-6">
                  <input
                    placeholder="HCPCS"
                    value={item.hcpcs_code ?? ""}
                    onChange={(e) => updateItem(idx, { hcpcs_code: e.target.value })}
                    className="rounded border border-zinc-300 px-2 py-1 text-sm sm:col-span-1"
                  />
                  <input
                    placeholder="Description"
                    value={item.description}
                    onChange={(e) => updateItem(idx, { description: e.target.value })}
                    className="rounded border border-zinc-300 px-2 py-1 text-sm sm:col-span-2"
                  />
                  <input
                    type="number"
                    min={1}
                    placeholder="Qty"
                    value={item.qty}
                    onChange={(e) => updateItem(idx, { qty: Number(e.target.value) || 1 })}
                    className="rounded border border-zinc-300 px-2 py-1 text-sm"
                  />
                  <input
                    placeholder="Serial/Lot #"
                    value={item.serial_lot_number ?? ""}
                    onChange={(e) => updateItem(idx, { serial_lot_number: e.target.value })}
                    className="rounded border border-zinc-300 px-2 py-1 text-sm"
                  />
                  <div className="flex items-center gap-1">
                    <select
                      value={item.new_or_rental ?? ""}
                      onChange={(e) =>
                        updateItem(idx, { new_or_rental: (e.target.value || null) as NewOrRental | null })
                      }
                      className="min-w-0 flex-1 rounded border border-zinc-300 bg-white px-1 py-1 text-sm"
                    >
                      <option value="">—</option>
                      <option value="NEW">New</option>
                      <option value="RENTAL">Rental</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => removeItem(idx)}
                      className="shrink-0 rounded border border-zinc-300 px-1.5 py-1 text-xs text-zinc-500 hover:bg-zinc-50"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={addItem}
              className="mt-1.5 rounded-md border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
            >
              + Add item
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 border-t border-zinc-100 pt-3 sm:grid-cols-2">
            <label className="block text-xs font-medium text-zinc-700">
              Patient / designee name (signature)
              <input
                value={signatureName}
                onChange={(e) => setSignatureName(e.target.value)}
                className="mt-1 w-full rounded-md border border-zinc-300 px-2 py-1.5 text-sm"
              />
            </label>
            <label className="block text-xs font-medium text-zinc-700">
              Relationship to patient
              <input
                value={relationship}
                onChange={(e) => setRelationship(e.target.value)}
                className="mt-1 w-full rounded-md border border-zinc-300 px-2 py-1.5 text-sm"
              />
            </label>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={saveEdits}
              className="min-h-9 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-50"
            >
              {pending ? "Saving…" : "Save changes"}
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="min-h-9 rounded-md border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
