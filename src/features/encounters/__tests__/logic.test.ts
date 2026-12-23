import { amendedLabel, documentDetail, documentOrigin, prescriptionNote, type DocumentItem } from "../documents";
import {
  errorText,
  formatDate,
  formatDateTime,
  mayBeStored,
  medicineDetail,
  patientDetail,
  patientName,
  statusLabel,
} from "../format";
import { encounterRows, mergePages, nextSkip, pendingWork, type HubEncounter } from "../list";
import { ApiError } from "@/lib/api";

jest.mock("@/config/env", () => ({ env: { backendUrl: "https://api.test", googleClientId: "" } }));
jest.mock("@/lib/storage", () => ({ storage: {} }));

const enc = (id: string, over: Partial<HubEncounter> = {}): HubEncounter => ({
  id,
  status: "draft",
  encounter_at: null,
  setting: "OPD",
  presenting_complaint: "Chest pain",
  patient: null,
  ...over,
});
const doc = (over: Partial<DocumentItem> = {}): DocumentItem => ({
  id: "d",
  type: "full_history",
  title: "T",
  ...over,
});

describe("dates", () => {
  const local = new Date(2026, 11, 23, 0, 5);

  it("shows the doctor's local day, not the UTC day", () => {
    expect(formatDate(local.toISOString())).toBe("23 Dec 2026");
    expect(formatDateTime(local.toISOString())).toBe("23 Dec 2026, 00:05");
  });
  it("reads API times with microseconds and an offset", () => {
    expect(formatDateTime(local.toISOString().replace("Z", "123+00:00"))).toBe("23 Dec 2026, 00:05");
  });
  it("keeps a bare date on its own day", () => expect(formatDate("2026-12-23")).toBe("23 Dec 2026"));
  it("says when a date is missing or unreadable", () => {
    expect(formatDate(null)).toBe("Date not recorded");
    expect(formatDateTime("soon")).toBe("Date not recorded");
  });
});

it("names patients without inventing details", () => {
  expect(patientName({ first_name: "Asha", last_name: null })).toBe("Asha");
  expect(patientName(null)).toBe("No patient linked");
  expect(patientDetail({ age: 0, sex: "Female", mrn: "M1" })).toBe("0y · Female · M1");
  expect(patientDetail({ age: null, sex: null, mrn: "M1" })).toBe("M1");
});

it("labels statuses of both forms and never guesses an unknown one", () => {
  expect(statusLabel("in_progress")).toBe("In progress");
  expect(statusLabel("complete")).toBe("Completed");
  expect(statusLabel("on_hold")).toBe("on_hold");
});

it("adds the time of day to a medicine and says when the dose details are missing", () => {
  expect(medicineDetail({ id: "m", frequency: "BD", duration: "5 days", time_of_day: ["morning", "night"] })).toBe(
    "BD · 5 days · morning, night",
  );
  expect(medicineDetail({ id: "m", time_of_day: [] })).toBe("Dose details not recorded");
});

it("shows API error text, and plain words for a lost connection", () => {
  expect(errorText(new ApiError("Encounter is completed.", 409))).toBe("Encounter is completed.");
  expect(errorText(new TypeError("Failed to fetch"))).toMatch(/Could not reach the server/);
});

it("only trusts a clear refusal to mean that nothing was stored", () => {
  expect(mayBeStored(new ApiError("Duplicate presenting complaint", 422))).toBe(false);
  expect(mayBeStored(new ApiError("The server took too long to respond.", 0))).toBe(true);
  expect(mayBeStored(new ApiError("Bad gateway", 502))).toBe(true);
  expect(mayBeStored(new TypeError("Failed to fetch"))).toBe(true);
});

describe("paging", () => {
  it("asks for the next page only while encounters are left", () => {
    expect(nextSkip({ items: [enc("a"), enc("b")], total: 3, skip: 0 })).toBe(2);
    expect(nextSkip({ items: [enc("c")], total: 3, skip: 2 })).toBeUndefined();
    expect(nextSkip({ items: [], total: 3, skip: 2 })).toBeUndefined();
  });
  it("lists an encounter once when pages overlap", () => {
    const pages = [
      { items: [enc("a"), enc("b")], total: 3, skip: 0 },
      { items: [enc("b"), enc("c")], total: 3, skip: 2 },
    ];
    const merged = mergePages({ pages, pageParams: [0, 2] });
    expect(merged.encounters.map((e) => e.id)).toEqual(["a", "b", "c"]);
    expect(merged.total).toBe(3);
  });
});

describe("home", () => {
  it("keeps 'not sent by this API' apart from 'none'", () => {
    expect(pendingWork({}).unfinished).toBeNull();
    expect(pendingWork({ pending_encounters: { items: [], total: 0 } }).unfinished).toEqual({ items: [], total: 0 });
  });
  it("leaves out the hidden heart workup of a hub encounter", () => {
    const drafts = [
      { id: "old", status: "draft" },
      { id: "workup", status: "draft", clinical_encounter_id: "hub" },
    ];
    expect(pendingWork({ pending_documentation: drafts }).earlierDrafts.map((e) => e.id)).toEqual(["old"]);
  });
});

describe("patient page encounters", () => {
  const earlier = [
    { id: "old", status: "complete", clinical_encounter_id: null },
    { id: "workup", status: "in_progress", clinical_encounter_id: "hub-1" },
  ];
  it("puts hub encounters first and hides linked workups", () => {
    const rows = encounterRows({ encounters: [enc("hub-1")], ended: true }, earlier);
    expect(rows.map((r) => [r.kind, r.id])).toEqual([
      ["hub", "hub-1"],
      ["earlier", "old"],
    ]);
  });
  it("holds the earlier ones back until every hub encounter is loaded", () => {
    expect(encounterRows({ encounters: [enc("hub-1")], ended: false }, earlier).map((r) => r.id)).toEqual(["hub-1"]);
  });
});

describe("documents", () => {
  const prescription = doc({ type: "prescription", source: "hub" });

  it("says where a document came from", () => {
    expect(documentOrigin(doc({ ai_generated: true, source: "hub" }))).toBe("AI draft");
    expect(documentOrigin(prescription)).toBe("From the prescription");
    expect(documentOrigin(doc({ type: "prescription" }))).toBeNull(); // earlier form: built from the long-term list
  });
  it("counts amendments and dates the version shown", () => {
    expect(amendedLabel(doc())).toBeNull();
    expect(amendedLabel(doc({ amendments: [{}] }))).toBe("Amended 1 time");
    expect(amendedLabel(doc({ amendments: [{}, {}] }))).toBe("Amended 2 times");
    expect(documentDetail(doc({ version: 1, created_at: "2026-12-01" }))).toBe("Version 1 · 1 Dec 2026, 00:00");
    expect(documentDetail(doc({ version: 2, created_at: "2026-12-01", updated_at: "2026-12-02" }))).toBe(
      "Version 2 · updated 2 Dec 2026, 00:00",
    );
  });
  it("explains a missing or outdated prescription document", () => {
    const state = { locked: false, addendumOpen: false, afterLockPending: false };
    expect(prescriptionNote([], state)).toMatch(/when the encounter is completed/);
    expect(prescriptionNote([prescription], { ...state, addendumOpen: true })).toMatch(/before this addendum/);
    expect(prescriptionNote([], { ...state, locked: true })).toMatch(/no prescription document/);
    expect(prescriptionNote([], { ...state, locked: true, afterLockPending: true })).toMatch(/still being prepared/);
    expect(prescriptionNote([prescription], { ...state, locked: true })).toBeNull();
  });
});
