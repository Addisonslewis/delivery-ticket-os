"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { DeliveryMethod, DeliveryTicketFieldDef, NewOrRental } from "@/lib/db-types";
import { DeliveryTicketCard } from "./DeliveryTicketCard";
import {
  createDeliveryTicket,
  type DeliveryTicketItemInput,
  type DeliveryTicketWithItems,
} from "../../delivery-ticket-actions";

export function DeliveryTicketsSection({
  patientId,
  tickets,
  fieldDefs,
  canCreate,
  currentUserId,
}: {
  patientId: string;
  tickets: DeliveryTicketWithItems[];
  fieldDefs: DeliveryTicketFieldDef[];
  canCreate: boolean;
  currentUserId: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [deliveryDate, setDeliveryDate] = useState("");
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod | "">("IN_PERSON");
  const [trackingNumber, setTrackingNumber] = useState("");
  const [extraFields, setExtraFields] = useState<Record<string, string>>({});
  const [items, setItems] = useState<DeliveryTicketItemInput[]>([{ description: "", qty: 1 }]);

  const updateItem = (idx: number, patch: Partial<DeliveryTicketItemInput>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };
  const addItem = () => setItems((prev) => [...prev, { description: "", qty: 1 }]);
  const removeItem = (idx: number) => setItems((prev) => prev.filter((_, i) => i !== idx));

  const submit = () =>
    start(async () => {
      setError(null);
      try {
        await createDeliveryTicket(patientId, {
          delivery_date: deliveryDate || null,
          delivery_method: (deliveryMethod || null) as DeliveryMethod | null,
          tracking_number: trackingNumber || null,
          extra_fields: extraFields,
          items,
        });
        setCreating(false);
        setDeliveryDate("");
        setTrackingNumber("");
        setExtraFields({});
        setItems([{ description: "", qty: 1 }]);
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not create ticket");
      }
    });

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-zinc-900">Delivery tickets</h2>
        {/* Any active user may create a ticket — whoever is present for the
            delivery records it, not just the patient's assigned rep. */}
        {!creating && (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="min-h-10 rounded-lg bg-zinc-900 px-4 text-sm font-semibold text-white hover:bg-zinc-800"
          >
            + Generate delivery ticket
          </button>
        )}
      </div>

      {creating && (
        <div className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4">
          {error && (
            <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              {error}
            </p>
          )}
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

          {fieldDefs.map((f) => (
            <label key={f.field_key} className="block text-xs font-medium text-zinc-700">
              {f.label}
              {f.required && <span className="text-red-500"> *</span>}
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
            <p className="text-xs font-medium uppercase text-zinc-400">Items delivered</p>
            <div className="mt-1.5 space-y-2">
              {items.map((item, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-2 gap-2 rounded-md border border-zinc-200 p-2 sm:grid-cols-6"
                >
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
                        updateItem(idx, {
                          new_or_rental: (e.target.value || null) as NewOrRental | null,
                        })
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

          <div className="flex gap-2 border-t border-zinc-100 pt-3">
            <button
              type="button"
              disabled={pending}
              onClick={submit}
              className="min-h-10 rounded-lg bg-zinc-900 px-4 text-sm font-semibold text-white hover:bg-zinc-800 disabled:opacity-50"
            >
              {pending ? "Creating…" : "Create ticket"}
            </button>
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="min-h-10 rounded-lg border border-zinc-300 px-4 text-sm font-medium text-zinc-700"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {tickets.length === 0 && !creating ? (
        <p className="rounded-md border border-dashed border-zinc-300 bg-white px-4 py-6 text-center text-sm text-zinc-500">
          No delivery tickets yet.
        </p>
      ) : (
        <div className="space-y-3">
          {tickets.map((t) => (
            <DeliveryTicketCard
              key={t.id}
              ticket={t}
              canEdit={canCreate || t.created_by === currentUserId}
            />
          ))}
        </div>
      )}
    </section>
  );
}
