import {
  addPhrase,
  choiceIssue,
  duplicateText,
  EMPTY_FORM,
  explainConflict,
  findDuplicate,
  medicineSummary,
  neededToComplete,
  notEntered,
  readWarnings,
  toBody,
  toDraft,
  toForm,
  toggleTime,
  validateMedicine,
  type MedicineForm,
} from "../medicine";
import type { PatientMedicine, PrescriptionItem } from "../types";

const form = (patch: Partial<MedicineForm>): MedicineForm => ({ ...EMPTY_FORM, ...patch });
const metformin: PrescriptionItem = {
  item_key: "m0001",
  revision: 2,
  generic_name: "Metformin",
  strength: "500 mg",
  frequency: "BD",
  duration: "30 days",
  time_of_day: ["morning", "night"],
  instructions: "after food",
  source: "patient_list",
  source_medication_id: "pm1",
};

describe("form and request body", () => {
  it("omits what was not entered instead of filling it in", () => {
    const body = toBody(form({ generic_name: "  Paracetamol ", strength: " " }), { source: "manual" });
    expect(JSON.parse(JSON.stringify(body))).toEqual({
      generic_name: "Paracetamol",
      time_of_day: [],
      source: "manual",
    });
  });

  it("keeps where the medicine came from when it is edited", () => {
    expect(toBody(toForm(metformin), metformin)).toMatchObject({
      strength: "500 mg",
      time_of_day: ["morning", "night"],
      source: "patient_list",
      source_medication_id: "pm1",
    });
  });

  it("uses the brand name of an older entry that has no generic name", () => {
    const old = { ...metformin, generic_name: null, brand_name: "Glycomet", time_of_day: null };
    expect(toForm(old as unknown as PatientMedicine)).toMatchObject({ generic_name: "Glycomet", time_of_day: [] });
  });

  it("shows the route and use of an older long-term entry under how to take it, like a read prescription", () => {
    const old = { ...metformin, id: "pm1", brand_name: null, created_at: null, on_prescription: false };
    const kept = (patch: Partial<PatientMedicine>) => toForm({ ...old, ...patch }).instructions;
    expect(kept({ instructions: "After food.", route: "oral", indication: "diabetes" })).toBe(
      "After food. Route: oral. For: diabetes",
    );
    expect(kept({ instructions: null, route: "subcutaneous" })).toBe("Route: subcutaneous");
    expect(kept({ instructions: "After food." })).toBe("After food.");
  });

  it("requires a name and refuses text the API would refuse", () => {
    expect(validateMedicine(form({ generic_name: "  " }))).toBe("Enter the medicine name.");
    expect(validateMedicine(form({ generic_name: "x".repeat(201) }))).toMatch("too long");
    expect(validateMedicine(form({ generic_name: "x", instructions: "x".repeat(1001) }))).toMatch("too long");
    expect(validateMedicine(form({ generic_name: "Paracetamol" }))).toBeNull();
  });

  it("keeps times in the order of the day", () => {
    expect(toggleTime(["night"], "morning")).toEqual(["morning", "night"]);
    expect(toggleTime(["morning", "night"], "night")).toEqual(["morning"]);
  });
});

describe("how to take it", () => {
  it("adds phrases without repeating them", () => {
    expect(addPhrase("", "after food")).toBe("after food");
    expect(addPhrase("after food", "not with milk")).toBe("after food, not with milk");
    expect(addPhrase("After food", "after food")).toBe("After food");
  });

  it("never leaves two food timings that contradict each other", () => {
    expect(addPhrase("After food, not with milk", "before food")).toBe("before food, not with milk");
  });
});

describe("wording", () => {
  it("summarises in one line", () => {
    expect(medicineSummary(toForm(metformin))).toBe("Metformin 500 mg · BD · 30 days · Morning, Night · after food");
    expect(medicineSummary(form({ generic_name: "Metformin" }))).toBe("Metformin");
  });

  it("names the dose details that are missing", () => {
    expect(notEntered(form({ generic_name: "Metformin", frequency: "BD" }))).toEqual(["strength", "duration"]);
  });
});

describe("duplicates", () => {
  const list = [toForm(metformin)];

  it("matches like the API: case and spaces do not matter", () => {
    const again = form({ generic_name: "metformin", strength: "500MG", frequency: "bd" });
    expect(findDuplicate(again, list)).toMatchObject({ exact: true });
  });

  it("reports a different dose without calling it a repeat", () => {
    expect(findDuplicate(form({ generic_name: "Metformin", strength: "1 g" }), list)).toMatchObject({ exact: false });
    expect(findDuplicate(form({ generic_name: "Glimepiride" }), list)).toBeNull();
    expect(findDuplicate(EMPTY_FORM, [EMPTY_FORM])).toBeNull();
  });

  it("allows one medicine at two doses told apart by the time of day or how to take it", () => {
    const insulin = { generic_name: "Insulin glargine", strength: "100 IU/ml", frequency: "OD" };
    const morning = form({ ...insulin, time_of_day: ["morning"], instructions: "20 units" });
    const night = form({ ...insulin, time_of_day: ["night"], instructions: "10 units" });
    expect(findDuplicate(night, [morning])).toEqual({ other: morning, exact: false });
    expect(findDuplicate({ ...night, instructions: "20 units" }, [morning])).toMatchObject({ exact: false });
    expect(findDuplicate({ ...night, time_of_day: ["morning"] }, [morning])).toMatchObject({ exact: false });
    expect(findDuplicate({ ...morning, instructions: "20 Units" }, [morning])).toMatchObject({ exact: true });
  });

  it("does not take a blank time of day or instruction for a difference", () => {
    const again = form({ generic_name: "Metformin", strength: "500 mg", frequency: "BD" });
    expect(findDuplicate(again, list)).toMatchObject({ exact: true });
    expect(findDuplicate({ ...again, time_of_day: ["night", "morning"] }, list)).toMatchObject({ exact: true });
    expect(findDuplicate(list[0], [again])).toMatchObject({ exact: true });
  });

  it("shows the other entry in full, so the difference can be seen", () => {
    const other = form({ generic_name: "Insulin", time_of_day: ["morning"], instructions: "20 units" });
    expect(duplicateText({ other, exact: false })).toBe(
      "Same medicine with different details: Insulin · Morning · 20 units. Adding this keeps both.",
    );
    expect(duplicateText({ other, exact: true })).toBe(
      "Repeat of Insulin · Morning · 20 units. Change the strength or frequency, or leave it out.",
    );
  });

  it("blocks a repeat inside the ticked entries, but only warns about another dose", () => {
    const a = { key: "a", checked: true, form: form({ generic_name: "Aspirin", strength: "75 mg" }) };
    const b = { ...a, key: "b" };
    expect(choiceIssue(a, [a, b], [])).toMatchObject({ blocks: true });
    expect(choiceIssue(a, [a, { ...b, checked: false }], [])).toBeNull();
    const higher = { ...b, form: { ...b.form, strength: "150 mg" } };
    expect(choiceIssue(a, [a, higher], [])).toMatchObject({ blocks: false });
  });
});

describe("reading a photo or PDF", () => {
  it("never ticks a medicine and lists what was not read", () => {
    const draft = toDraft({ generic_name: "Amlodipine", strength: "5 mg", route: "oral", indication: "BP" }, 0);
    expect(draft).toMatchObject({
      checked: false,
      form: { strength: "5 mg", frequency: "", duration: "", time_of_day: [], instructions: "Route: oral. For: BP" },
      notRead: ["frequency", "duration"],
    });
  });

  it("uses a brand name only when no generic name was read", () => {
    expect(toDraft({ generic_name: null, brand_name: "Dolo 650" }, 0)).toMatchObject({
      form: { generic_name: "Dolo 650", instructions: "" },
      brand: "",
    });
    expect(toDraft({ generic_name: "Paracetamol", brand_name: "Dolo 650" }, 0)).toMatchObject({
      form: { generic_name: "Paracetamol", instructions: "Brand: Dolo 650" },
      brand: "Dolo 650",
    });
  });

  it("reports everything as not read when nothing was", () => {
    expect(toDraft({}, 0).notRead).toEqual(["name", "strength", "frequency", "duration", "route", "what it is for"]);
  });

  it("names the pages that failed and counts the medicines left out", () => {
    expect(readWarnings({ pages_failed: [], items_unread: 0 })).toEqual([]);
    expect(readWarnings({})).toEqual([]);
    expect(readWarnings({ pages_failed: [2] })[0]).toMatch("Page 2 could not be read. Check it");
    expect(readWarnings({ pages_failed: [2, 3], items_unread: 1 })).toEqual([
      expect.stringContaining("Pages 2, 3 could not be read. Check them"),
      expect.stringContaining("could not be read: 1."),
    ]);
  });
});

describe("what completing needs", () => {
  it("asks for a medicine or the mark, and for a patient", () => {
    expect(neededToComplete({ items: [], no_medicines: false }, true)).toEqual([
      "Add a medicine or mark that none are needed.",
    ]);
    expect(neededToComplete({ items: [], no_medicines: true }, true)).toEqual([]);
    expect(neededToComplete({ items: [metformin], no_medicines: false }, false)).toEqual([
      "Link a patient to this encounter.",
    ]);
  });
});

describe("conflicts", () => {
  it("moves the edit to the newer revision and says what it now contains", () => {
    const newer = { ...metformin, revision: 3, strength: "1 g" };
    const result = explainConflict(metformin, { items: [newer], locked: false }, "stale");
    expect(result.item).toBe(newer);
    expect(result.message).toContain("Metformin 1 g · BD · 30 days · Morning, Night · after food");
  });

  it("turns the edit into a new medicine when the item was removed", () => {
    expect(explainConflict(metformin, { items: [], locked: false }, "stale").item).toBeNull();
  });

  it("shows the API's own message for a lock or a repeat", () => {
    expect(explainConflict(metformin, { items: [], locked: true }, "locked")).toEqual({
      item: metformin,
      message: "locked",
    });
    expect(explainConflict(metformin, { items: [metformin], locked: false }, "repeat").message).toBe("repeat");
  });
});
