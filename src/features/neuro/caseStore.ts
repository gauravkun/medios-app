// The case text shared by the workspace and the examination checklist. Kept in memory only: it is
// never saved, sent to the API or logged (patient-identifiable free text).
import { useSyncExternalStore } from "react";

import type { LogicId } from "./engine/types";

type CaseState = {
  /** The encounter this case belongs to; empty when none is open. */
  encounterId: string;
  /** Who the case is about, shown in the neurology headers. */
  label: string;
  text: string;
  /** Logics the doctor switched on (true) or off (false) by hand; unset ones follow the suggestions. */
  manual: Partial<Record<LogicId, boolean>>;
};

const blank = (encounterId = ""): CaseState => ({ encounterId, label: "", text: "", manual: {} });

// One case per encounter, so one patient's findings never appear under another patient's name.
const cases = new Map<string, CaseState>();
let state = blank();
const listeners = new Set<() => void>();

function set(next: Partial<CaseState>) {
  if (!state.encounterId) return; // no encounter open: nothing may be written
  state = { ...state, ...next };
  cases.set(state.encounterId, state);
  listeners.forEach((l) => l());
}

export const caseStore = {
  get: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  /** Switch to one encounter's case (the workspace and the checklist call this on focus). */
  open(encounterId: string, label: string) {
    if (!encounterId) return;
    const saved = cases.get(encounterId);
    if (encounterId === state.encounterId && label === state.label) return;
    state = { ...(saved ?? blank(encounterId)), label };
    cases.set(encounterId, state);
    listeners.forEach((l) => l());
  },
  setText: (text: string) => set({ text }),
  /** Append one finding as its own sentence. */
  append(phrase: string) {
    const current = state.text.trimEnd();
    set({ text: current ? `${current} ${phrase}` : phrase });
  },
  setLogic: (id: LogicId, on: boolean) => set({ manual: { ...state.manual, [id]: on } }),
  /** Empty the open case; it stays with its encounter. */
  clear: () => set({ text: "", manual: {} }),
  /** Forget every case. Called when the session ends, so the next user of the device sees none of it. */
  reset() {
    cases.clear();
    state = blank();
    listeners.forEach((l) => l());
  },
};

export function useCase(): CaseState {
  return useSyncExternalStore(caseStore.subscribe, caseStore.get, caseStore.get);
}
