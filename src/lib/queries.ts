import type { SupabaseClient } from "@supabase/supabase-js";
import type { Task, Patient, AppUser, PayerTypeRecord } from "@/lib/db-types";
import { mergePayerTypes } from "@/lib/payer-types";

type SB = SupabaseClient;

export type LatestNoteSummary = {
  body: string;
  author_name: string | null;
  created_at: string;
};

export type TaskWithLatestNote = Task & {
  latest_note: LatestNoteSummary | null;
};

/** Newest note per task (one row per task_id). Graceful if task_notes missing. */
async function fetchLatestNotesByTaskIds(
  supabase: SB,
  taskIds: string[],
): Promise<Map<string, LatestNoteSummary>> {
  const byTask = new Map<string, LatestNoteSummary>();
  if (taskIds.length === 0) return byTask;

  const { data, error } = await supabase
    .from("task_notes")
    .select("task_id, body, created_at, author:app_users!author_id(full_name)")
    .in("task_id", taskIds)
    .order("created_at", { ascending: false });

  if (error) {
    const msg = error.message.toLowerCase();
    if (
      msg.includes("task_notes") &&
      (msg.includes("does not exist") || msg.includes("could not find"))
    ) {
      return byTask;
    }
    throw error;
  }

  type Row = {
    task_id: string;
    body: string;
    created_at: string;
    author: { full_name: string | null } | null;
  };

  for (const row of (data ?? []) as unknown as Row[]) {
    if (byTask.has(row.task_id)) continue;
    byTask.set(row.task_id, {
      body: row.body,
      author_name: row.author?.full_name ?? null,
      created_at: row.created_at,
    });
  }
  return byTask;
}

function attachLatestNotes<T extends { id: string }>(
  rows: T[],
  notesByTask: Map<string, LatestNoteSummary>,
): (T & { latest_note: LatestNoteSummary | null })[] {
  return rows.map((row) => ({
    ...row,
    latest_note: notesByTask.get(row.id) ?? null,
  }));
}

export { isUserInvolvedOnPatient as isPatientAssignedToUser } from "@/lib/task-permissions";

export async function fetchPatientWithTasks(supabase: SB, patientId: string) {
  const [{ data: patient }, { data: tasks }, { data: payers }, { data: users }] =
    await Promise.all([
      supabase.from("patients").select("*").eq("id", patientId).maybeSingle(),
      supabase.from("tasks").select("*").eq("patient_id", patientId).order("order_index"),
      supabase.from("payers").select("*"),
      supabase.from("app_users").select("*"),
    ]);
  const taskList = (tasks ?? []) as Task[];
  const notesByTask = await fetchLatestNotesByTaskIds(
    supabase,
    taskList.map((t) => t.id),
  );

  return {
    patient: patient as Patient | null,
    tasks: attachLatestNotes(taskList, notesByTask),
    payers: payers ?? [],
    users: (users ?? []) as AppUser[],
  };
}

export async function fetchPayerTypes(supabase: SB): Promise<PayerTypeRecord[]> {
  try {
    const { data, error } = await supabase
      .from("payer_types")
      .select("code, display_name, sort_order")
      .order("sort_order")
      .order("display_name");
    if (error) throw error;
    return mergePayerTypes((data ?? []) as PayerTypeRecord[]);
  } catch {
    return mergePayerTypes([]);
  }
}

export function computeNextStep(tasks: Task[]) {
  const required = tasks
    .filter((t) => t.required && t.status !== "APPROVED")
    .sort((a, b) => a.order_index - b.order_index);
  return required[0] ?? null;
}

/**
 * Unread in-app notification count for the current user. RLS scopes the
 * rows to the recipient. Returns 0 if the table isn't migrated yet, so the
 * header bell degrades gracefully before 0014 is applied.
 */
export async function fetchUnreadNotificationCount(supabase: SB): Promise<number> {
  try {
    const { count, error } = await supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .is("read_at", null);
    if (error) throw error;
    return count ?? 0;
  } catch {
    return 0;
  }
}
