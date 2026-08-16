import type { AppUser, ResponsibleRole, Task } from "@/lib/db-types";

const OPEN_REP_STATUSES = new Set<Task["status"]>([
  "NOT_STARTED",
  "IN_PROGRESS",
  "AWAITING_SIGNATURE",
]);

/** Final signature is collected outside the company (Doctor, PT). */
export function isExternalFinalSignature(role: ResponsibleRole) {
  return role === "DOCTOR" || role === "PT";
}

export type PatientAssignment = {
  assigned_rep_id: string | null;
};

function hasRole(profile: AppUser, role: AppUser["roles"][number]) {
  return profile.roles?.includes(role) ?? false;
}

/** User is the assigned rep on this patient. */
export function isUserInvolvedOnPatient(patient: PatientAssignment, userId: string) {
  return patient.assigned_rep_id === userId;
}

/** OFFICE sees/writes every patient; a REP owns only their own assigned patients. */
export function canWorkOnPatient(profile: AppUser, patient: PatientAssignment) {
  return hasRole(profile, "OFFICE") || patient.assigned_rep_id === profile.id;
}

/** Same bar as canWorkOnPatient — there's no separate reviewer tier anymore. */
export function canDoRepWorkflow(profile: AppUser, patient: PatientAssignment) {
  return canWorkOnPatient(profile, patient);
}

/** Save a document link; first link moves NOT_STARTED → IN_PROGRESS. */
export function canSaveTaskLink(
  profile: AppUser,
  patient: PatientAssignment,
  task: Pick<Task, "status">,
) {
  if (!OPEN_REP_STATUSES.has(task.status)) return false;
  return canWorkOnPatient(profile, patient);
}

/** Doctor/PT steps: assigned rep sent paperwork out for external signature. */
export function canShowSentForSignature(
  profile: AppUser,
  patient: PatientAssignment,
  task: Pick<Task, "status" | "responsible_role">,
) {
  if (task.status !== "IN_PROGRESS") return false;
  if (!isExternalFinalSignature(task.responsible_role)) return false;
  return canWorkOnPatient(profile, patient);
}

/** Rep or office marks a task done, moving it to pending review. Also
 *  reachable straight from NOT_STARTED now that there's no separate
 *  "Start task" click. */
export function canShowMarkDone(
  profile: AppUser,
  patient: PatientAssignment,
  task: Pick<Task, "status">,
) {
  if (
    task.status !== "NOT_STARTED" &&
    task.status !== "IN_PROGRESS" &&
    task.status !== "AWAITING_SIGNATURE"
  )
    return false;
  return canWorkOnPatient(profile, patient);
}

/** Status after "mark done" — completes the task directly. There's no
 *  separate reviewer role (just REP/OFFICE, and either can already do this
 *  step), so a distinct pending-review/approve stage was pure friction. */
export function markDoneNextStatus(): Task["status"] {
  return "APPROVED";
}
