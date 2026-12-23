import { buildEngines, LOGIC_IDS, type LocalisationData, type Logic, type Models } from "@/features/neuro/engine";
import type { NeuroRecord } from "@/features/neuro/caseStore";
import locData from "@/features/neuro/data/localisation.json";
import models from "@/features/neuro/data/models_v2.json";
import proforma from "@/features/neuro/data/proforma.json";

// jest.mock calls are hoisted above the imports by babel-jest.
jest.mock("@/config/env", () => ({ env: { backendUrl: "https://api.test", googleClientId: "" } }));
jest.mock("@/lib/storage", () => ({ storage: {} }));
jest.mock("@/lib/api", () => ({ ...jest.requireActual("@/lib/api"), apiFetch: jest.fn() }));
jest.mock("@/lib/query-client", () => ({ queryClient: { invalidateQueries: jest.fn() } }));
jest.mock("@/features/neuro/engine", () => ({
  ...jest.requireActual("@/features/neuro/engine"),
  loadEngines: jest.fn(),
}));

/* eslint-disable @typescript-eslint/no-require-imports -- modules are loaded afresh for every test, below */
const logics = LOGIC_IDS.map((id) => require(`@/features/neuro/data/logic/${id}.json`) as Logic);
const E = buildEngines(locData as unknown as LocalisationData, models as unknown as Models, logics);

type Put = Omit<NeuroRecord, "revision"> & { expected_revision: number };
const LOCK = "Encounter is completed. Start an addendum to make changes.";

let store: typeof import("@/features/neuro/caseStore");
let sync: typeof import("@/features/neuro/caseSync");
let ApiError: typeof import("@/lib/api").ApiError;
let loadEngines: jest.Mock;
let invalidateQueries: jest.Mock;

// A server with the rules of medios-api app/clinical/neuro_api.py.
let saved: Record<string, NeuroRecord>;
let locked: Set<string>;
let puts: { id: string; body: Put }[];
let gets: number;
/** Runs before the server handles a request, or after it with "reply"; throw to fail, await to delay. */
let on: (step: "GET" | "PUT" | "reply", id: string) => void | Promise<void>;

async function server(path: string, opts?: { method: "PUT"; body: Put }) {
  const id = path.split("/")[3];
  if (!opts) {
    gets++;
    const record = saved[id] ?? null; // read before any delay: a slow answer is an old one
    await on("GET", id);
    return { record };
  }
  puts.push({ id, body: opts.body });
  await on("PUT", id);
  if (locked.has(id)) throw new ApiError(LOCK, 409);
  const { expected_revision, ...content } = opts.body;
  const revision = saved[id]?.revision ?? 0;
  if (expected_revision !== revision)
    throw new ApiError(`The neurology case changed elsewhere (now revision ${revision}); reload first`, 409);
  const record = (saved[id] = { ...content, revision: revision + 1 });
  await on("reply", id);
  return record;
}

function gate() {
  let open = () => {};
  const wait = new Promise<void>((resolve) => (open = resolve));
  return { wait, open };
}

const record = (revision: number, case_text: string, more: Partial<NeuroRecord> = {}): NeuroRecord => ({
  revision,
  case_text,
  manual_logics: {},
  exam_done: [],
  results: { engine_version: "x", localisation: null, logics: [], next_tests: [] },
  ...more,
});

const settle = () => jest.advanceTimersByTimeAsync(0);
const second = () => jest.advanceTimersByTimeAsync(1000);
const get = () => store.caseStore.get();
const lastPut = () => puts[puts.length - 1].body;

beforeEach(() => {
  jest.useFakeTimers();
  jest.resetModules();
  store = require("@/features/neuro/caseStore");
  sync = require("@/features/neuro/caseSync");
  const api = require("@/lib/api");
  ApiError = api.ApiError;
  api.apiFetch.mockImplementation(server);
  invalidateQueries = require("@/lib/query-client").queryClient.invalidateQueries;
  loadEngines = require("@/features/neuro/engine").loadEngines;
  loadEngines.mockResolvedValue(E);
  saved = {};
  locked = new Set();
  puts = [];
  gets = 0;
  on = () => {};
});
afterEach(() => jest.useRealTimers());

describe("loading", () => {
  it("is not loaded until the saved case has arrived, then shows it without saving anything", async () => {
    saved.a = record(3, "Ptosis.", { manual_logics: { stroke_type: false }, exam_done: ["C: Pupils"] });
    void sync.openNeuroCase("a", "Asha Rao", false);
    expect(get()).toMatchObject({ encounterId: "a", loaded: false, text: "" });
    await second();
    expect(get()).toMatchObject({ loaded: true, text: "Ptosis.", manual: { stroke_type: false } });
    expect(get().examDone).toEqual(["C: Pupils"]);
    expect(puts).toEqual([]);
  });

  it("an encounter without a saved case opens empty", async () => {
    await sync.openNeuroCase("a", "", false);
    expect(get()).toMatchObject({ loaded: true, text: "", record: null, error: null });
  });

  it("a failed load says why and loads on the next try", async () => {
    saved.a = record(1, "Ptosis.");
    on = () => {
      throw new TypeError("Failed to fetch");
    };
    await sync.openNeuroCase("a", "", false);
    expect(get()).toMatchObject({ loaded: false });
    expect(get().error).toMatch(/could not reach the server/i);
    on = () => {};
    await sync.openNeuroCase("a", "", false);
    expect(get()).toMatchObject({ loaded: true, text: "Ptosis.", error: null });
  });

  it("reopening takes over a newer version when nothing is unsaved", async () => {
    saved.a = record(1, "Ptosis.");
    await sync.openNeuroCase("a", "", false);
    saved.a = record(2, "Ptosis. Diplopia.");
    await sync.openNeuroCase("a", "", false);
    expect(get().text).toBe("Ptosis. Diplopia.");
    expect(puts).toEqual([]);
  });

  it.each([
    ["an answer no newer than ours is ignored", 1, null],
    ["a newer one is left for the doctor to choose", 2, { revision: 2, case_text: "Changed on the phone." }],
  ])("a late answer never replaces typed text: %s", async (_, revision, conflict) => {
    saved.a = record(1, "Ptosis.");
    await sync.openNeuroCase("a", "", false);
    if (revision === 2) saved.a = record(2, "Changed on the phone.");
    const slow = gate();
    on = (step) => (step === "GET" ? slow.wait : undefined);
    void sync.openNeuroCase("a", "", false);
    store.caseStore.setText("Ptosis. Typed meanwhile.");
    slow.open();
    await settle();
    expect(get()).toMatchObject({ text: "Ptosis. Typed meanwhile.", conflict });
  });
});

describe("saving", () => {
  it("saves once, about a second after the last change, with the results for exactly the saved text", async () => {
    await sync.openNeuroCase("a", "", false);
    store.caseStore.setText("Sudden right");
    await jest.advanceTimersByTimeAsync(900);
    store.caseStore.setText("Sudden right hemiparesis with aphasia. ");
    store.caseStore.setLogic("myelopathy_cause", true);
    store.caseStore.toggleStep("D: Tone");
    store.caseStore.toggleStep("C: Pupils");
    await jest.advanceTimersByTimeAsync(900);
    expect(puts).toEqual([]);
    await second();

    expect(puts).toHaveLength(1);
    const text = "Sudden right hemiparesis with aphasia.";
    const manual = { myelopathy_cause: true };
    expect(lastPut()).toEqual({
      case_text: text,
      manual_logics: manual,
      exam_done: ["C: Pupils", "D: Tone"],
      results: sync.toSavedResults(sync.caseResults(E, text, manual)),
      expected_revision: 0,
    });
    expect(lastPut().results?.logics.map((l) => l.id)).toEqual(["stroke_type", "myelopathy_cause"]);
    expect(get().text).toBe(`${text} `); // the text being typed is left alone
    expect(store.isUnsaved(get())).toBe(false);
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["clinical-encounter", "a"] });
  });

  it("sends one request at a time, and the latest text follows on the new revision", async () => {
    await sync.openNeuroCase("a", "", false);
    const slow = gate();
    on = (step) => (step === "PUT" ? slow.wait : undefined);
    store.caseStore.setText("One.");
    await second();
    store.caseStore.setText("One. Two.");
    await second();
    store.caseStore.setText("One. Two. Three.");
    await second();
    expect(puts).toHaveLength(1);

    slow.open();
    await settle();
    expect(puts.map((p) => [p.body.case_text, p.body.expected_revision])).toEqual([
      ["One.", 0],
      ["One. Two. Three.", 1],
    ]);
    expect(get()).toMatchObject({ text: "One. Two. Three.", record: { revision: 2 } });
    expect(store.isUnsaved(get())).toBe(false);
  });

  it("a failed save keeps the text and says why; a retry stores it", async () => {
    await sync.openNeuroCase("a", "", false);
    on = () => {
      throw new ApiError("Server error", 500);
    };
    store.caseStore.setText("Ptosis.");
    await second();
    expect(get()).toMatchObject({ text: "Ptosis.", error: "Server error" });
    expect(store.isUnsaved(get())).toBe(true);
    await expect(sync.flushNeuroCase("a")).rejects.toThrow("Neurology findings are not saved. Server error");

    on = () => {};
    await sync.flushNeuroCase("a");
    expect(saved.a.case_text).toBe("Ptosis.");
    expect(get().error).toBeNull();
    expect(store.isUnsaved(get())).toBe(false);
  });

  it("reopening the screen retries a save that failed", async () => {
    await sync.openNeuroCase("a", "", false);
    on = () => {
      throw new TypeError("Failed to fetch");
    };
    store.caseStore.setText("Ptosis.");
    await second();
    on = () => {};
    await sync.openNeuroCase("a", "", false);
    await settle();
    expect(saved.a.case_text).toBe("Ptosis.");
  });

  it("a save whose answer was lost is not mistaken for someone else's change", async () => {
    await sync.openNeuroCase("a", "", false);
    on = (step) => {
      if (step === "reply") throw new TypeError("Failed to fetch");
    };
    store.caseStore.setText("Ptosis.");
    await second();
    expect(saved.a.revision).toBe(1);

    on = () => {};
    store.caseStore.setText("Ptosis. Diplopia.");
    await second();
    expect(get()).toMatchObject({ conflict: null, error: null });
    expect(saved.a).toMatchObject({ revision: 2, case_text: "Ptosis. Diplopia." });
  });
});

describe("changed elsewhere", () => {
  beforeEach(async () => {
    saved.a = record(1, "Ptosis.");
    await sync.openNeuroCase("a", "", false);
    saved.a = record(2, "Changed on the phone.");
    store.caseStore.setText("Ptosis. Mine.");
    await second();
  });

  it("keeps the doctor's text, stops saving and refuses a flush until a version is chosen", async () => {
    expect(get()).toMatchObject({ text: "Ptosis. Mine.", conflict: { revision: 2 } });
    store.caseStore.append("More.");
    await second();
    expect(puts).toHaveLength(1);
    await expect(sync.flushNeuroCase("a")).rejects.toThrow(/changed elsewhere/);
    expect(get().text).toBe("Ptosis. Mine. More.");
    expect(saved.a.case_text).toBe("Changed on the phone.");
  });

  it("'keep mine' saves on top of the newer revision", async () => {
    sync.keepMyCase("a");
    await settle();
    expect(lastPut()).toMatchObject({ case_text: "Ptosis. Mine.", expected_revision: 2 });
    expect(get()).toMatchObject({ conflict: null, error: null, record: { revision: 3 } });
  });

  it("'load the saved version' shows that version and saves nothing", async () => {
    sync.loadSavedCase("a");
    await second();
    expect(get()).toMatchObject({ text: "Changed on the phone.", conflict: null, record: { revision: 2 } });
    expect(store.isUnsaved(get())).toBe(false);
    expect(puts).toHaveLength(1);
  });
});

describe("locked encounter", () => {
  it("a save refused by the lock makes the case read-only and keeps the text", async () => {
    await sync.openNeuroCase("a", "", false);
    locked.add("a");
    store.caseStore.setText("Ptosis.");
    await second();
    expect(get()).toMatchObject({ text: "Ptosis.", locked: true, error: LOCK, conflict: null });

    store.caseStore.setText("Overwritten.");
    store.caseStore.clear();
    store.caseStore.toggleStep("C: Pupils");
    store.caseStore.setLogic("stroke_type", true);
    await second();
    expect(get()).toMatchObject({ text: "Ptosis.", examDone: [], manual: {} });
    expect(puts).toHaveLength(1);
    expect(invalidateQueries).toHaveBeenCalled(); // so the screens learn the new status
    await expect(sync.flushNeuroCase("a")).rejects.toThrow(/not saved.*locked/);
  });

  describe("text the lock refused, once an addendum unlocks the encounter", () => {
    beforeEach(async () => {
      saved.a = record(1, "Normal gait.");
      await sync.openNeuroCase("a", "", false);
      locked.add("a");
      store.caseStore.setText("Ptosis.");
      await second();
      expect(puts).toHaveLength(1);
      locked.clear();
    });

    it("is not sent by the encounter screen, which does not open the case", async () => {
      await expect(sync.flushNeuroCase("a")).rejects.toThrow(/not saved.*Open neurology/);
      expect(puts).toHaveLength(1);
      expect(saved.a.case_text).toBe("Normal gait.");
    });

    it("is not sent by opening or changing the case, and is saved when the doctor says so", async () => {
      await sync.openNeuroCase("a", "", true);
      await sync.openNeuroCase("a", "", false);
      expect(get().error).toBeNull(); // no longer "start an addendum": one is open
      await second();
      store.caseStore.append("Diplopia.");
      await second();
      await expect(sync.flushNeuroCase("a")).rejects.toThrow(/not saved/);
      expect(puts).toHaveLength(1);
      expect(get()).toMatchObject({ text: "Ptosis. Diplopia.", refused: true, locked: false });

      sync.keepMyCase("a");
      await settle();
      expect(saved.a).toMatchObject({ revision: 2, case_text: "Ptosis. Diplopia." });
      expect(get()).toMatchObject({ refused: false, error: null });
      store.caseStore.append("Miosis.");
      await second();
      expect(saved.a.case_text).toBe("Ptosis. Diplopia. Miosis.");
    });

    it("is dropped when the doctor loads the saved version, and saving goes on as before", async () => {
      await sync.openNeuroCase("a", "", false);
      sync.loadSavedCase("a");
      await second();
      expect(get()).toMatchObject({ text: "Normal gait.", refused: false });
      expect(puts).toHaveLength(1);
      store.caseStore.append("Miosis.");
      await second();
      expect(saved.a.case_text).toBe("Normal gait. Miosis.");
    });

    it("is offered next to what the addendum stored since", async () => {
      saved.a = record(2, "Changed in the addendum.");
      await sync.openNeuroCase("a", "", false);
      await second();
      expect(get()).toMatchObject({ text: "Ptosis.", conflict: { revision: 2 } });
      sync.keepMyCase("a");
      await settle();
      expect(saved.a).toMatchObject({ revision: 3, case_text: "Ptosis." });
      expect(get()).toMatchObject({ refused: false, conflict: null });
    });
  });

  it("a change still waiting when the lock arrived is not sent by itself after the unlock either", async () => {
    await sync.openNeuroCase("a", "", false);
    store.caseStore.setText("Ptosis.");
    await sync.openNeuroCase("a", "", true);
    await second();
    await sync.openNeuroCase("a", "", false);
    await second();
    expect(puts).toEqual([]);
    expect(get()).toMatchObject({ text: "Ptosis.", refused: true });
  });

  it("asks nothing when the refused text turns out to be stored: only its answer was lost", async () => {
    await sync.openNeuroCase("a", "", false);
    on = (step) => {
      if (step === "reply") throw new TypeError("Failed to fetch");
    };
    store.caseStore.setText("Ptosis.");
    await second();
    on = () => {};
    await sync.openNeuroCase("a", "", true);
    await sync.openNeuroCase("a", "", false);
    await second();
    expect(get()).toMatchObject({ text: "Ptosis.", refused: false, record: { revision: 1 } });
    expect(store.isUnsaved(get())).toBe(false);
    expect(puts).toHaveLength(1);
  });

  describe("a lock and an unlock seen while a save is running", () => {
    let answer: ReturnType<typeof gate>;
    beforeEach(async () => {
      answer = gate();
      await sync.openNeuroCase("a", "", false);
      on = (step) => (step === "reply" ? answer.wait : undefined);
      store.caseStore.setText("Ptosis.");
      await second();
    });
    const lockAndUnlock = async () => {
      await sync.openNeuroCase("a", "", true);
      await sync.openNeuroCase("a", "", false);
      expect(get().refused).toBe(true);
    };

    it("asks nothing once the text is stored, and saves what follows by itself", async () => {
      await lockAndUnlock();
      answer.open();
      await settle();
      expect(store.isUnsaved(get())).toBe(false);
      expect(get().refused).toBe(false);
      store.caseStore.append("Diplopia.");
      await second();
      expect(saved.a.case_text).toBe("Ptosis. Diplopia.");
      await expect(sync.flushNeuroCase("a")).resolves.toBeUndefined();
    });

    it("still leaves newer text, which the lock kept out, to the doctor", async () => {
      store.caseStore.append("Diplopia.");
      await lockAndUnlock();
      answer.open();
      await second();
      expect(puts).toHaveLength(1);
      expect(get()).toMatchObject({ text: "Ptosis. Diplopia.", refused: true });
      sync.keepMyCase("a");
      await settle();
      expect(saved.a).toMatchObject({ revision: 2, case_text: "Ptosis. Diplopia." });
      expect(get().refused).toBe(false);
    });
  });

  it("opening a locked case never writes, even when its results are missing", async () => {
    saved.a = record(1, "Ptosis.", { results: null });
    await sync.openNeuroCase("a", "", true);
    await sync.flushNeuroCase("a");
    await second();
    expect(get()).toMatchObject({ text: "Ptosis.", locked: true });
    expect(puts).toEqual([]);
  });
});

describe("engines still loading", () => {
  let ready: (e: typeof E) => void;
  beforeEach(async () => {
    loadEngines.mockReturnValue(new Promise((resolve) => (ready = resolve)));
    await sync.openNeuroCase("a", "", false);
    store.caseStore.setText("Ptosis.");
  });

  it("saves the findings without results, then again with them", async () => {
    await second();
    expect(puts.map((p) => p.body.results)).toEqual([null]);
    ready(E);
    await settle();
    expect(puts).toHaveLength(2);
    expect(saved.a).toMatchObject({ revision: 2, case_text: "Ptosis." });
    expect(saved.a.results?.engine_version).toBe(sync.ENGINE_VERSION);
  });

  it("a flush waits for the results", async () => {
    const done = jest.fn();
    void sync.flushNeuroCase("a").then(done);
    await second();
    expect(saved.a).toMatchObject({ case_text: "Ptosis.", results: null });
    expect(done).not.toHaveBeenCalled();
    ready(E);
    await settle();
    expect(done).toHaveBeenCalled();
    expect(saved.a.results).not.toBeNull();
  });

  it("a flush does not wait for ever: the findings are stored without results", async () => {
    const done = jest.fn();
    void sync.flushNeuroCase("a").then(done);
    await jest.advanceTimersByTimeAsync(5000);
    expect(done).toHaveBeenCalled();
    expect(saved.a).toMatchObject({ case_text: "Ptosis.", results: null });
  });
});

describe("flush", () => {
  it("resolves at once for a case that was never opened or has nothing unsaved", async () => {
    await sync.flushNeuroCase("never-opened");
    expect(gets).toBe(0);
    saved.a = record(1, "Ptosis.");
    await sync.openNeuroCase("a", "", false);
    await sync.flushNeuroCase("a");
    expect(puts).toEqual([]);
  });

  it("saves without waiting for the delay, and does not save the same change twice", async () => {
    await sync.openNeuroCase("a", "", false);
    store.caseStore.setText("Ptosis.");
    await sync.flushNeuroCase("a");
    expect(saved.a.case_text).toBe("Ptosis.");
    await second();
    expect(puts).toHaveLength(1);
  });

  it("during a running save it resolves only when the latest text is stored", async () => {
    await sync.openNeuroCase("a", "", false);
    const slow = gate();
    on = (step) => (step === "PUT" ? slow.wait : undefined);
    store.caseStore.setText("One.");
    await second();
    store.caseStore.setText("One. Two.");
    const flushed = sync.flushNeuroCase("a").then(() => saved.a.case_text);
    slow.open();
    expect(await flushed).toBe("One. Two.");
  });
});

describe("several encounters and sign-out", () => {
  it("a save that finishes after switching belongs to its own encounter", async () => {
    await sync.openNeuroCase("a", "Asha Rao", false);
    const slow = gate();
    on = (step, id) => (step === "PUT" && id === "a" ? slow.wait : undefined);
    store.caseStore.setText("Asha's findings.");
    await second();
    await sync.openNeuroCase("b", "Ravi Nair", false);
    store.caseStore.setText("Ravi's findings.");
    await second();
    slow.open();
    await settle();

    expect(get()).toMatchObject({ encounterId: "b", label: "Ravi Nair", text: "Ravi's findings." });
    expect(store.caseStore.peek("a")).toMatchObject({ text: "Asha's findings.", record: { revision: 1 } });
    expect(saved.a.case_text).toBe("Asha's findings.");
    expect(saved.b.case_text).toBe("Ravi's findings.");
  });

  it("a change still waiting to be saved is saved to its own encounter after switching", async () => {
    await sync.openNeuroCase("a", "", false);
    store.caseStore.setText("Asha's findings.");
    await sync.openNeuroCase("b", "", false);
    await second();
    expect(puts.map((p) => [p.id, p.body.case_text])).toEqual([["a", "Asha's findings."]]);
    expect(get()).toMatchObject({ encounterId: "b", text: "" });
  });

  it("sign-out cancels pending saves", async () => {
    await sync.openNeuroCase("a", "", false);
    store.caseStore.setText("Ptosis.");
    store.caseStore.reset();
    await second();
    await sync.flushNeuroCase("a");
    expect(puts).toEqual([]);
  });

  it("answers that arrive after sign-out do not reach the next session", async () => {
    await sync.openNeuroCase("a", "", false);
    const slow = gate();
    on = (step) => (step === "reply" ? slow.wait : undefined);
    store.caseStore.setText("Earlier session.");
    await second();
    store.caseStore.reset();

    const slowGet = gate();
    on = (step) => (step === "GET" ? slowGet.wait : undefined);
    void sync.openNeuroCase("a", "", false);
    slow.open();
    await settle();
    expect(get()).toMatchObject({ encounterId: "a", text: "", loaded: false, record: null });
    slowGet.open();
    await settle();
    expect(get()).toMatchObject({ text: "Earlier session.", loaded: true });
  });
});

describe("saved results", () => {
  it("are null without case text", () => {
    expect(sync.toSavedResults(sync.caseResults(E, "  ", { stroke_type: true }))).toBeNull();
  });

  it("stay inside the API's limits for a case with every finding in the pick-list", () => {
    const text = proforma.sections.flatMap((s) => s.phrases).join(" ");
    const r = sync.toSavedResults(sync.caseResults(E, text, Object.fromEntries(LOGIC_IDS.map((id) => [id, true]))))!;
    expect(r.engine_version.length).toBeLessThanOrEqual(40);
    expect(r.localisation!.levels).toHaveLength(7);
    expect(r.localisation!.supporting.length).toBeLessThanOrEqual(60);
    expect(r.logics).toHaveLength(8);
    expect(r.next_tests.length).toBeLessThanOrEqual(20);
    const probs = [...r.localisation!.levels, ...r.logics.flatMap((l) => l.ranked)].map((x) => x.prob);
    expect(probs.every((p) => p >= 0 && p <= 1)).toBe(true);
  });
});
