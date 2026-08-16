import { requireUser } from "@/lib/server-helpers";
import type { AppUser, Payer } from "@/lib/db-types";
import { fetchActiveDeliveryTicketFieldDefs } from "../../delivery-ticket-actions";
import { NewDeliveryTicketForm } from "./NewDeliveryTicketForm";

export const dynamic = "force-dynamic";

export default async function NewDeliveryTicketPage() {
  const { supabase, profile } = await requireUser();
  const [{ data: payers }, { data: users }, fieldDefs] = await Promise.all([
    supabase.from("payers").select("*").order("name"),
    // REP-only: office staff aren't a patient's rep, and someone can hold
    // both roles, so filtering by role (not "not office") keeps this
    // meaning "assignable rep" — matches the same fix on /patients.
    supabase
      .from("app_users")
      .select("*")
      .eq("active", true)
      .contains("roles", ["REP"])
      .order("full_name"),
    fetchActiveDeliveryTicketFieldDefs(),
  ]);

  return (
    <div className="max-w-2xl space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-zinc-900">Generate delivery ticket</h1>
        <p className="mt-1 text-sm text-zinc-500">
          The field flow: meet the patient, fill this out with them, have
          them sign it. Submitting creates their patient record (with the
          standard checklist) and this ticket together — no separate
          &quot;create patient&quot; step needed. Already have a patient on
          file? Add a ticket from their patient page instead.
        </p>
      </div>
      <NewDeliveryTicketForm
        payers={(payers ?? []) as Payer[]}
        users={(users ?? []) as AppUser[]}
        currentUserId={profile.id}
        fieldDefs={fieldDefs}
      />
    </div>
  );
}
