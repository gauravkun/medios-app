// Shapes of the prescription routes (medios-api docs/specs/encounter-hub.md, section 3).
export type TimeOfDay = "morning" | "afternoon" | "evening" | "night";
export type MedicineSource = "manual" | "photo" | "patient_list";

/** The part of a medicine a doctor fills in, as the API returns it. */
type MedicineFields = {
  generic_name: string;
  strength: string | null;
  frequency: string | null;
  duration: string | null;
  time_of_day: TimeOfDay[];
  instructions: string | null;
};

export type PrescriptionItem = MedicineFields & {
  item_key: string;
  revision: number;
  source: MedicineSource;
  source_medication_id: string | null;
};

/** One entry of the patient's long-term list. Older entries may have only a brand name and no times. */
export type PatientMedicine = Omit<MedicineFields, "generic_name" | "time_of_day"> & {
  id: string;
  generic_name: string | null;
  brand_name: string | null;
  route?: string | null;
  indication?: string | null;
  time_of_day: TimeOfDay[] | null;
  created_at: string | null;
  on_prescription: boolean;
};

export type InstructionLine = { bundle_key?: string | null; item_id?: string | null; text: string };

export type Prescription = {
  items: PrescriptionItem[];
  no_medicines: boolean;
  general_instructions: InstructionLine[];
  patient_medicines: PatientMedicine[];
  ready: boolean;
  locked: boolean;
  document: { id: string; version: number; updated_at: string | null } | null;
};

export type InstructionBundle = {
  key: string;
  version: number;
  title: string;
  review_status: string;
  items: { id: string; text: string }[];
};

/** One medicine as read from a photo or PDF by POST /medications/extract. Anything may be missing. */
export type ReadMedicine = {
  generic_name?: string | null;
  brand_name?: string | null;
  strength?: string | null;
  frequency?: string | null;
  duration?: string | null;
  route?: string | null;
  indication?: string | null;
};

export type ReadResult = {
  medications: ReadMedicine[];
  pages_failed?: number[];
  /** Medicines seen but left out because their name was not legible. Sent by the reader, not yet in the spec. */
  items_unread?: number;
};
