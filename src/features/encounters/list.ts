// Encounter lists: Home, all unfinished encounters and the patient page.
import type { InfiniteData } from "@tanstack/react-query";

import type { Addendum } from "@/features/history/lock";
import type { DocumentItem } from "./documents";
import type { Medicine, PatientName } from "./format";

export type HubEncounter = {
  id: string;
  status: string;
  encounter_at: string | null;
  setting: string | null;
  presenting_complaint: string | null;
  patient: (PatientName & { id: string }) | null;
  open_addendum?: Addendum | boolean | null;
};

export type EncounterPage = { items: HubEncounter[]; total: number; skip: number };

export function nextSkip(last: EncounterPage): number | undefined {
  const seen = last.skip + last.items.length;
  return last.items.length > 0 && seen < last.total ? seen : undefined;
}

/** Pages are cut by position, so an encounter added while scrolling can come back twice; keep the first. */
export function mergePages(data: InfiniteData<EncounterPage, number>) {
  const byId = new Map<string, HubEncounter>();
  for (const page of data.pages) for (const e of page.items) if (!byId.has(e.id)) byId.set(e.id, e);
  return { encounters: [...byId.values()], total: data.pages[0]?.total ?? 0 };
}

export type EarlierEncounter = {
  id: string;
  status: string;
  encounter_type?: string | null;
  department?: string | null;
  encounter_date?: string | null;
  complaints?: unknown[] | null;
  /** Set on the hidden heart workup of a hub encounter. */
  clinical_encounter_id?: string | null;
};

type Dashboard = {
  pending_encounters?: { items: HubEncounter[]; total: number };
  pending_documentation?: EarlierEncounter[];
};

/** `unfinished` is null when the API is too old to send the list: that is "not known", not "none". */
export function pendingWork(dashboard: Dashboard) {
  return {
    unfinished: dashboard.pending_encounters ?? null,
    earlierDrafts: (dashboard.pending_documentation ?? []).filter((e) => !e.clinical_encounter_id),
  };
}

export type PatientRow =
  | { kind: "hub"; id: string; encounter: HubEncounter }
  | { kind: "earlier"; id: string; encounter: EarlierEncounter }
  | { kind: "medicine"; id: string; medicine: Medicine }
  | { kind: "document"; id: string; document: DocumentItem };

/** `hub` is what has loaded so far; earlier encounters come last, so they wait until the hub list has ended. */
export function encounterRows(
  hub: { encounters: HubEncounter[]; ended: boolean },
  earlier: EarlierEncounter[],
): PatientRow[] {
  return [
    ...hub.encounters.map((encounter) => ({ kind: "hub" as const, id: encounter.id, encounter })),
    ...(hub.ended ? earlier : [])
      .filter((e) => !e.clinical_encounter_id)
      .map((encounter) => ({ kind: "earlier" as const, id: encounter.id, encounter })),
  ];
}
