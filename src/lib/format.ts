import type { TaskStatus, ResponsibleRole } from "@/lib/db-types";

export const STATUS_LABEL: Record<TaskStatus, string> = {
  NOT_STARTED: "Not started",
  IN_PROGRESS: "In progress",
  AWAITING_SIGNATURE: "Awaiting signature",
  DONE_PENDING_REVIEW: "Pending review",
  APPROVED: "Approved",
  BLOCKED: "Blocked",
};

export const STATUS_CLASS: Record<TaskStatus, string> = {
  NOT_STARTED: "bg-zinc-100 text-zinc-700",
  IN_PROGRESS: "bg-blue-100 text-blue-800",
  AWAITING_SIGNATURE: "bg-violet-100 text-violet-800",
  DONE_PENDING_REVIEW: "bg-amber-100 text-amber-800",
  APPROVED: "bg-emerald-100 text-emerald-800",
  BLOCKED: "bg-red-100 text-red-800",
};

/** Safe labels when DB has a status the deployed app does not know yet. */
export function getTaskStatusLabel(status: string): string {
  if (status in STATUS_LABEL) {
    return STATUS_LABEL[status as TaskStatus];
  }
  return status.replace(/_/g, " ").toLowerCase();
}

export function getTaskStatusClass(status: string): string {
  if (status in STATUS_CLASS) {
    return STATUS_CLASS[status as TaskStatus];
  }
  return "bg-zinc-100 text-zinc-700";
}

export const ROLE_LABEL: Record<ResponsibleRole, string> = {
  DOCTOR: "Doctor",
  PT: "PT",
  REP: "Rep",
  FRONT_DESK: "Front desk",
  OFFICE: "Office",
};

export function isOverdue(due: string | null) {
  if (!due) return false;
  const d = new Date(due + "T00:00:00");
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return d.getTime() < today.getTime();
}

export function formatBirthDate(d: string | null) {
  if (!d) return "—";
  return new Date(d + "T00:00:00").toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatDate(d: string | null) {
  if (!d) return "—";
  return new Date(d + "T00:00:00").toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}
