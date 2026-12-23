// The neurology case of each encounter, shared by the workspace and the examination checklist. caseSync.ts saves
// it with the encounter; this is the copy the screens edit. The text is patient-identifiable: never log it, and
// forget it when the session ends (reset).
import { useSyncExternalStore } from "react";

import type { LocLevel, LogicId, TestGroup } from "./engine";

/** Engine output as stored with the case (medios-api docs/specs/encounter-hub.md, section 2). */
export type EngineResults = {
  engine_version: string;
  localisation: {
    levels: { level: LocLevel; prob: number }[];
    sub: string | null;
    low_confidence: boolean;
    supporting: string[];
  } | null;
  logics: { id: LogicId; title: string; low_confidence: boolean; ranked: { dx: string; prob: number }[] }[];
  next_tests: TestGroup[];
};

export type NeuroRecord = {
  revision: number;
  case_text: string;
  manual_logics: Partial<Record<LogicId, boolean>>;
  exam_done: string[];
  results: EngineResults | null;
  created_at?: string;
  examiner_name?: string | null;
};

export type CaseState = {
  /** The encounter this case belongs to; empty when none is open. */
  encounterId: string;
  /** Who the case is about, shown in the neurology headers. */
  label: string;
  text: string;
  /** Logics the doctor switched on (true) or off (false) by hand; unset ones follow the suggestions. */
  manual: Partial<Record<LogicId, boolean>>;
  /** Checklist steps marked as examined. A missing step was not marked; it is not a normal finding. */
  examDone: string[];
  /** The encounter is completed or closed: nothing may be changed. */
  locked: boolean;
  /** The lock kept the last changes out of the record. After the unlock only the doctor sends or drops them. */
  refused: boolean;
  /** False until the saved case has been read from the server. */
  loaded: boolean;
  /** Counts the doctor's changes; the case has unsaved ones while this differs from `savedEdit`. */
  edit: number;
  savedEdit: number;
  /** The saved record this case is based on. */
  record: NeuroRecord | null;
  /** A newer record saved elsewhere while this case has unsaved changes; the doctor chooses which to keep. */
  conflict: NeuroRecord | null;
  /** Why the last load or save failed. */
  error: string | null;
};

const blank = (encounterId = ""): CaseState => ({
  encounterId,
  label: "",
  text: "",
  manual: {},
  examDone: [],
  locked: false,
  refused: false,
  loaded: false,
  edit: 0,
  savedEdit: 0,
  record: null,
  conflict: null,
  error: null,
});

export const isUnsaved = (c: CaseState) => c.edit !== c.savedEdit;

// One case per encounter, so one patient's findings never appear under another patient's name.
const cases = new Map<string, CaseState>();
const NONE = blank();
let openId = "";
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/** Update one encounter's case, open or not. Does nothing once the case has been forgotten. */
function patch(encounterId: string, next: Partial<CaseState>) {
  const c = cases.get(encounterId);
  if (!c) return;
  cases.set(encounterId, { ...c, ...next });
  notify();
}

/** A change made by the doctor to the open case. */
function change(next: Partial<Pick<CaseState, "text" | "manual" | "examDone">>) {
  const c = caseStore.get();
  if (!c.locked) patch(c.encounterId, { ...next, edit: c.edit + 1 });
}

export const caseStore = {
  get: () => cases.get(openId) ?? NONE,
  peek: (encounterId: string) => cases.get(encounterId),
  patch,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  /** Switch to one encounter's case (the workspace and the checklist call this on focus). */
  open(encounterId: string, label: string, locked = false) {
    if (!encounterId) return;
    const c = cases.get(encounterId) ?? blank(encounterId);
    if (encounterId === openId && label === c.label && locked === c.locked) return;
    openId = encounterId;
    const unlocked = c.locked && !locked;
    const refused = c.refused || (unlocked && isUnsaved(c));
    cases.set(encounterId, { ...c, label, locked, refused, error: unlocked ? null : c.error });
    notify();
  },
  setText: (text: string) => change({ text }),
  /** Append one finding as its own sentence. */
  append(phrase: string) {
    const current = caseStore.get().text.trimEnd();
    change({ text: current ? `${current} ${phrase}` : phrase });
  },
  setLogic: (id: LogicId, on: boolean) => change({ manual: { ...caseStore.get().manual, [id]: on } }),
  toggleStep(step: string) {
    const { examDone } = caseStore.get();
    change({ examDone: examDone.includes(step) ? examDone.filter((s) => s !== step) : [...examDone, step] });
  },
  /** Empty the open case; it stays with its encounter. Checklist ticks are kept: they are unticked on the checklist. */
  clear: () => change({ text: "", manual: {} }),
  /** Forget every case. Called when the session ends, so the next user of the device sees none of it. */
  reset() {
    cases.clear();
    openId = "";
    notify();
  },
};

export function useCase(): CaseState {
  return useSyncExternalStore(caseStore.subscribe, caseStore.get, caseStore.get);
}
