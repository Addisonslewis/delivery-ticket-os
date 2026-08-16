"use client";

import { useActionState, useMemo, useState } from "react";
import type { AppUser, Payer } from "@/lib/db-types";
import { createPatient, type CreatePatientState } from "../../actions";

export function NewPatientForm({
  payers,
  users,
  currentUserId,
}: {
  payers: Payer[];
  users: AppUser[];
  currentUserId: string;
}) {
  const reps = useMemo(
    () => users.filter((u) => u.roles?.includes("REP") || u.roles?.includes("OFFICE")),
    [users],
  );

  const [repId, setRepId] = useState<string>(currentUserId);
  const [state, formAction, pending] = useActionState<CreatePatientState, FormData>(
    createPatient,
    null,
  );

  return (
    <form action={formAction} className="space-y-3 rounded-lg border border-zinc-200 bg-white p-5">
      {state?.error && (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
        >
          {state.error}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="First name" name="first_name" required />
        <Field label="Last name" name="last_name" required />
      </div>
      <Field label="Birth date" name="birth_date" type="date" required />
      <Field label="Referral source" name="referral_source" />
      <Field label="Drive folder URL" name="drive_folder_url" type="url" />

      <Select label="Payer" name="payer_id" required>
        <option value="">Select a payer…</option>
        {payers.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} ({p.type})
          </option>
        ))}
      </Select>

      <label className="block">
        <span className="text-xs font-medium text-zinc-700">Assigned rep</span>
        <select
          name="assigned_rep_id"
          value={repId}
          onChange={(e) => setRepId(e.target.value)}
          className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">— unassigned —</option>
          {reps.map((u) => (
            <option key={u.id} value={u.id}>
              {u.full_name} ({u.roles?.join("/")})
            </option>
          ))}
        </select>
      </label>

      <div className="flex justify-end gap-2 pt-2">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending ? "Creating…" : "Create patient + tasks"}
        </button>
      </div>
    </form>
  );
}

function Field({
  label,
  name,
  required,
  type = "text",
}: {
  label: string;
  name: string;
  required?: boolean;
  type?: string;
}) {
  return (
    <label className="block">
      <span className="text-xs font-medium text-zinc-700">{label}</span>
      <input
        type={type}
        name={name}
        required={required}
        className="mt-1 w-full rounded-md border border-zinc-300 px-3 py-2 text-sm"
      />
    </label>
  );
}

function Select({
  label,
  name,
  required,
  defaultValue,
  children,
}: {
  label: string;
  name: string;
  required?: boolean;
  defaultValue?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-xs font-medium text-zinc-700">{label}</span>
      <select
        name={name}
        required={required}
        defaultValue={defaultValue}
        className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm"
      >
        {children}
      </select>
    </label>
  );
}
