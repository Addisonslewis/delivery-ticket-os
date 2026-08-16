import Link from "next/link";
import { requireUser, hasRole } from "@/lib/server-helpers";
import { PatientListSection } from "./PatientListSection";
import { type PatientListRow } from "./PatientTable";

export const dynamic = "force-dynamic";

export default async function PatientsListPage({
  searchParams,
}: {
  searchParams: Promise<{ rep?: string; q?: string }>;
}) {
  const { supabase, profile } = await requireUser();
  const { rep: repFilter, q } = await searchParams;
  const isOffice = hasRole(profile, "OFFICE");
  const searchTerm = (q ?? "").trim();

  // RLS already scopes rows to what this user may see (own patients for a
  // REP, everything for OFFICE) — the rep filter below is a pure display
  // convenience for office/management, not an access-control boundary.
  let query = supabase
    .from("patients")
    .select(
      `
      id, birth_date, first_name, last_name, status, created_at,
      assigned_rep_id,
      payer:payers ( name, type ),
      rep:app_users!patients_assigned_rep_id_fkey ( full_name )
    `,
    )
    .order("created_at", { ascending: false });

  if (isOffice && repFilter) {
    query = query.eq("assigned_rep_id", repFilter);
  }

  if (searchTerm) {
    // Strip anything outside name-safe characters before it goes into a
    // raw PostgREST filter string — RLS still gates the underlying rows
    // either way, this is just to keep the filter well-formed.
    const safe = searchTerm.replace(/[^a-zA-Z0-9\s'-]/g, "").trim();
    if (safe) {
      const pattern = `%${safe}%`;
      query = query.or(`first_name.ilike.${pattern},last_name.ilike.${pattern}`);
    }
  }

  const [{ data: patients }, { data: allReps }] = await Promise.all([
    query,
    // Office-only, and reps only — office staff don't have their own
    // caseload (they see everyone already), and a person can hold both
    // roles, so filtering to REP keeps this a rep-assignment picker, not
    // an "everyone" picker.
    isOffice
      ? supabase
          .from("app_users")
          .select("id, full_name")
          .contains("roles", ["REP"])
          .order("full_name")
      : Promise.resolve({ data: null }),
  ]);

  const rows = (patients ?? []) as unknown as PatientListRow[];

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-zinc-900">Patients</h1>
          <p className="text-sm text-zinc-500">
            {rows.length} patient{rows.length === 1 ? "" : "s"} visible to you.
          </p>
        </div>
        <Link
          href="/patients/new"
          className="inline-flex min-h-11 items-center justify-center rounded-lg bg-zinc-900 px-4 text-sm font-semibold text-white hover:bg-zinc-800"
        >
          + New patient
        </Link>
      </div>

      <form method="get" className="flex flex-wrap items-end gap-2">
        <label className="block text-sm">
          <span className="text-xs font-medium text-zinc-700">Search patients</span>
          <input
            type="search"
            name="q"
            defaultValue={q ?? ""}
            placeholder="Name…"
            className="mt-1 min-h-10 w-44 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm"
          />
        </label>
        {isOffice && allReps && allReps.length > 0 && (
          <label className="block text-sm">
            <span className="text-xs font-medium text-zinc-700">Filter by assigned rep</span>
            <select
              name="rep"
              defaultValue={repFilter ?? ""}
              className="mt-1 min-h-10 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm"
            >
              <option value="">All reps</option>
              {allReps.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name ?? u.id}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          type="submit"
          className="min-h-10 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
        >
          Filter
        </button>
        {(repFilter || q) && (
          <Link
            href="/patients"
            className="min-h-10 rounded-md px-3 py-1.5 text-sm text-zinc-500 underline decoration-zinc-300 underline-offset-2 hover:text-zinc-700"
          >
            Clear
          </Link>
        )}
      </form>

      <PatientListSection
        title={isOffice ? "All patients" : "My patients"}
        description={
          isOffice
            ? "Every patient in the system. Use the filter above to narrow to one rep's caseload."
            : "Patients assigned to you."
        }
        rows={rows}
      />
    </div>
  );
}
