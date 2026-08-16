"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type {
  AppUser,
  DeliveryMethod,
  DeliveryTicketFieldDef,
  NewOrRental,
  Payer,
} from "@/lib/db-types";
import {
  createDeliveryTicket,
  createPatientWithDeliveryTicket,
  searchPatientsForDuplicateCheck,
  type DeliveryTicketItemInput,
  type PatientDuplicateMatch,
} from "../../delivery-ticket-actions";
import { formatBirthDate } from "@/lib/format";

export function NewDeliveryTicketForm({
  payers,
  users,
  currentUserId,
  fieldDefs,
}: {
  payers: Payer[];
  users: AppUser[];
  currentUserId: string;
  fieldDefs: DeliveryTicketFieldDef[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // Patient fields
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [payerId, setPayerId] = useState("");
  // Default to the current user only if they're actually a rep — an
  // OFFICE-only user filling this out shouldn't silently become the
  // assigned rep just because they're the one submitting the form.
  const [repId, setRepId] = useState(
    users.some((u) => u.id === currentUserId && u.roles?.includes("REP")) ? currentUserId : "",
  );
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [zip, setZip] = useState("");

  // Ticket fields
  const [deliveryDate, setDeliveryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod | "">("IN_PERSON");
  const [trackingNumber, setTrackingNumber] = useState("");
  const [extraFields, setExtraFields] = useState<Record<string, string>>({});
  const [items, setItems] = useState<DeliveryTicketItemInput[]>([{ description: "", qty: 1 }]);

  // Signature (optional — leave blank to save as draft)
  const [signatureName, setSignatureName] = useState("");
  const [relationship, setRelationship] = useState("Self");
  const [deliveredByName, setDeliveredByName] = useState("");

  // Duplicate-patient check: live search as first+last name are typed.
  const [matches, setMatches] = useState<PatientDuplicateMatch[]>([]);
  const [existingPatient, setExistingPatient] = useState<PatientDuplicateMatch | null>(null);
  const [dismissedSearch, setDismissedSearch] = useState(false);

  useEffect(() => {
    if (existingPatient) return;
    if (firstName.trim().length < 2 || lastName.trim().length < 2) {
      setMatches([]);
      return;
    }
    const handle = setTimeout(() => {
      searchPatientsForDuplicateCheck(firstName, lastName)
        .then(setMatches)
        .catch(() => setMatches([]));
    }, 350);
    return () => clearTimeout(handle);
  }, [firstName, lastName, existingPatient]);

  const useExistingPatient = (m: PatientDuplicateMatch) => {
    setExistingPatient(m);
    setMatches([]);
    setDismissedSearch(false);
  };

  const clearExistingPatient = () => {
    setExistingPatient(null);
    setDismissedSearch(true);
  };

  const updateItem = (idx: number, patch: Partial<DeliveryTicketItemInput>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };
  const addItem = () => setItems((prev) => [...prev, { description: "", qty: 1 }]);
  const removeItem = (idx: number) => setItems((prev) => prev.filter((_, i) => i !== idx));

  const ticketInput = {
    delivery_date: deliveryDate || null,
    delivery_method: (deliveryMethod || null) as DeliveryMethod | null,
    tracking_number: trackingNumber || null,
    extra_fields: extraFields,
    items,
  };
  const signature = signatureName.trim()
    ? { signatureName, relationship, deliveredByName }
    : undefined;

  const submit = () =>
    start(async () => {
      setError(null);

      if (existingPatient) {
        try {
          await createDeliveryTicket(existingPatient.id, ticketInput, signature);
          router.push(`/patients/${existingPatient.id}`);
        } catch (e) {
          setError(e instanceof Error ? e.message : "Could not create ticket");
        }
        return;
      }

      if (!firstName.trim() || !lastName.trim() || !birthDate || !payerId) {
        setError("First name, last name, birth date, and payer are required.");
        return;
      }
      try {
        const { patientId } = await createPatientWithDeliveryTicket({
          first_name: firstName,
          last_name: lastName,
          birth_date: birthDate,
          payer_id: payerId,
          assigned_rep_id: repId || null,
          email: email || null,
          phone: phone || null,
          address: address || null,
          city: city || null,
          state: state || null,
          zip: zip || null,
          ticket: ticketInput,
          signature,
        });
        router.push(`/patients/${patientId}`);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not create ticket");
      }
    });

  return (
    <div className="space-y-4 rounded-lg border border-zinc-200 bg-white p-5">
      {error && (
        <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}

      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
          Patient information
        </p>

        {existingPatient ? (
          <div className="mt-2 flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50/60 p-3">
            <div>
              <p className="text-sm font-semibold text-zinc-900">
                {existingPatient.last_name}, {existingPatient.first_name}
              </p>
              <p className="text-xs text-zinc-600">
                DOB {formatBirthDate(existingPatient.birth_date)} · {existingPatient.payer_name} ·
                already in the system — this ticket will attach to their existing record.
              </p>
            </div>
            <button
              type="button"
              onClick={clearExistingPatient}
              className="shrink-0 rounded-md border border-zinc-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
            >
              Not them / change
            </button>
          </div>
        ) : (
          <>
            <div className="mt-2 grid grid-cols-2 gap-3">
              <Field label="First name" value={firstName} onChange={setFirstName} required />
              <Field label="Last name" value={lastName} onChange={setLastName} required />
              <Field
                label="Birth date"
                type="date"
                value={birthDate}
                onChange={setBirthDate}
                required
              />
              <label className="block text-xs font-medium text-zinc-700">
                Payer <span className="text-red-500">*</span>
                <select
                  value={payerId}
                  onChange={(e) => setPayerId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select a payer…</option>
                  {payers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.type})
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-medium text-zinc-700">
                Assigned rep
                <select
                  value={repId}
                  onChange={(e) => setRepId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select a rep…</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.full_name}
                    </option>
                  ))}
                </select>
              </label>
              <Field label="Email" type="email" value={email} onChange={setEmail} />
              <Field label="Phone" value={phone} onChange={setPhone} />
              <Field label="Address" value={address} onChange={setAddress} />
              <Field label="City" value={city} onChange={setCity} />
              <div className="grid grid-cols-2 gap-2">
                <Field label="State" value={state} onChange={setState} />
                <Field label="Zip" value={zip} onChange={setZip} />
              </div>
            </div>

            {!dismissedSearch && matches.length > 0 && (
              <div className="mt-2 space-y-2 rounded-lg border border-amber-200 bg-amber-50/60 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-900">
                  Already in the system?
                </p>
                {matches.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-amber-200 bg-white px-3 py-2"
                  >
                    <p className="text-sm text-zinc-800">
                      Is this <span className="font-semibold">{m.first_name} {m.last_name}</span>,
                      DOB {formatBirthDate(m.birth_date)}, {m.payer_name}?
                    </p>
                    <button
                      type="button"
                      onClick={() => useExistingPatient(m)}
                      className="shrink-0 rounded-md bg-amber-500 px-2.5 py-1 text-xs font-semibold text-white hover:bg-amber-400"
                    >
                      Yes, use this patient
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => setDismissedSearch(true)}
                  className="text-xs text-zinc-500 underline decoration-zinc-300 underline-offset-2 hover:text-zinc-700"
                >
                  No, this is someone new
                </button>
              </div>
            )}
          </>
        )}
      </div>

      <div className="border-t border-zinc-100 pt-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
          Delivery ticket
        </p>
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <Field label="Delivery date" type="date" value={deliveryDate} onChange={setDeliveryDate} />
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
            <Field label="Tracking #" value={trackingNumber} onChange={setTrackingNumber} />
          )}
        </div>

        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {fieldDefs.map((f) => (
            <Field
              key={f.field_key}
              label={f.label + (f.required ? " *" : "")}
              value={extraFields[f.field_key] ?? ""}
              onChange={(v) => setExtraFields((prev) => ({ ...prev, [f.field_key]: v }))}
            />
          ))}
        </div>
      </div>

      <div className="border-t border-zinc-100 pt-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
          Items delivered
        </p>
        <div className="mt-2 space-y-2">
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

      <div className="border-t border-zinc-100 pt-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
          Patient signature (optional — leave blank to save as a draft and sign later)
        </p>
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Field label="Patient / designee name" value={signatureName} onChange={setSignatureName} />
          <Field label="Relationship to patient" value={relationship} onChange={setRelationship} />
          <Field
            label="Staff member's name"
            value={deliveredByName}
            onChange={setDeliveredByName}
          />
        </div>
        {signatureName.trim() && (
          <label className="mt-2 flex items-center gap-2 text-sm text-zinc-700">
            <input type="checkbox" checked readOnly className="size-4" />
            I acknowledge receipt of the item(s) listed above in good working condition.
          </label>
        )}
      </div>

      <div className="flex justify-end border-t border-zinc-100 pt-4">
        <button
          type="button"
          disabled={pending}
          onClick={submit}
          className="min-h-11 rounded-lg bg-zinc-900 px-5 text-sm font-semibold text-white hover:bg-zinc-800 disabled:opacity-50"
        >
          {pending
            ? "Creating…"
            : existingPatient
              ? signatureName.trim()
                ? "Sign ticket"
                : "Save draft ticket"
              : signatureName.trim()
                ? "Create patient & sign ticket"
                : "Create patient & save draft ticket"}
        </button>
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  required = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  required?: boolean;
}) {
  return (
    <label className="block text-xs font-medium text-zinc-700">
      {label} {required && <span className="text-red-500">*</span>}
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm"
      />
    </label>
  );
}
