"use client";

import { useEffect, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import type { LatestNoteSummary } from "@/lib/queries";
import type { AppUser, Task } from "@/lib/db-types";
import type { PatientAssignment } from "@/lib/task-permissions";
import { canShowMarkDone } from "@/lib/task-permissions";
import { submitMarkDone, fetchTaskNotes, addTaskNote, type TaskNote } from "./actions";

type TaskActionsProps = {
  task: Task;
  profile: AppUser;
  patient: PatientAssignment;
  layout?: "card" | "table" | "patient-table" | "patient-card";
  /** Patient layouts: panel rendered in an expanded row/card section by the parent. */
  embeddedPanel?: "notes" | null;
  onEmbeddedPanelChange?: (panel: "notes" | null) => void;
  /** When set, workflow + embedded panels render into this container (patient table row). */
  expansionContainer?: HTMLElement | null;
};

export function TaskActions({
  task,
  profile,
  patient,
  layout = "table",
  embeddedPanel = null,
  onEmbeddedPanelChange,
  expansionContainer,
}: TaskActionsProps) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [showNotes, setShowNotes] = useState(false);
  const [notes, setNotes] = useState<TaskNote[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isCard = layout === "card" || layout === "patient-card";
  const isPatientEmbed = layout === "patient-table" || layout === "patient-card";
  const showMarkDone = canShowMarkDone(profile, patient, task);

  useEffect(() => {
    if (!isPatientEmbed) return;
    if (embeddedPanel !== "notes") return;
    start(async () => {
      const rows = await fetchTaskNotes(task.id);
      setNotes(rows);
    });
  }, [embeddedPanel, task.id, isPatientEmbed]);

  useEffect(() => {
    if (isPatientEmbed) return;
    if (!showNotes) return;
    start(async () => {
      const rows = await fetchTaskNotes(task.id);
      setNotes(rows);
    });
  }, [showNotes, task.id, isPatientEmbed]);

  useEffect(() => {
    if (isPatientEmbed) return;
    if (!showNotes) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowNotes(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [showNotes]);

  const onAddNote = (body: string, onDone: () => void) =>
    start(async () => {
      setError(null);
      try {
        await addTaskNote(task.id, body);
        const rows = await fetchTaskNotes(task.id);
        setNotes(rows);
        onDone();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not save note");
      }
    });

  const afterMutation = () => router.refresh();

  const onMarkDone = () =>
    start(async () => {
      setError(null);
      try {
        await submitMarkDone(task.id);
        afterMutation();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not mark done");
      }
    });

  const patientExpansionBody = (
    <div className={"space-y-3 " + (expansionContainer ? "" : "border-t border-zinc-100 pt-3")}>
      {embeddedPanel === "notes" && (
        <NotesMenu
          notes={notes}
          pending={pending}
          isCard={false}
          embedded
          onClose={() => onEmbeddedPanelChange?.(null)}
          onAddNote={onAddNote}
        />
      )}
    </div>
  );

  const hasPatientExpansionContent = embeddedPanel === "notes";

  const patientExpansion =
    isPatientEmbed &&
    hasPatientExpansionContent &&
    (layout === "patient-card" || expansionContainer)
      ? patientExpansionBody
      : null;

  return (
    <div
      className={
        "relative flex w-full flex-col " +
        (isCard ? "items-stretch gap-3" : "items-end gap-1.5")
      }
    >
      {error && (
        <p className="w-full rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}

      <div
        className={
          "flex w-full flex-wrap " +
          (isCard ? "justify-stretch gap-2" : "justify-end gap-1")
        }
      >
        {showMarkDone && (
          <ActionButton
            disabled={pending}
            label="Mark done"
            tone="primary-amber"
            fullWidth={isCard}
            compact={!isCard}
            onClick={onMarkDone}
          />
        )}
        <ActionButton
          disabled={pending}
          label="Notes"
          tone="secondary"
          fullWidth={isCard}
          compact={!isCard}
          onClick={() => {
            if (isPatientEmbed && onEmbeddedPanelChange) {
              onEmbeddedPanelChange(embeddedPanel === "notes" ? null : "notes");
              return;
            }
            setShowNotes((s) => !s);
          }}
        />
      </div>

      {!isPatientEmbed && showNotes && (
        <>
          <button
            type="button"
            aria-label="Close notes"
            className="fixed inset-0 z-40 bg-black/30 lg:hidden"
            onClick={() => setShowNotes(false)}
          />
          <NotesMenu
            notes={notes}
            pending={pending}
            isCard={isCard}
            onClose={() => setShowNotes(false)}
            onAddNote={onAddNote}
          />
        </>
      )}
      {patientExpansion &&
        (layout === "patient-card"
          ? patientExpansion
          : expansionContainer && createPortal(patientExpansion, expansionContainer))}
    </div>
  );
}

export function TaskNoteCell({
  latestNote,
  variant = "table",
}: {
  latestNote?: LatestNoteSummary | null;
  variant?: "table" | "card";
}) {
  const body = latestNote?.body?.trim();
  if (!body) {
    return (
      <span className={variant === "card" ? "text-sm text-zinc-400" : "text-xs text-zinc-400"}>
        No notes yet
      </span>
    );
  }
  const authorSuffix = latestNote?.author_name ? ` — ${latestNote.author_name}` : "";
  return (
    <p
      className={
        (variant === "card" ? "text-sm " : "text-xs ") +
        "line-clamp-2 break-words text-zinc-700"
      }
      title={body + authorSuffix}
    >
      {body}
    </p>
  );
}

const TONES = {
  "primary-blue": "bg-blue-600 text-white hover:bg-blue-500 active:bg-blue-700",
  "primary-amber": "bg-amber-500 text-white hover:bg-amber-400 active:bg-amber-600",
  "primary-green": "bg-emerald-600 text-white hover:bg-emerald-500 active:bg-emerald-700",
  secondary:
    "border border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50 active:bg-zinc-100",
} as const;

function ActionButton({
  label,
  tone,
  disabled,
  fullWidth,
  compact,
  onClick,
}: {
  label: string;
  tone: keyof typeof TONES;
  disabled: boolean;
  fullWidth?: boolean;
  compact?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={
        "inline-flex items-center justify-center rounded-md font-semibold transition disabled:opacity-50 " +
        (compact ? "min-h-8 px-2.5 py-1 text-xs" : "min-h-11 rounded-lg px-4 py-2.5 text-sm") +
        " " +
        TONES[tone] +
        (fullWidth ? " w-full flex-1 sm:flex-none sm:min-w-[7rem]" : compact ? " min-w-[4.5rem]" : " min-w-[5.5rem]")
      }
    >
      {label}
    </button>
  );
}

function popoverClass(isCard: boolean, embedded?: boolean) {
  if (embedded) {
    return "w-full rounded-lg border border-zinc-200 bg-zinc-50/80 p-3";
  }
  const base = "z-50 rounded-lg border border-zinc-200 bg-white shadow-xl ";
  if (isCard) {
    return (
      base +
      "fixed inset-x-3 bottom-3 max-h-[min(70vh,32rem)] overflow-y-auto p-4"
    );
  }
  // Table: open to the left so the panel stays in-row and doesn't cover the row below.
  return base + "absolute right-full top-0 mr-2 max-h-80 overflow-y-auto p-3 w-72";
}

function NotesMenu({
  notes,
  pending,
  isCard,
  embedded,
  onClose,
  onAddNote,
}: {
  notes: TaskNote[] | null;
  pending: boolean;
  isCard: boolean;
  embedded?: boolean;
  onClose: () => void;
  onAddNote: (body: string, onDone: () => void) => void;
}) {
  const [draft, setDraft] = useState("");
  const canSave = draft.trim().length > 0 && !pending;

  if (embedded) {
    return (
      <div className={popoverClass(isCard, true)} role="dialog" aria-label="Notes">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-zinc-900">Notes</span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-zinc-200 px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
          >
            Close
          </button>
        </div>
        <div className="mt-3 flex flex-col gap-3 lg:flex-row lg:items-start">
          <div className="flex shrink-0 flex-col gap-2 lg:w-64">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={2}
              placeholder="Add a note…"
              className="w-full resize-y rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-xs shadow-sm"
            />
            <button
              type="button"
              disabled={!canSave}
              onClick={() => onAddNote(draft, () => setDraft(""))}
              className="inline-flex min-h-8 w-full items-center justify-center rounded-md bg-blue-600 px-3 text-xs font-semibold text-white transition hover:bg-blue-500 disabled:opacity-50"
            >
              Add note
            </button>
          </div>
          <div className="min-w-0 flex-1">
            {notes === null ? (
              <p className="text-xs text-zinc-500">Loading…</p>
            ) : notes.length === 0 ? (
              <p className="text-xs text-zinc-500">No notes yet.</p>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {notes.map((n) => (
                  <li
                    key={n.id}
                    className="max-w-md rounded-md border border-zinc-200 bg-white p-2 text-xs"
                  >
                    <p className="whitespace-pre-wrap break-words text-zinc-800">{n.body}</p>
                    <div className="mt-0.5 text-[10px] text-zinc-500">
                      {n.author_name ?? "Unknown"} · {new Date(n.created_at).toLocaleString()}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={popoverClass(isCard)} role="dialog" aria-label="Notes">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-zinc-900">Notes</span>
        <button
          type="button"
          onClick={onClose}
          className={
            "rounded-md border border-zinc-200 text-sm font-medium text-zinc-700 hover:bg-zinc-50 " +
            (isCard ? "min-h-10 rounded-lg px-3" : "px-2 py-1 text-xs")
          }
        >
          Close
        </button>
      </div>

      <div className={"space-y-2 " + (isCard ? "mt-3" : "mt-2")}>
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={isCard ? 3 : 2}
          placeholder="Add a note…"
          className={
            "w-full resize-y rounded-md border border-zinc-300 bg-white shadow-sm " +
            (isCard ? "px-3 py-2 text-sm" : "px-2 py-1.5 text-xs")
          }
        />
        <button
          type="button"
          disabled={!canSave}
          onClick={() => onAddNote(draft, () => setDraft(""))}
          className={
            "inline-flex w-full items-center justify-center rounded-md bg-blue-600 font-semibold text-white transition hover:bg-blue-500 disabled:opacity-50 " +
            (isCard ? "min-h-10 px-4 text-sm" : "min-h-8 px-3 text-xs")
          }
        >
          Add note
        </button>
      </div>

      {notes === null ? (
        <p className={"text-zinc-500 " + (isCard ? "mt-4 text-sm" : "mt-2 text-xs")}>Loading…</p>
      ) : notes.length === 0 ? (
        <p className={"text-zinc-500 " + (isCard ? "mt-4 text-sm" : "mt-2 text-xs")}>No notes yet.</p>
      ) : (
        <ul className={"mt-2 " + (isCard ? "mt-4 space-y-3" : "space-y-2")}>
          {notes.map((n) => (
            <li
              key={n.id}
              className={
                "rounded-md border border-zinc-100 bg-zinc-50 " +
                (isCard ? "p-3 text-sm" : "p-2 text-xs")
              }
            >
              <p className="whitespace-pre-wrap break-words text-zinc-800">{n.body}</p>
              <div className="mt-0.5 text-[10px] text-zinc-500">
                {n.author_name ?? "Unknown"} · {new Date(n.created_at).toLocaleString()}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
