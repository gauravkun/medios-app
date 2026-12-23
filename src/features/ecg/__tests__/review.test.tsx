// The ECG review: the values and the note are two calls to the API, but one record for the doctor.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";

import EcgReview from "@/app/ecg/[id]";

const mockApi = jest.fn();
const mockShow = jest.fn();
const mockBack = jest.fn();
let mockFocused: boolean;
jest.mock("@/lib/api", () => ({
  ApiError: class extends Error {},
  apiFetch: (...args: unknown[]) => mockApi(...args),
  fileLink: async () => "https://api.test/file",
}));
jest.mock("@/components/toast", () => ({ useToast: () => ({ show: mockShow }) }));
jest.mock("@/components/Icon", () => ({ Icon: () => null }));
jest.mock("@/components/AskBeforeLeaving", () => ({ AskBeforeLeaving: () => null })); // see leave.test.tsx
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: mockBack, canGoBack: () => true }),
  useNavigation: () => ({ isFocused: () => mockFocused }),
  useLocalSearchParams: () => ({ id: "x1" }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

type Study = Record<string, any>;
const GENERATED = "12-LEAD ECG from values";
let study: Study;
let failOn: string | null;
let release: (() => void) | null;

/** Behaves like medios-api: saving the values also writes the interpretation from them. */
async function api(path: string, opts?: { method?: string; body?: any }) {
  if (path === "/patients/p1") return { patient: { id: "p1", first_name: "Asha", last_name: "Rao", mrn: "MRN-1" } };
  if (!opts?.method) return JSON.parse(JSON.stringify(study));
  if (release) await new Promise<void>((resolve) => (release = resolve));
  if (failOn && path.endsWith(failOn)) throw Object.assign(new Error("Failed to fetch"), {});
  const body = JSON.parse(JSON.stringify(opts.body));
  if (path.endsWith("/structured"))
    study = {
      ...study,
      clinician_structured: body,
      clinician_interpretation: `${GENERATED} ${body.rate_bpm ?? ""}`,
      review_status: "CLINICIAN_CONFIRMED",
    };
  else study = { ...study, ...body };
  return study;
}
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
async function open(over: Study = {}) {
  study = { id: "x1", patient_id: "p1", lock: null, ai_interpretation: { rapid_read: "Sinus rhythm" }, ...over };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await render(
    <QueryClientProvider client={client}>
      <EcgReview />
    </QueryClientProvider>,
  );
  await screen.findByTestId("ecg-clinician-note");
}
const type = (id: string, text: string) => fireEvent.changeText(screen.getByTestId(id), text);
async function press(id: string) {
  await fireEvent.press(screen.getByTestId(id));
  await settle();
}
const writes = () => mockApi.mock.calls.filter(([, opts]) => opts?.method).map(([path]) => path.split("/").pop());
const value = (id: string) => screen.getByTestId(id).props.value;
const toast = () => mockShow.mock.calls.at(-1);

beforeEach(() => {
  failOn = null;
  release = null;
  mockFocused = true;
  mockApi.mockReset().mockImplementation(api);
  mockShow.mockClear();
  mockBack.mockClear();
});

it("names the fields the AI readings word differently, although they do not disagree", async () => {
  await open({ consensus: { passes: 3, disagreement: false, worded_differently: ["conduction", "T waves"] } });
  expect(screen.getByTestId("ecg-cross-checked")).toHaveTextContent(
    "AI cross-checked over 3 reads. The reads word conduction, T waves differently: compare them with the tracing.",
  );
});

it("says only that the readings were cross-checked when nothing differs", async () => {
  await open({ consensus: { passes: 3, disagreement: false } }); // also what an older record holds
  expect(screen.getByTestId("ecg-cross-checked")).toHaveTextContent("AI cross-checked over 3 reads.");
});

it.each(["ecg-confirm", "ecg-save-structured"])("%s stores the typed values and the typed note", async (button) => {
  await open();
  await type("ecg-input-rate", "38");
  await type("ecg-input-impression", "Complete heart block");
  await type("ecg-clinician-note", "Discussed with cardiology");
  await press(button);
  expect(writes()).toEqual(["structured", "review"]);
  expect(study).toMatchObject({
    clinician_structured: { rate_bpm: 38, impression: "Complete heart block" },
    clinician_interpretation: "Discussed with cardiology",
    review_status: "CLINICIAN_EDITED",
  });
  expect(mockBack).toHaveBeenCalledTimes(1);
});

it.each(["ecg-confirm", "ecg-save-structured"])(
  "%s does not put the AI draft in place of the values the doctor entered",
  async (button) => {
    await open();
    await type("ecg-input-rate", "38");
    await press(button);
    expect(study.clinician_interpretation).toBe(`${GENERATED} 38`);
    expect(study.review_status).toBe("CLINICIAN_CONFIRMED");
  },
);

it("keeps the doctor's earlier note when only a value changes, but renews a note made from the values", async () => {
  const saved = { clinician_structured: { rate_bpm: 38, st_grid: {} } };
  await open({ ...saved, clinician_interpretation: "Discussed with cardiology", review_status: "CLINICIAN_EDITED" });
  await type("ecg-input-rate", "40");
  await press("ecg-save-structured");
  expect(study).toMatchObject({
    clinician_structured: { rate_bpm: 40 },
    clinician_interpretation: "Discussed with cardiology",
  });
  await screen.unmount();

  await open({ ...saved, clinician_interpretation: `${GENERATED} 38`, review_status: "CLINICIAN_CONFIRMED" });
  await press("ecg-confirm"); // unchanged: still the note made from the values
  await screen.unmount();
  await open(study);
  await type("ecg-input-rate", "40");
  await press("ecg-confirm");
  expect(study.clinician_interpretation).toBe(`${GENERATED} 40`);
});

it("only confirms the note when no values were entered, also after a lead was tapped back to normal", async () => {
  await open();
  for (let i = 0; i < 4; i++) await press("ecg-lead-V1");
  await press("ecg-confirm");
  expect(writes()).toEqual(["review"]);
  expect(study).toMatchObject({ clinician_interpretation: "Sinus rhythm", review_status: "CLINICIAN_CONFIRMED" });
});

it("stays open and says so when the note fails after the values were saved, then saves the note alone", async () => {
  await open();
  await type("ecg-input-rate", "38");
  await type("ecg-clinician-note", "Discussed with cardiology");
  failOn = "/review";
  await press("ecg-confirm");
  expect(mockBack).not.toHaveBeenCalled();
  expect(toast()).toEqual([expect.stringMatching(/values are saved.*note is not/i), "error"]);
  expect(value("ecg-clinician-note")).toBe("Discussed with cardiology");

  failOn = null;
  mockApi.mockClear();
  await press("ecg-confirm");
  expect(writes()).toEqual(["review"]);
  expect(study.clinician_interpretation).toBe("Discussed with cardiology");
});

it("stays open and says so when the values fail, and does not send the note without them", async () => {
  await open();
  await type("ecg-input-rate", "38");
  await type("ecg-clinician-note", "Discussed with cardiology");
  failOn = "/structured";
  await press("ecg-confirm");
  expect(writes()).toEqual(["structured"]);
  expect(mockBack).not.toHaveBeenCalled();
  expect(toast()).toEqual([expect.stringMatching(/values and note are not saved/i), "error"]);
  expect(value("ecg-input-rate")).toBe("38");
  expect(value("ecg-clinician-note")).toBe("Discussed with cardiology");
});

it("Reject never stores the values, and keeps them on the screen", async () => {
  await open();
  await type("ecg-input-rate", "38");
  await press("ecg-reject");
  expect(writes()).toEqual(["review"]);
  expect(study.review_status).toBe("CLINICIAN_REJECTED");
  expect(study.clinician_structured).toBeUndefined();
  expect(mockBack).not.toHaveBeenCalled();
  expect(toast()).toEqual([expect.stringMatching(/values.*not saved/i), "info"]);
  expect(value("ecg-input-rate")).toBe("38");
});

it("takes no typing while it saves, because the screen closes afterwards", async () => {
  await open();
  await type("ecg-clinician-note", "Paced rhythm");
  release = () => {};
  await press("ecg-confirm");
  expect(screen.getByTestId("ecg-clinician-note").props.editable).toBe(false);
  expect(screen.getByTestId("ecg-input-rate").props.editable).toBe(false);
  await act(async () => release!());
  await settle();
  expect(mockBack).toHaveBeenCalledTimes(1);
});

it("never says there are no ST changes only because the AI named no leads", async () => {
  await open({ ai_interpretation: { ischemia: { summary: "ST elevation" }, urgent_flags: ["ST elevation"] } });
  expect(screen.queryByText(/No ST\/T changes/)).toBeNull();
  expect(screen.getByText("No lead marked. This does not mean the ECG is normal.")).toBeTruthy();
});

it("shows ST changes the AI described without lead names, and prefills only real leads", async () => {
  await open({
    ai_interpretation: { ischemia: { st_elevation_leads: ["inferior leads"], t_inversion_leads: ["V2"] } },
  });
  expect(screen.getByText("ST elevation: inferior leads")).toBeTruthy();
  await press("ecg-prefill");
  await press("ecg-save-structured");
  expect(study.clinician_structured.st_grid).toEqual({ V2: "TINV" });
});

it("counts a change in aVR, which belongs to no territory", async () => {
  await open({ ai_interpretation: { ischemia: { st_elevation_leads: ["aVR"] } } });
  expect(screen.queryByText(/No lead marked/)).toBeNull();
});

const REJECTED = "CLINICIAN_REJECTED";
const OWN = "Early repolarisation, not STEMI. Discussed with cardiology.";
const stemi = { ai_interpretation: { rapid_read: "Acute inferior STEMI" } };

it.each(["ecg-save-structured", "ecg-confirm"])(
  "keeps the note the doctor wrote when rejecting, when the values are stored later with %s",
  async (button) => {
    await open(stemi);
    await type("ecg-input-rate", "72");
    await type("ecg-clinician-note", OWN);
    await press("ecg-reject");
    expect(study).toMatchObject({ clinician_interpretation: OWN, review_status: REJECTED });
    await press(button);
    const stored = {
      clinician_structured: { rate_bpm: 72 },
      clinician_interpretation: OWN,
      review_status: "CLINICIAN_EDITED",
    };
    expect(study).toMatchObject(stored);
    await screen.unmount();

    await open({ ...stemi, clinician_interpretation: OWN, review_status: REJECTED }); // the same when opened again
    await type("ecg-input-rate", "72");
    await press(button);
    expect(study).toMatchObject(stored);
  },
);

it("Reject stores only what the doctor wrote, never the AI text or the text made from the values", async () => {
  await open(stemi);
  await press("ecg-reject");
  expect(study).toMatchObject({ clinician_interpretation: "", review_status: REJECTED });
  await screen.unmount();

  const values = { clinician_structured: { rate_bpm: 38, st_grid: {} } };
  await open({
    ...stemi,
    ...values,
    clinician_interpretation: `${GENERATED} 38`,
    review_status: "CLINICIAN_CONFIRMED",
  });
  await press("ecg-reject");
  expect(study).toMatchObject({ ...values, clinician_interpretation: "", review_status: REJECTED });
  await type("ecg-input-rate", "40");
  await press("ecg-save-structured");
  expect(study).toMatchObject({ clinician_interpretation: `${GENERATED} 40`, review_status: "CLINICIAN_CONFIRMED" });
});

it.each([
  ["open", null],
  ["locked", { encounter_id: "e1", locked: true, status: "completed", addendum_id: null }],
])("%s record: says that the reading was rejected and does not show it as the doctor's words", async (_, lock) => {
  await open({ ...stemi, lock, clinician_interpretation: "Acute inferior STEMI", review_status: REJECTED });
  expect(screen.getByTestId("ecg-rejected")).toHaveTextContent(/AI reading was rejected/);
  expect(value("ecg-clinician-note")).toBe("");
  await screen.unmount();
  await open({ ...stemi, lock, clinician_interpretation: OWN, review_status: REJECTED });
  expect(value("ecg-clinician-note")).toBe(OWN);
  await screen.unmount();
  await open({ ...stemi, lock });
  expect(screen.queryByTestId("ecg-rejected")).toBeNull();
});

it("does not confirm an empty interpretation, which the API reads as agreement with the AI", async () => {
  await open({ ...stemi, clinician_interpretation: "", review_status: REJECTED });
  await press("ecg-confirm");
  await screen.unmount();
  await open(stemi);
  await type("ecg-clinician-note", " ");
  await press("ecg-confirm");
  expect(writes()).toEqual([]);
  expect(mockBack).not.toHaveBeenCalled();
  expect(toast()).toEqual([expect.stringMatching(/type your interpretation/i), "info"]);
});

it.each([
  ["Rate", "ecg-input-rate", "60-70"],
  ["PR", "ecg-input-pr", "160 ms"],
  ["QRS", "ecg-input-qrs", "0x50"],
  ["QTc", "ecg-input-qtc", "-"],
])("names a %s that is not a number, sends nothing and stays open", async (name, field, text) => {
  await open();
  await type("ecg-input-impression", "Normal");
  await type("ecg-clinician-note", OWN);
  await type(field, text);
  for (const button of ["ecg-save-structured", "ecg-confirm"]) {
    mockShow.mockClear();
    await press(button);
    expect(toast()).toEqual([expect.stringContaining(`${name}: "${text}" is not a number`), "error"]);
  }
  expect(writes()).toEqual([]);
  expect(mockBack).not.toHaveBeenCalled();
  expect(value(field)).toBe(text);
});

describe("values that were saved and are now cleared", () => {
  const saved = {
    clinician_structured: { rate_bpm: 38, rhythm: "AV block", st_grid: { V1: "TINV" } },
    clinician_interpretation: `${GENERATED} 38`,
    review_status: "CLINICIAN_CONFIRMED",
  };
  const clear = async () => {
    await type("ecg-input-rate", "");
    await press("ecg-lead-V1"); // T inversion is the last state, so one tap makes it normal
    await fireEvent.press(screen.getAllByText("AV block")[0]);
  };

  it.each(["ecg-save-structured", "ecg-confirm"])("%s removes them from the record and says so", async (button) => {
    await open(saved);
    await clear();
    await press(button);
    expect(study.clinician_structured).toEqual({ st_grid: { V1: "ISO" } });
    expect(study.clinician_interpretation).not.toContain("38");
    expect(toast()).toEqual([expect.stringMatching(/values.*removed/i), "success"]);
  });

  it("keeps the doctor's own note", async () => {
    await open({ ...saved, clinician_interpretation: OWN, review_status: "CLINICIAN_EDITED" });
    await clear();
    await press("ecg-save-structured");
    expect(study).toMatchObject({ clinician_interpretation: OWN, review_status: "CLINICIAN_EDITED" });
  });

  it("Reject says that the change is not saved, and stays open", async () => {
    await open(saved);
    await clear();
    await press("ecg-reject");
    expect(study.clinician_structured.rate_bpm).toBe(38);
    expect(toast()).toEqual([expect.stringMatching(/changes to the values are not saved/i), "info"]);
    expect(mockBack).not.toHaveBeenCalled();
  });

  it("asks for a value when there was none", async () => {
    await open();
    await type("ecg-input-rate", " ");
    await press("ecg-save-structured");
    expect(writes()).toEqual([]);
    expect(toast()).toEqual([expect.stringMatching(/enter at least/i), "info"]);
  });
});

it.each(["ecg-confirm", "ecg-reject"])(
  "%s that ends after the doctor left does not close another screen",
  async (b) => {
    await open();
    await type("ecg-clinician-note", OWN);
    release = () => {};
    await press(b);
    mockFocused = false;
    await act(async () => release!());
    await settle();
    expect(study.clinician_interpretation).toBe(OWN);
    expect(mockBack).not.toHaveBeenCalled();
    expect(toast()).toEqual([expect.stringContaining("ECG of Asha Rao: "), "success"]);
  },
);

it("names the patient when a save fails after the doctor left", async () => {
  await open();
  await type("ecg-clinician-note", OWN);
  release = () => {};
  failOn = "/review";
  await press("ecg-confirm");
  mockFocused = false;
  await act(async () => release!());
  await settle();
  expect(toast()).toEqual([expect.stringMatching(/ECG of Asha Rao: Your note is not saved/), "error"]);
});

it("shows whose ECG it is, or that the name is not known", async () => {
  await open();
  await settle();
  expect(screen.getByTestId("ecg-header")).toHaveTextContent(/Asha Rao · MRN-1/);
  await screen.unmount();
  mockApi.mockImplementation(async (path: string) => {
    if (path.startsWith("/patients")) throw new Error("Failed to fetch");
    return api(path);
  });
  await open();
  await settle();
  expect(screen.getByTestId("ecg-header")).toHaveTextContent(/Patient name could not be loaded/);
});

it("says that an ECG without an encounter is saved with the patient only", async () => {
  await open({ encounter_id: null });
  expect(screen.getByText(/not part of an encounter/)).toBeTruthy();
  await screen.unmount();
  await open({ encounter_id: "e1" });
  expect(screen.queryByText(/not part of an encounter/)).toBeNull();
});

it("Prefill from AI keeps the leads the doctor marked and fills in only the others", async () => {
  await open({
    ai_interpretation: { rate_bpm: 72, ischemia: { t_inversion_leads: ["II", "V2"] } },
  });
  for (const lead of ["II", "III", "aVF"]) await press(`ecg-lead-${lead}`);
  await press("ecg-prefill");
  await press("ecg-save-structured");
  expect(study.clinician_structured).toMatchObject({
    rate_bpm: 72,
    st_grid: { II: "STE", III: "STE", aVF: "STE", V2: "TINV" },
  });
});

it("titles the map as the clinician's only once those leads are saved", async () => {
  const title = () => screen.getByText(/^ST \/ T territory/);
  await open({ ai_interpretation: { ischemia: { st_elevation_leads: ["II", "III"] } } });
  expect(title()).toHaveTextContent("ST / T territory (AI read)");
  await press("ecg-prefill");
  expect(title()).toHaveTextContent("ST / T territory (not saved yet)");
  await press("ecg-save-structured");
  expect(title()).toHaveTextContent("ST / T territory (clinician)");
  await press("ecg-lead-V1");
  expect(title()).toHaveTextContent("ST / T territory (not saved yet)");
});

it("prefills no rhythm when the AI's words match no choice, and says so", async () => {
  await open({ ai_interpretation: { rapid_read: "x", rate_bpm: 180, rhythm: "Ventricular fibrillation" } });
  await press("ecg-prefill");
  expect(toast()).toEqual([expect.stringMatching(/rhythm not filled in/i), "info"]);
  await press("ecg-save-structured");
  expect(study.clinician_structured).toEqual({ rate_bpm: 180, st_grid: {} });
});
