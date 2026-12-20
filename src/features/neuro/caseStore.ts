// The one case text shared by the workspace and the examination checklist. Kept in memory only: it is
// never saved, sent to the API or logged (patient-identifiable free text).
import { useSyncExternalStore } from "react";

import type { LogicId } from "./engine/types";

type CaseState = {
  text: string;
  /** Logics the doctor switched on (true) or off (false) by hand; unset ones follow the suggestions. */
  manual: Partial<Record<LogicId, boolean>>;
};

let state: CaseState = { text: "", manual: {} };
const listeners = new Set<() => void>();

function set(next: Partial<CaseState>) {
  state = { ...state, ...next };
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
  setText: (text: string) => set({ text }),
  /** Append one finding as its own sentence. */
  append(phrase: string) {
    const current = state.text.trimEnd();
    set({ text: current ? `${current} ${phrase}` : phrase });
  },
  setLogic: (id: LogicId, on: boolean) => set({ manual: { ...state.manual, [id]: on } }),
  clear: () => set({ text: "", manual: {} }),
};

export function useCase(): CaseState {
  return useSyncExternalStore(caseStore.subscribe, caseStore.get, caseStore.get);
}
