// Pure helpers for the encounter hub: status lines, saved neurology results as text, and the addendum change log.
// Shapes follow medios-api docs/specs/encounter-hub.md.
import { LEVEL_NAMES, prettyId, subName } from "@/features/neuro/engine/labels";
import type { LocLevel } from "@/features/neuro/engine/types";
import type { Addendum } from "./lock";

// ---- Status lines on the hub ----
export type NeuroBrief = {
  revision: number;
  saved_at: string;
  has_findings: boolean;
  top_level: string | null;
  low_confidence: boolean | null;
};

const levelName = (level: string) => LEVEL_NAMES[level as LocLevel] ?? prettyId(level);

export function neuroStatus(neuro?: NeuroBrief | null): string {
  if (!neuro) return "Not started";
  if (neuro.top_level)
    return `Saved: ${levelName(neuro.top_level).toLowerCase()}${neuro.low_confidence ? ", low confidence" : ""}`;
  return neuro.has_findings ? "Findings saved" : "Started, no findings saved yet";
}

export function prescriptionStatus(count: number, noMedicines: boolean, locked: boolean): string {
  if (count > 0) return `${count} medicine${count === 1 ? "" : "s"}`;
  if (noMedicines) return "No medicines needed";
  return locked ? "None recorded" : "Nothing added yet. Needed before you can complete the encounter.";
}

// ---- Neurology results saved with the encounter ----
export type NeuroSupport = {
  localisation: { levels: { level: string; prob: number }[]; sub: string | null; low_confidence: boolean } | null;
  logics: { id: string; title: string; low_confidence: boolean; ranked: { dx: string; prob: number }[] }[];
  next_tests: { source: string; tests: string[] }[];
};

const percent = (p: number) => `${Math.round(p * 100)}%`;

/** Engine results as plain lines, worded like the API's documents. A low-confidence result always says so. */
export function neuroSupportLines(support?: NeuroSupport | null): string[] {
  if (!support) return [];
  const lines: string[] = [];
  const loc = support.localisation;
  if (loc) {
    const top = loc.levels.slice(0, 3).map((x) => `${levelName(x.level)} ${percent(x.prob)}`);
    const sub = loc.sub && loc.sub !== "no_call" ? `; sub-site ${subName(loc.sub)}` : "";
    lines.push(`Localisation${loc.low_confidence ? " (low confidence)" : ""}: ${top.join(", ")}${sub}`);
  }
  for (const logic of support.logics) {
    const ranked = logic.ranked.slice(0, 3).map((x) => `${prettyId(x.dx)} ${percent(x.prob)}`);
    lines.push(`${logic.title}${logic.low_confidence ? " (low confidence)" : ""}: ${ranked.join(", ")}`);
  }
  const tests = [...new Set(support.next_tests.flatMap((x) => x.tests))];
  if (tests.length) lines.push(`Tests suggested by the engine: ${tests.join("; ")}`);
  return lines;
}

// ---- Addenda and their change log ----
export type Change = {
  at: string | null;
  by: string | null;
  by_name: string | null;
  kind: string;
  label: string;
  action: "added" | "changed" | "removed";
  from: string | null;
  to: string | null;
};

// In the order the sections have on the encounter form.
const SECTION_TITLES: Record<string, string> = {
  encounter: "Encounter details",
  history: "Presenting complaints",
  vital: "Vital signs",
  examination: "Examination",
  background: "Background history",
  summary: "History summary",
  heart_workup: "Cardiovascular workup",
  ecg: "ECG",
  neurology: "Neurology",
  prescription: "Prescription",
  lab_report: "Lab reports",
  document: "Documents",
  file: "Files",
};

export const addendumTitle = (a: Pick<Addendum, "seq">) => (a.seq ? `Addendum ${a.seq}` : "Earlier reopening");

export const who = (name?: string | null) => name || "name not recorded";

export const isLongText = (text: string) => text.length > 240 || text.split("\n").length > 4;

/** One flat list, so an addendum with thousands of changes still scrolls well. */
export type AddendumRow =
  | { type: "addendum"; key: string; addendum: Addendum; expanded: boolean }
  | { type: "note"; key: string; note: "legacy" | "loading" | "error" | "empty" }
  | { type: "section"; key: string; title: string }
  | { type: "change"; key: string; change: Change };

export function addendumRows(
  addenda: Addendum[],
  openId: string | null,
  log: { changes?: Change[]; failed: boolean },
): AddendumRow[] {
  return addenda.flatMap((addendum): AddendumRow[] => {
    const expanded = addendum.id === openId;
    const row: AddendumRow = { type: "addendum", key: addendum.id, addendum, expanded };
    return expanded ? [row, ...logRows(addendum, log)] : [row];
  });
}

function logRows(addendum: Addendum, log: { changes?: Change[]; failed: boolean }): AddendumRow[] {
  const note = (n: "legacy" | "loading" | "error" | "empty"): AddendumRow[] => [
    { type: "note", key: `${addendum.id}-${n}`, note: n },
  ];
  if (addendum.legacy) return note("legacy");
  if (!log.changes) return note(log.failed ? "error" : "loading");
  if (!log.changes.length) return note("empty");

  const known = Object.keys(SECTION_TITLES);
  const other = [...new Set(log.changes.map((c) => c.kind))].filter((k) => !known.includes(k));
  return [...known, ...other].flatMap((kind): AddendumRow[] => {
    const changes = log.changes!.filter((c) => c.kind === kind);
    if (!changes.length) return [];
    const title = SECTION_TITLES[kind] ?? prettyId(kind);
    return [
      { type: "section", key: `${addendum.id}-${kind}`, title },
      ...changes.map((change, i): AddendumRow => ({ type: "change", key: `${addendum.id}-${kind}-${i}`, change })),
    ];
  });
}
