// Prescription rules with no UI: form values, validation, wording and duplicate checks.
import type {
  MedicineSource,
  PatientMedicine,
  Prescription,
  PrescriptionItem,
  ReadMedicine,
  ReadResult,
  TimeOfDay,
} from "./types";

export const TIMES: { key: TimeOfDay; label: string }[] = [
  { key: "morning", label: "Morning" },
  { key: "afternoon", label: "Afternoon" },
  { key: "evening", label: "Evening" },
  { key: "night", label: "Night" },
];
export const FREQUENCIES = ["OD", "BD", "TDS", "QID", "SOS"];
const FOOD_PHRASES = ["after food", "before food", "on an empty stomach"];
export const HOW_TO_PHRASES = [...FOOD_PHRASES, "not with milk", "with plenty of water"];

/** Name, strength, frequency and duration. */
export const SHORT_MAX = 200;
export const INSTRUCTIONS_MAX = 1000;
/** Most medicines the API takes in one request. */
export const ADD_MAX = 30;

/** A medicine as typed: empty text means "not entered". */
export type MedicineForm = {
  generic_name: string;
  strength: string;
  frequency: string;
  duration: string;
  time_of_day: TimeOfDay[];
  instructions: string;
};

export const EMPTY_FORM: MedicineForm = {
  generic_name: "",
  strength: "",
  frequency: "",
  duration: "",
  time_of_day: [],
  instructions: "",
};

// The reader's output is model text, so a strength can arrive as a number.
const text = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");

type Source = { source: MedicineSource; source_medication_id?: string | null };

/** Request body for one medicine; fields left empty are omitted, never filled in. */
export function toBody(form: MedicineForm, { source, source_medication_id }: Source) {
  return {
    generic_name: form.generic_name.trim(),
    strength: form.strength.trim() || undefined,
    frequency: form.frequency.trim() || undefined,
    duration: form.duration.trim() || undefined,
    time_of_day: form.time_of_day,
    instructions: form.instructions.trim() || undefined,
    source,
    source_medication_id: source_medication_id || undefined,
  };
}

/** Details without a field of their own go under "how to take it", so the doctor sees them and they are saved. */
function withDetails(instructions: string, details: Record<string, string>): string {
  const added = Object.entries(details)
    .filter(([, value]) => value)
    .map(([label, value]) => `${label}: ${value}`)
    .join(". ");
  return instructions && added ? `${instructions.replace(/\.$/, "")}. ${added}` : instructions || added;
}

export function toForm(m: PrescriptionItem | PatientMedicine): MedicineForm {
  // Only older long-term entries keep these two apart from the instructions.
  const details: Record<string, string> = "brand_name" in m ? { Route: text(m.route), For: text(m.indication) } : {};
  return {
    // Older long-term entries can hold only a brand name.
    generic_name: text(m.generic_name) || ("brand_name" in m ? text(m.brand_name) : ""),
    strength: text(m.strength),
    frequency: text(m.frequency),
    duration: text(m.duration),
    time_of_day: m.time_of_day || [],
    instructions: withDetails(text(m.instructions), details),
  };
}

/** What is wrong with the form, or null when it can be saved. */
export function validateMedicine(form: MedicineForm): string | null {
  const name = form.generic_name.trim();
  if (!name) return "Enter the medicine name.";
  if (name.length > SHORT_MAX) return `The medicine name is too long (at most ${SHORT_MAX} characters).`;
  if (form.instructions.trim().length > INSTRUCTIONS_MAX)
    return `"How to take it" is too long (at most ${INSTRUCTIONS_MAX} characters).`;
  return null;
}

export function toggleTime(times: TimeOfDay[], time: TimeOfDay): TimeOfDay[] {
  return TIMES.map((t) => t.key).filter((k) => (k === time ? !times.includes(k) : times.includes(k)));
}

/** Add a quick phrase. Food timings replace each other, so the text never says both "before" and "after" food. */
export function addPhrase(instructions: string, phrase: string): string {
  const current = instructions.trim();
  if (current.toLowerCase().includes(phrase)) return instructions;
  if (FOOD_PHRASES.includes(phrase)) {
    const other = FOOD_PHRASES.find((p) => current.toLowerCase().includes(p));
    if (other) return current.replace(new RegExp(other, "i"), phrase);
  }
  return current ? `${current}, ${phrase}` : phrase;
}

// ---- Wording ----

export const medicineTitle = (form: MedicineForm) => [form.generic_name, form.strength].filter(Boolean).join(" ");

/** "BD · 5 days · Morning, Night"; empty when none of them is known. */
export function doseLine(form: MedicineForm): string {
  const times = TIMES.filter((t) => form.time_of_day.includes(t.key)).map((t) => t.label);
  return [form.frequency, form.duration, times.join(", ")].filter(Boolean).join(" · ");
}

export const medicineSummary = (form: MedicineForm) =>
  [medicineTitle(form), doseLine(form), form.instructions].filter(Boolean).join(" · ");

/** Dose details that are missing, so a gap is stated instead of looking complete. */
export function notEntered(form: MedicineForm): string[] {
  return (["strength", "frequency", "duration"] as const).filter((k) => !form[k]);
}

// ---- Duplicates ----

// Like the API: case and spaces do not matter, so "500mg" is "500 mg".
const plain = (s: string) => s.replace(/\s+/g, "").toLowerCase();
const same = (a: string, b: string) => plain(a) === plain(b);
const tellsApart = (a: string, b: string) => !!plain(a) && !!plain(b) && !same(a, b);
const timesOf = (form: MedicineForm) =>
  TIMES.filter((t) => form.time_of_day.includes(t.key))
    .map((t) => t.key)
    .join();

/**
 * The API's rule (`repeats` in medios-api app/clinical/prescription.py). A dose is often written as the time of day or
 * under "how to take it", so "20 units, morning" and "10 units, night" are two entries. A blank is not a difference.
 */
const repeats = (a: MedicineForm, b: MedicineForm) =>
  same(a.generic_name, b.generic_name) &&
  same(a.strength, b.strength) &&
  same(a.frequency, b.frequency) &&
  !tellsApart(timesOf(a), timesOf(b)) &&
  !tellsApart(a.instructions, b.instructions);

/**
 * An entry for the same medicine. `exact` is a repeat, which the API refuses; one taken differently is allowed, but the
 * doctor should know about it.
 */
export function findDuplicate(
  form: MedicineForm,
  others: MedicineForm[],
): { other: MedicineForm; exact: boolean } | null {
  const named = others.filter((o) => form.generic_name.trim() && same(o.generic_name, form.generic_name));
  const exact = named.find((o) => repeats(o, form));
  if (exact) return { other: exact, exact: true };
  return named.length ? { other: named[0], exact: false } : null;
}

export function duplicateText({ other, exact }: { other: MedicineForm; exact: boolean }): string {
  return exact
    ? `Repeat of ${medicineSummary(other)}. Change the strength or frequency, or leave it out.`
    : `Same medicine with different details: ${medicineSummary(other)}. Adding this keeps both.`;
}

// ---- Reading a photo or PDF ----

export type Draft = {
  key: string;
  /** Ticked by the doctor after checking it against the original; never set for them. */
  checked: boolean;
  form: MedicineForm;
  brand: string;
  notRead: string[];
};

export function toDraft(read: ReadMedicine, index: number): Draft {
  const generic = text(read.generic_name);
  const brand = text(read.brand_name);
  const route = text(read.route);
  const indication = text(read.indication);
  const form: MedicineForm = {
    generic_name: generic || brand,
    strength: text(read.strength),
    frequency: text(read.frequency),
    duration: text(read.duration),
    time_of_day: [],
    instructions: withDetails("", { Route: route, For: indication, Brand: generic && brand }),
  };
  const notRead = [
    !form.generic_name && "name",
    ...notEntered(form),
    !route && "route",
    !indication && "what it is for",
  ].filter((f): f is string => !!f);
  return { key: String(index), checked: false, form, brand: generic ? brand : "", notRead };
}

type Choice = Pick<Draft, "key" | "checked" | "form">;

/**
 * What to tell the doctor about one entry of a tick list, given the prescription and the other ticked entries.
 * `blocks` means it cannot be added like this: the API refuses the whole request for one bad entry.
 */
export function choiceIssue(
  choice: Choice,
  choices: Choice[],
  onPrescription: MedicineForm[],
): { text: string; blocks: boolean } | null {
  const invalid = validateMedicine(choice.form);
  if (invalid) return { text: invalid, blocks: true };
  const others = choices.filter((c) => c.checked && c.key !== choice.key).map((c) => c.form);
  const dup = findDuplicate(choice.form, [...onPrescription, ...others]);
  return dup && { text: duplicateText(dup), blocks: dup.exact };
}

/** What the reader missed, so a short list is never taken for a complete one. */
export function readWarnings({ pages_failed, items_unread }: Omit<ReadResult, "medications">): string[] {
  const warnings: string[] = [];
  if (pages_failed?.length) {
    const [subject, object] = pages_failed.length === 1 ? ["Page", "it"] : ["Pages", "them"];
    warnings.push(
      `${subject} ${pages_failed.join(", ")} could not be read. Check ${object} yourself and add any medicines by hand.`,
    );
  }
  if (items_unread)
    warnings.push(`Medicines left out because the name could not be read: ${items_unread}. Add them by hand.`);
  return warnings;
}

// ---- Completing and conflicts ----

/** What the encounter still needs from this screen before it can be completed. */
export function neededToComplete(p: Pick<Prescription, "items" | "no_medicines">, hasPatient: boolean): string[] {
  const needed: string[] = [];
  if (!p.items.length && !p.no_medicines) needed.push("Add a medicine or mark that none are needed.");
  if (!hasPatient) needed.push("Link a patient to this encounter.");
  return needed;
}

/**
 * After a 409 (or a 404 for an item that is gone) on an edit: compare with the reloaded prescription and say what
 * happened. `item` is what the next save should replace; null means the next save adds a new medicine.
 */
export function explainConflict(
  item: PrescriptionItem,
  latest: Pick<Prescription, "items" | "locked">,
  apiMessage: string,
): { item: PrescriptionItem | null; message: string } {
  if (latest.locked) return { item, message: apiMessage };
  const now = latest.items.find((i) => i.item_key === item.item_key);
  if (!now)
    return {
      item: null,
      message: "This medicine was removed from the prescription elsewhere. Your text is kept. Save to add it again.",
    };
  if (now.revision === item.revision) return { item, message: apiMessage };
  return {
    item: now,
    message: `This medicine was changed elsewhere. It now says: ${medicineSummary(toForm(now))}. Your text is kept. Save to replace it.`,
  };
}
