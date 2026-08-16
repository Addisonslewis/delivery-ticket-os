import { requireUser } from "@/lib/server-helpers";
import { fetchResolvedTicketBoard, fetchTicketBoard } from "./delivery-ticket-actions";
import { TicketBoard } from "./components/TicketBoard";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const { profile } = await requireUser();
  const [active, resolved] = await Promise.all([
    fetchTicketBoard(),
    fetchResolvedTicketBoard(),
  ]);

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div>
          <h1 className="text-xl font-semibold text-zinc-900">
            {profile.roles?.includes("OFFICE") ? "Priority worklist" : "Your patients"}
          </h1>
          <p className="text-sm text-zinc-500">
            {profile.roles?.includes("OFFICE")
              ? "Every patient with something outstanding — unsigned or unresolved delivery tickets — sorted by urgency."
              : "Patients assigned to you or delivered by you."}
          </p>
        </div>
        <TicketBoard active={active} resolved={resolved} />
      </section>
    </div>
  );
}
