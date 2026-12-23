// Making a document, and what the document lists say about one (medios-api ADR-030).
import { AI_TIMEOUT_MS, apiFetch } from "@/lib/api";
import { formatDateTime } from "./format";

export type DocumentItem = {
  id: string;
  type: string;
  title: string;
  version?: number | null;
  created_at?: string | null;
  updated_at?: string | null;
  ai_generated?: boolean | null;
  /** "hub" when it was made from the encounter form. */
  source?: string | null;
  amendments?: unknown[] | null;
};

export const makeDocument = (path: string, body: object) =>
  apiFetch<DocumentItem>(path, { method: "POST", body, timeoutMs: AI_TIMEOUT_MS });

const isHubPrescription = (d: DocumentItem) => d.type === "prescription" && d.source === "hub";

export function documentOrigin(d: DocumentItem): "AI draft" | "From the prescription" | null {
  if (d.ai_generated) return "AI draft";
  return isHubPrescription(d) ? "From the prescription" : null;
}

export function amendedLabel(d: DocumentItem): string | null {
  const n = d.amendments?.length ?? 0;
  return n ? `Amended ${n} time${n === 1 ? "" : "s"}` : null;
}

export function documentDetail(d: DocumentItem): string {
  const version = d.version ?? 1;
  const changed = version > 1 && d.updated_at;
  return `Version ${version} · ${changed ? `updated ${formatDateTime(d.updated_at)}` : formatDateTime(d.created_at)}`;
}

/** The prescription document is made and updated by the API when the encounter locks, so say what to expect. */
export function prescriptionNote(
  documents: DocumentItem[],
  encounter: { locked: boolean; addendumOpen: boolean; afterLockPending: boolean },
): string | null {
  const exists = documents.some(isHubPrescription);
  if (encounter.locked && encounter.afterLockPending) return "The prescription document is still being prepared.";
  if (encounter.locked)
    return exists
      ? null
      : "There is no prescription document. It is made when an encounter is completed; encounters completed before this was added do not have one.";
  if (exists && encounter.addendumOpen)
    return "The prescription document shows the medicines from before this addendum. It is updated when the addendum is finalised.";
  return exists ? null : "The prescription document is added here by itself when the encounter is completed.";
}
