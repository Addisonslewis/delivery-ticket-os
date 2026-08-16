"use client";

import { recordTicketPrinted } from "../../../../../delivery-ticket-actions";

export function PrintButton({ ticketId, patientId }: { ticketId: string; patientId: string }) {
  return (
    <button
      type="button"
      onClick={() => {
        void recordTicketPrinted(ticketId, patientId);
        window.print();
      }}
      className="min-h-10 rounded-lg bg-zinc-900 px-4 text-sm font-semibold text-white hover:bg-zinc-800"
    >
      Print / Save as PDF
    </button>
  );
}
