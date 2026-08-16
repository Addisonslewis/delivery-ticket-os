import type { DeliveryTicketStatus } from "@/lib/db-types";

export const TICKET_STATUS_LABEL: Record<DeliveryTicketStatus, string> = {
  DRAFT: "Draft",
  SIGNED: "Signed",
  PREPPED_FOR_INSURANCE: "Prepped for insurance",
  SUBMITTED: "Submitted",
  REJECTED: "Rejected by insurance",
  RESOLVED: "Resolved",
};

export const TICKET_STATUS_CLASS: Record<DeliveryTicketStatus, string> = {
  DRAFT: "bg-zinc-100 text-zinc-700",
  SIGNED: "bg-blue-100 text-blue-800",
  PREPPED_FOR_INSURANCE: "bg-amber-100 text-amber-800",
  SUBMITTED: "bg-violet-100 text-violet-800",
  REJECTED: "bg-red-100 text-red-800",
  RESOLVED: "bg-emerald-100 text-emerald-800",
};

export const TICKET_STATUS_ORDER: DeliveryTicketStatus[] = [
  "DRAFT",
  "SIGNED",
  "PREPPED_FOR_INSURANCE",
  "SUBMITTED",
  "REJECTED",
  "RESOLVED",
];
