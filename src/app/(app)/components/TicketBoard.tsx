"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { TICKET_STATUS_CLASS, TICKET_STATUS_LABEL } from "@/lib/delivery-ticket-format";
import { logDeliveryTicketFollowup, type TicketBoardRow } from "../delivery-ticket-actions";

function formatDate(d: string | null) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function relativeDays(d: string) {
  const days = Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "1 day ago";
  return `${days} days ago`;
}

function GroupTable({
  title,
  description,
  rows,
  showOutcome,
}: {
  title: string;
  description: string;
  rows: TicketBoardRow[];
  showOutcome: boolean;
}) {
  if (rows.length === 0) return null;

  return (
    <div className="space-y-2">
      <div>
        <h3 className="text-base font-semibold text-zinc-900">{title}</h3>
        <p className="text-sm text-zinc-500">{description}</p>
      </div>
      <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
        <table className="w-full min-w-[52rem] text-sm">
          <thead className="bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500">
            <tr>
              <th className="px-3 py-2.5">Patient</th>
              <th className="px-3 py-2.5">Insurance</th>
              <th className="px-3 py-2.5">Ticket</th>
              <th className="px-3 py-2.5">Signed</th>
              <th className="px-3 py-2.5">Submitted</th>
              {showOutcome ? (
                <th className="px-3 py-2.5">Outcome</th>
              ) : (
                <th className="px-3 py-2.5">Follow-up</th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {rows.map((row) => (
              <Row key={row.ticket?.id ?? row.patientId} row={row} showOutcome={showOutcome} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Row({ row, showOutcome }: { row: TicketBoardRow; showOutcome: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [logging, setLogging] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submitFollowup = () =>
    start(async () => {
      setError(null);
      if (!row.ticket) return;
      try {
        await logDeliveryTicketFollowup(row.ticket.id, row.patientId, note);
        setLogging(false);
        setNote("");
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not log follow-up");
      }
    });

  return (
    <>
      <tr className="hover:bg-zinc-50">
        <td className="px-3 py-2.5">
          <Link
            href={`/patients/${row.patientId}`}
            className="font-medium text-zinc-900 hover:underline"
          >
            {row.patientName}
          </Link>
        </td>
        <td className="px-3 py-2.5 text-zinc-600">{row.payerName ?? "—"}</td>
        <td className="px-3 py-2.5">
          {row.ticket ? (
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs text-zinc-500">
                {row.ticket.ticketNumber ?? "—"}
              </span>
              <span
                className={
                  "rounded px-1.5 py-0.5 text-[11px] font-medium " +
                  TICKET_STATUS_CLASS[row.ticket.status]
                }
              >
                {TICKET_STATUS_LABEL[row.ticket.status]}
              </span>
            </div>
          ) : (
            <span className="text-xs italic text-zinc-400">No ticket yet</span>
          )}
        </td>
        <td className="px-3 py-2.5 text-zinc-600">{formatDate(row.ticket?.signedAt ?? null)}</td>
        <td className="px-3 py-2.5 text-zinc-600">
          {formatDate(row.ticket?.submittedAt ?? null)}
        </td>
        {showOutcome ? (
          <td className="px-3 py-2.5">
            {row.ticket?.resolutionOutcome === "PAID" && (
              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800">
                Paid
              </span>
            )}
            {row.ticket?.resolutionOutcome === "DENIED" && (
              <span className="rounded bg-red-100 px-1.5 py-0.5 text-[11px] font-medium text-red-800">
                Denied
              </span>
            )}
            {row.ticket?.resolutionOutcome === "PARTIAL" && (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                Partial
              </span>
            )}
            {row.ticket?.resolutionOutcome === "WRITTEN_OFF" && (
              <span className="rounded bg-zinc-200 px-1.5 py-0.5 text-[11px] font-medium text-zinc-700">
                Written off
              </span>
            )}
          </td>
        ) : (
          <td className="px-3 py-2.5">
            {row.ticket ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-zinc-600">
                  {row.ticket.lastFollowup ? (
                    <>
                      {relativeDays(row.ticket.lastFollowup.at)}
                      {row.ticket.lastFollowup.note && (
                        <span className="text-zinc-400"> — “{row.ticket.lastFollowup.note}”</span>
                      )}
                    </>
                  ) : row.ticket.status === "SUBMITTED" ? (
                    <span className="text-amber-700">Never followed up</span>
                  ) : (
                    "—"
                  )}
                </span>
                {row.ticket.status === "SUBMITTED" && !logging && (
                  <button
                    type="button"
                    onClick={() => setLogging(true)}
                    className="shrink-0 rounded border border-zinc-300 px-2 py-0.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                  >
                    Log follow-up
                  </button>
                )}
              </div>
            ) : (
              <span className="text-zinc-300">—</span>
            )}
          </td>
        )}
      </tr>
      {logging && (
        <tr>
          <td colSpan={6} className="bg-amber-50/60 px-3 py-2.5">
            {error && <p className="mb-1 text-xs text-red-700">{error}</p>}
            <div className="flex flex-wrap items-center gap-2">
              <input
                autoFocus
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="What did they say? e.g. “Anthem says still processing”"
                className="min-w-[16rem] flex-1 rounded-md border border-zinc-300 px-2 py-1.5 text-sm"
              />
              <button
                type="button"
                disabled={pending || !note.trim()}
                onClick={submitFollowup}
                className="min-h-8 rounded-md bg-amber-500 px-3 text-xs font-semibold text-white hover:bg-amber-400 disabled:opacity-50"
              >
                {pending ? "Saving…" : "Save"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLogging(false);
                  setNote("");
                }}
                className="min-h-8 rounded-md border border-zinc-300 px-3 text-xs font-medium text-zinc-700"
              >
                Cancel
              </button>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

export function TicketBoard({
  active,
  resolved,
}: {
  active: TicketBoardRow[];
  resolved: TicketBoardRow[];
}) {
  const [showPast, setShowPast] = useState(false);

  const referral = active.filter((r) => r.intakeType === "REFERRAL");
  const direct = active.filter((r) => r.intakeType === "DIRECT");
  const referralResolved = resolved.filter((r) => r.intakeType === "REFERRAL");
  const directResolved = resolved.filter((r) => r.intakeType === "DIRECT");

  return (
    <div className="space-y-6">
      {active.length === 0 ? (
        <p className="rounded-md border border-dashed border-zinc-300 bg-white px-4 py-6 text-center text-sm text-zinc-500">
          Nothing outstanding right now.
        </p>
      ) : (
        <>
          <GroupTable
            title="Insurance Authorization"
            description="Referral patients — prior authorization applies."
            rows={referral}
            showOutcome={false}
          />
          <GroupTable
            title="Deployed / Pre-Authorization"
            description="Served directly in the field, no prior authorization."
            rows={direct}
            showOutcome={false}
          />
        </>
      )}

      {resolved.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setShowPast((s) => !s)}
            className="text-sm font-medium text-zinc-600 underline decoration-zinc-300 underline-offset-2 hover:text-zinc-900"
          >
            {showPast ? "Hide" : "Show"} past tickets ({resolved.length})
          </button>
          {showPast && (
            <div className="mt-3 space-y-6">
              <GroupTable
                title="Insurance Authorization — resolved"
                description="Referral patients, closed out."
                rows={referralResolved}
                showOutcome
              />
              <GroupTable
                title="Deployed / Pre-Authorization — resolved"
                description="Direct patients, closed out."
                rows={directResolved}
                showOutcome
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
