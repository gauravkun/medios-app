// Loads and saves the neurology case of each encounter (medios-api ADR-028). No React here: the encounter hub
// calls flushNeuroCase before it completes the encounter.
import { ApiError, apiFetch } from "@/lib/api";
import { queryClient } from "@/lib/query-client";
import { caseStore, isUnsaved, type CaseState, type EngineResults, type NeuroRecord } from "./caseStore";
import manifest from "./data/manifest.json";
import {
  LOGIC_IDS,
  loadEngines,
  localise,
  mergeNextTests,
  runLogics,
  suggestLogics,
  type LogicId,
  type NeuroEngines,
} from "./engine";
import { LOGIC_NAMES } from "./engine/labels";

// ---- Engine results ----

const dataHash = (file: "localisation.json" | "models_v2.json") =>
  manifest[`src\\features\\neuro\\data\\${file}`].sha256.slice(0, 8);

/** Names the engine data that produced a saved result. The API allows 40 characters. */
export const ENGINE_VERSION = `loc-v2.1-${dataHash("localisation.json")}+logics-v2-${dataHash("models_v2.json")}`;

export function selectedLogics(text: string, manual: CaseState["manual"]): LogicId[] {
  const suggested = new Set(suggestLogics(text));
  return LOGIC_IDS.filter((id) => manual[id] ?? suggested.has(id));
}

/** Every engine's answer for one case text, or null when there is no text. The screen and the save both use it. */
export function caseResults(engines: NeuroEngines, text: string, manual: CaseState["manual"]) {
  if (!text.trim()) return null;
  const loc = localise(engines, text);
  const logics = runLogics(engines, selectedLogics(text, manual), text);
  const tests = mergeNextTests(
    { level: loc.probs[0].level, tests: loc.lowConfidence ? [] : loc.tests },
    logics
      .filter((l) => !l.lowConfidence)
      .map((l) => ({
        logic: l.id,
        dx: l.ranked[0].dx,
        tests: engines.logics[l.id as LogicId].logic.classes[l.ranked[0].dx]?.next_tests ?? [],
      })),
  );
  return { loc, logics, tests };
}

/** The part of the results that is stored with the encounter. */
export function toSavedResults(r: ReturnType<typeof caseResults>): EngineResults | null {
  if (!r) return null;
  return {
    engine_version: ENGINE_VERSION,
    localisation: {
      levels: r.loc.probs,
      sub: r.loc.sub.sub,
      low_confidence: r.loc.lowConfidence,
      supporting: r.loc.why.slice(0, 60).map((w) => w.marker), // strongest first; the API takes at most 60
    },
    logics: r.logics.map((l) => ({
      id: l.id as LogicId,
      title: LOGIC_NAMES[l.id as LogicId].title,
      low_confidence: l.lowConfidence,
      ranked: l.ranked.map(({ dx, prob }) => ({ dx, prob })),
    })),
    next_tests: r.tests,
  };
}

// ---- Loading and saving ----

const SAVE_DELAY = 1000;
/** How long a flush waits for engines that are still loading before it leaves the results out. */
const ENGINE_WAIT = 5000;
/** The API's wording for a write to a locked encounter; its other 409s mean a newer revision exists. */
const LOCKED = /start an addendum/i;
const CHANGED = "The case was changed elsewhere. Open it and choose which version to keep.";
const REFUSED = "The encounter was locked first. Open neurology and choose what to do with them.";

type Sync = {
  id: string;
  /** The last change a save was scheduled for. */
  seen: number;
  timer?: ReturnType<typeof setTimeout>;
  running: Promise<void> | null;
  again: boolean;
  /** Saves that got no answer; the server may have stored them. */
  lost: string[];
};
const syncs = new Map<string, Sync>();
/** False once the session ended, even if the same encounter has been opened again since. */
const live = (s: Sync) => syncs.get(s.id) === s;

let engines: NeuroEngines | null = null;
const enginesSettled = () =>
  loadEngines().then(
    (e) => {
      engines = e;
    },
    () => {}, // the case is saved without results; the screen shows the load error
  );

const path = (id: string) => `/clinical/encounters/${id}/neuro`;
const fetchRecord = async (id: string) => (await apiFetch<{ record: NeuroRecord | null }>(path(id))).record;
const refreshHub = (id: string) => void queryClient.invalidateQueries({ queryKey: ["clinical-encounter", id] });
const readable = (e: unknown) =>
  e instanceof ApiError ? e.message : "Could not reach the server. Check the connection and try again.";

const findings = (c: CaseState) => ({
  case_text: c.text.trim(),
  manual_logics: c.manual,
  exam_done: [...c.examDone].sort(),
});
const fingerprint = (f: ReturnType<typeof findings>) => JSON.stringify([f.case_text, f.manual_logics, f.exam_done]);

const lacksResults = (c: CaseState) => !c.locked && !!c.record?.case_text && !c.record.results;
const needsSave = (c: CaseState) => isUnsaved(c) || (!!engines && lacksResults(c));
/** True while the case of any encounter, open or not, holds a change that is not stored. */
export const neuroUnsaved = () =>
  [...syncs.keys()].some((id) => {
    const c = caseStore.peek(id);
    return !!c && isUnsaved(c);
  });

/** Show a saved record in place of what the case holds now. */
function take(id: string, record: NeuroRecord | null) {
  const c = caseStore.peek(id);
  if (!c) return;
  caseStore.patch(id, {
    text: record?.case_text ?? "",
    manual: record?.manual_logics ?? {},
    examDone: record?.exam_done ?? [],
    record,
    loaded: true,
    savedEdit: c.edit,
    refused: false,
    conflict: null,
    error: null,
  });
}

/** Take in what the server holds, without ever replacing unsaved changes. */
function reconcile(s: Sync, record: NeuroRecord | null) {
  const c = caseStore.peek(s.id);
  if (!c || (c.loaded && (record?.revision ?? 0) <= (c.record?.revision ?? 0))) return;
  // Changes that the lock seemed to keep out, but only the answer to their save was lost.
  const stored = (c.locked || c.refused) && !!record && fingerprint(record) === fingerprint(findings(c));
  if (!isUnsaved(c) || stored) take(s.id, record);
  // Our own earlier save, stored although its answer never came: the changes since then go on top of it.
  else if (!record || s.lost.includes(fingerprint(record))) caseStore.patch(s.id, { record, loaded: true });
  else caseStore.patch(s.id, { conflict: record, loaded: true });
}

/** After "a newer revision exists": true when the case can now be saved on top of that revision. */
async function rebase(s: Sync): Promise<boolean> {
  const before = caseStore.peek(s.id)?.record;
  try {
    const record = await fetchRecord(s.id);
    if (live(s)) reconcile(s, record);
  } catch {
    return false;
  }
  const c = caseStore.peek(s.id);
  return live(s) && !!c && !c.conflict && c.record !== before;
}

async function put(s: Sync): Promise<void> {
  const c = caseStore.peek(s.id);
  if (!live(s) || !c || !needsSave(c)) return;
  if (c.conflict) throw new Error(CHANGED);
  if (c.locked || c.refused) throw new Error(REFUSED);
  if (c.error) caseStore.patch(s.id, { error: null });
  const body = findings(c);
  try {
    const record = await apiFetch<NeuroRecord>(path(s.id), {
      method: "PUT",
      body: {
        ...body,
        results: engines && toSavedResults(caseResults(engines, body.case_text, c.manual)),
        expected_revision: c.record?.revision ?? 0,
      },
    });
    if (!live(s)) return;
    s.lost = [];
    // A lock seen meanwhile kept nothing out, unless there are newer changes.
    const now = caseStore.peek(s.id);
    const refused = !!now?.refused && now.edit !== c.edit;
    caseStore.patch(s.id, { record, loaded: true, savedEdit: c.edit, refused });
    refreshHub(s.id);
  } catch (e) {
    const status = e instanceof ApiError ? e.status : 0;
    const locked = status === 409 && LOCKED.test((e as ApiError).message);
    if (status === 409 && !locked && (await rebase(s))) {
      s.again = true;
      return;
    }
    if (!live(s)) throw e;
    if (status === 0 || status >= 500) s.lost.push(fingerprint(body));
    const error = caseStore.peek(s.id)?.conflict ? CHANGED : readable(e);
    caseStore.patch(s.id, locked ? { error, locked } : { error });
    if (locked) refreshHub(s.id);
    throw new Error(error);
  }
}

/** One request at a time: a save asked for while one is running follows it with the latest changes. */
function save(s: Sync): Promise<void> {
  clearTimeout(s.timer);
  s.again = true;
  s.running ??= (async () => {
    try {
      while (s.again) {
        s.again = false;
        await put(s);
      }
    } finally {
      s.running = null;
    }
  })();
  return s.running;
}

function autosave(s: Sync) {
  const c = caseStore.peek(s.id);
  if (!live(s) || !c || c.locked || c.refused || c.conflict || !needsSave(c)) return;
  save(s).catch(() => {}); // the reason is in the store, and the screen shows it
}

caseStore.subscribe(() => {
  const c = caseStore.get();
  if (!c.encounterId) {
    // Signed out.
    syncs.forEach((s) => clearTimeout(s.timer));
    syncs.clear();
    return;
  }
  const s = syncs.get(c.encounterId);
  if (!s || s.seen === c.edit) return;
  s.seen = c.edit;
  clearTimeout(s.timer);
  s.timer = setTimeout(() => autosave(s), SAVE_DELAY);
});

/** Open one encounter's case and read its saved record; also retries a save that failed earlier. */
export async function openNeuroCase(encounterId: string, label: string, locked: boolean): Promise<void> {
  caseStore.open(encounterId, label, locked);
  const opened = caseStore.get();
  if (!opened.loaded && opened.error) caseStore.patch(encounterId, { error: null });
  const s: Sync = syncs.get(encounterId) ?? {
    id: encounterId,
    seen: opened.edit,
    running: null,
    again: false,
    lost: [],
  };
  syncs.set(encounterId, s);
  void enginesSettled().then(() => autosave(s));
  try {
    const record = await fetchRecord(encounterId);
    // While a save is running its own answer is the newer one.
    if (live(s) && !s.running) reconcile(s, record);
  } catch (e) {
    if (live(s) && !caseStore.peek(encounterId)?.loaded) caseStore.patch(encounterId, { error: readable(e) });
  }
  autosave(s);
}

/** Drop the unsaved changes and show the saved record. */
export function loadSavedCase(encounterId: string) {
  const c = caseStore.peek(encounterId);
  if (c) take(encounterId, c.conflict ?? c.record);
}

/** Save this case on top of the version that was saved elsewhere, or after the lock had refused it. */
export function keepMyCase(encounterId: string) {
  const c = caseStore.peek(encounterId);
  const s = syncs.get(encounterId);
  if (!c || !s || !(c.conflict || c.refused)) return;
  caseStore.patch(encounterId, { record: c.conflict ?? c.record, conflict: null, refused: false, error: null });
  autosave(s);
}

/**
 * Save any unsaved change now. Resolves when it is stored, at once when there is nothing to save, and rejects
 * with a message for the doctor when it could not be stored.
 */
export async function flushNeuroCase(encounterId: string): Promise<void> {
  const s = syncs.get(encounterId);
  if (!s) return;
  try {
    await save(s);
    const c = caseStore.peek(encounterId);
    if (!engines && c && lacksResults(c)) {
      // The encounter may be locked next, so give the engines a moment to add their results.
      await Promise.race([enginesSettled(), new Promise((resolve) => setTimeout(resolve, ENGINE_WAIT))]);
      await save(s);
    }
  } catch (e) {
    throw new Error(`Neurology findings are not saved. ${(e as Error).message}`);
  }
}
