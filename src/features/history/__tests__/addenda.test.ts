import {
  addendumRows,
  addendumTitle,
  isLongText,
  neuroStatus,
  neuroSupportLines,
  prescriptionStatus,
  type Change,
} from "@/features/history/addenda";
import type { Addendum } from "@/features/history/lock";

const addendum = (over: Partial<Addendum>): Addendum => ({
  id: "a1",
  seq: 1,
  reason: "Dose corrected",
  reopened_from: "completed",
  started_at: "2026-12-23T10:00:00+00:00",
  started_by: "u1",
  started_by_name: "Dr Test",
  by_admin: false,
  finalised_at: null,
  finalised_by: null,
  finalised_by_name: null,
  ...over,
});
const change = (over: Partial<Change>): Change => ({
  at: null,
  by: "u1",
  by_name: "Dr Test",
  kind: "vital",
  label: "Heart rate",
  action: "added",
  from: null,
  to: "80 bpm",
  ...over,
});

describe("neurology status line", () => {
  const saved = { revision: 1, saved_at: "2026-12-23", has_findings: true, top_level: null, low_confidence: null };

  it("names the level and says when confidence is low", () => {
    expect(neuroStatus({ ...saved, top_level: "cerebrum", low_confidence: true })).toBe(
      "Saved: cerebrum, low confidence",
    );
    expect(neuroStatus({ ...saved, top_level: "spinal_cord", low_confidence: false })).toBe("Saved: spinal cord");
  });

  it("never claims findings that were not saved", () => {
    expect(neuroStatus(null)).toBe("Not started");
    expect(neuroStatus(saved)).toBe("Findings saved");
    expect(neuroStatus({ ...saved, has_findings: false })).toBe("Started, no findings saved yet");
  });
});

it("tells an empty prescription apart from no medicines needed", () => {
  expect(prescriptionStatus(1, false, false)).toBe("1 medicine");
  expect(prescriptionStatus(3, false, true)).toBe("3 medicines");
  expect(prescriptionStatus(0, true, true)).toBe("No medicines needed");
  expect(prescriptionStatus(0, false, false)).toMatch(/Nothing added yet/);
  expect(prescriptionStatus(0, false, true)).toBe("None recorded");
});

it("writes engine results as lines, marks low confidence and lists each test once", () => {
  expect(neuroSupportLines(null)).toEqual([]);
  expect(
    neuroSupportLines({
      localisation: {
        levels: [
          { level: "spinal_cord", prob: 0.62 },
          { level: "muscle", prob: 0.2 },
        ],
        sub: "no_call",
        low_confidence: true,
      },
      logics: [
        {
          id: "stroke_type",
          title: "Acute stroke syndrome",
          low_confidence: false,
          ranked: [{ dx: "sah", prob: 0.5 }],
        },
      ],
      next_tests: [
        { source: "a", tests: ["MRI spine", "B12"] },
        { source: "b", tests: ["B12"] },
      ],
    }),
  ).toEqual([
    "Localisation (low confidence): Spinal cord 62%, Muscle 20%",
    "Acute stroke syndrome: SAH 50%",
    "Tests suggested by the engine: MRI spine; B12",
  ]);
});

describe("addendum rows", () => {
  const second = addendum({ id: "a2", seq: 2 });
  const first = addendum({});

  it("groups the open change log by section in form order and keeps every change", () => {
    const changes = [
      change({ kind: "prescription", label: "Amlodipine" }),
      change({ kind: "imaging", label: "Chest X-ray" }), // a section this app version does not know
      change({ kind: "vital" }),
      change({ kind: "vital", label: "Temperature" }),
    ];
    const rows = addendumRows([second, first], "a2", { changes, failed: false });
    expect(
      rows.map((r) => (r.type === "section" ? `# ${r.title}` : r.type === "change" ? r.change.label : r.type)),
    ).toEqual([
      "addendum",
      "# Vital signs",
      "Heart rate",
      "Temperature",
      "# Prescription",
      "Amlodipine",
      "# Imaging",
      "Chest X-ray",
      "addendum",
    ]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
  });

  it("shows loading, failure and empty as different things", () => {
    const note = (log: Parameters<typeof addendumRows>[2]) => addendumRows([first], "a1", log)[1];
    expect(note({ failed: false })).toMatchObject({ note: "loading" });
    expect(note({ failed: true })).toMatchObject({ note: "error" });
    expect(note({ changes: [], failed: false })).toMatchObject({ note: "empty" });
  });

  it("says that a reopening from before addenda has no change log", () => {
    const old = addendum({ id: "legacy-0", seq: null, legacy: true });
    expect(addendumTitle(old)).toBe("Earlier reopening");
    expect(addendumRows([old], "legacy-0", { failed: false })[1]).toMatchObject({ note: "legacy" });
  });
});

it("collapses text that is long or has many lines", () => {
  expect(isLongText("BP 120/80")).toBe(false);
  expect(isLongText("x".repeat(241))).toBe(true);
  expect(isLongText("a\nb\nc\nd\ne")).toBe(true);
});
