// The encounter screens against a fake API: what the doctor sees for data, no data and failures.
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";

import Home from "@/app/(tabs)/index";
import NewEncounter from "@/app/(tabs)/new-encounter";
import Patients from "@/app/(tabs)/patients";
import EncounterDocuments from "@/app/history/[id]/documents";
import LinkPatient from "@/app/history/[id]/patient";
import UnfinishedEncounters from "@/app/history/index";
import StartEncounter from "@/app/history/new";
import PatientProfile from "@/app/patient/[id]";
import NewPatient from "@/app/patient/new";

// jest.mock calls are hoisted above the imports by babel-jest.
jest.mock("@/config/env", () => ({ env: { backendUrl: "https://api.test", googleClientId: "" } }));
jest.mock("@/lib/storage", () => ({ storage: { secureGet: async () => "tok" } }));
jest.mock("@/components/Icon", () => ({ Icon: () => null }));
jest.mock("@/features/auth", () => ({ useAuth: () => ({ user: { name: "Dr Test" } }) }));
jest.mock("@/components/toast", () => ({ useToast: () => ({ show: mockToast }) }));
jest.mock(
  "react-native-safe-area-context",
  () => jest.requireActual("react-native-safe-area-context/jest/mock").default,
);
jest.mock("@shopify/flash-list", () => ({ FlashList: jest.requireActual("react-native").FlatList }));
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  useNavigation: () => ({ isFocused: () => mockFocused }),
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (effect: () => void) => jest.requireActual("react").useEffect(effect, [effect]),
}));

const mockToast = jest.fn();
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => mockHistory };
let mockHistory = true;
let mockFocused = true;
let mockParams: Record<string, string> = {};

/** "lost": the API got the request, but its answer never arrived. */
type Reply = [status: number, body: unknown] | "lost";
let requests: { method: string; path: string; body?: unknown }[] = [];
let routes: Record<string, Reply> = {};
/** While set, writes are answered only after this resolves. */
let held: Promise<void> | null = null;

const patient = { id: "p1", first_name: "Asha", last_name: "Rao", age: 40, sex: "Female", mrn: "M1" };
const pending = (id: string, over = {}) => ({
  id,
  status: "in_progress",
  encounter_at: "2026-12-23T06:00:00+00:00",
  setting: "OPD",
  presenting_complaint: "Chest pain",
  patient,
  open_addendum: null,
  ...over,
});
const dashboard = { stats: {}, recent_patients: [], pending_documentation: [] };

const newClient = () =>
  new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
async function open(Screen: React.ComponentType, params: Record<string, string> = {}, client = newClient()) {
  mockParams = params;
  await render(
    <QueryClientProvider client={client}>
      <Screen />
    </QueryClientProvider>,
  );
}
const sent = (method: string) => requests.filter((r) => r.method === method);

beforeEach(() => {
  requests = [];
  routes = {};
  held = null;
  mockHistory = true;
  mockFocused = true;
  jest.clearAllMocks();
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit) => {
    const path = url.replace("https://api.test/api", "");
    const method = init.method ?? "GET";
    requests.push({ method, path, body: init.body ? JSON.parse(init.body as string) : undefined });
    const gaveUp = new Promise((_, reject) =>
      init.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
    );
    if (method !== "GET") await Promise.race([held, gaveUp]);
    const reply = routes[`${method} ${path}`] ?? [404, { detail: `No route ${method} ${path}` }];
    if (reply === "lost") throw new TypeError("Failed to fetch");
    const [status, body] = reply;
    return { ok: status < 400, status, headers: { get: () => "application/json" }, json: async () => body };
  }) as any;
});

describe("Home", () => {
  it("opens the profile page from the doctor's icon", async () => {
    routes["GET /dashboard"] = [200, dashboard];
    await open(Home);
    await fireEvent.press(await screen.findByRole("button", { name: "Open profile" }));
    expect(mockRouter.push).toHaveBeenCalledWith("/(tabs)/profile");
  });

  it("shows an error with retry, not an empty workspace, when the dashboard fails", async () => {
    routes["GET /dashboard"] = [500, { detail: "Database is down" }];
    await open(Home);
    expect(await screen.findByText("Database is down")).toBeTruthy();
    expect(screen.queryByText(/No patients yet/)).toBeNull();
    expect(screen.queryByText("Unfinished encounters")).toBeNull();

    routes["GET /dashboard"] = [200, { ...dashboard, pending_encounters: { items: [], total: 0 } }];
    await fireEvent.press(screen.getByTestId("load-error-retry"));
    expect(await screen.findByText("Unfinished encounters")).toBeTruthy();
  });

  it("lists unfinished encounters, links to the rest, and offers no removal while an addendum is open", async () => {
    const items = [pending("e1"), pending("e2", { open_addendum: { id: "a1" } })];
    routes["GET /dashboard"] = [200, { ...dashboard, pending_encounters: { items, total: 12 } }];
    await open(Home);
    await fireEvent.press(await screen.findByTestId("encounter-e1"));
    expect(mockRouter.push).toHaveBeenCalledWith("/history/e1");
    expect(screen.getByText("Addendum open")).toBeTruthy();
    expect(screen.getByTestId("encounter-remove-e1")).toBeTruthy();
    expect(screen.queryByTestId("encounter-remove-e2")).toBeNull();
    expect(screen.queryByText("Earlier drafts")).toBeNull();
    await fireEvent.press(screen.getByTestId("unfinished-see-all"));
    expect(mockRouter.push).toHaveBeenCalledWith("/history");
  });

  it("with an older API shows the earlier drafts and claims nothing about unfinished encounters", async () => {
    routes["GET /dashboard"] = [200, { ...dashboard, pending_documentation: [{ id: "old", status: "draft" }] }];
    await open(Home);
    await fireEvent.press(await screen.findByTestId("earlier-encounter-old"));
    expect(mockRouter.push).toHaveBeenCalledWith("/encounter/old");
    expect(screen.queryByText("Unfinished encounters")).toBeNull();
  });

  it("removes an encounter only after confirmation, then reloads the list", async () => {
    routes["GET /dashboard"] = [200, { ...dashboard, pending_encounters: { items: [pending("e1")], total: 1 } }];
    routes["DELETE /clinical/encounters/e1"] = [200, { id: "e1", removed: "hidden" }];
    await open(Home);
    await fireEvent.press(await screen.findByTestId("encounter-remove-e1"));
    expect(screen.getByText(/kept for audit/)).toBeTruthy();
    expect(sent("DELETE")).toHaveLength(0);

    const before = sent("GET").length;
    const refresh = jest.spyOn(QueryClient.prototype, "invalidateQueries");
    await fireEvent.press(screen.getByTestId("confirm-ok"));
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith("Encounter removed. It is kept for audit.", "success"));
    expect(sent("DELETE")).toHaveLength(1);
    await waitFor(() => expect(sent("GET").length).toBeGreaterThan(before));
    for (const key of ["dashboard", "clinical-encounters", "patient", "documents"])
      expect(refresh).toHaveBeenCalledWith({ queryKey: [key] });
  });
});

describe("All unfinished encounters", () => {
  const url = "GET /clinical/encounters?status=pending&limit=30&skip=0";
  it("shows the total and the encounters", async () => {
    routes[url] = [200, { items: [pending("e1")], total: 1, skip: 0 }];
    await open(UnfinishedEncounters);
    expect(await screen.findByTestId("encounter-e1")).toBeTruthy();
    expect(screen.getByText("1 in total")).toBeTruthy();
  });
  it("shows a failure as a failure", async () => {
    routes[url] = [500, { detail: "Try later" }];
    await open(UnfinishedEncounters);
    expect(await screen.findByText("Try later")).toBeTruthy();
    expect(screen.queryByTestId("unfinished-empty")).toBeNull();
  });
});

describe("Starting an encounter", () => {
  it("the + tab picks a patient and opens the start form, without the earlier form's API", async () => {
    routes["GET /patients"] = [200, [patient]];
    await open(NewEncounter);
    await fireEvent.press(await screen.findByTestId("enc-patient-p1"));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/history/new", params: { patientId: "p1" } });
    expect(sent("POST")).toHaveLength(0);
  });

  it("does not start without a patient", async () => {
    routes["GET /clinical/presentations"] = [200, { presentations: [] }];
    routes["GET /complaints/favourites"] = [200, { complaint_ids: [] }];
    await open(StartEncounter);
    expect(await screen.findByTestId("history-new-no-patient")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("history-create"));
    expect(sent("POST")).toHaveLength(0);
  });

  it("starts for the chosen patient and asks before typed text is lost", async () => {
    routes["GET /clinical/presentations"] = [200, { presentations: [] }];
    routes["GET /complaints/favourites"] = [200, { complaint_ids: [] }];
    routes["GET /patients/p1"] = [200, { patient }];
    routes["POST /clinical/encounters"] = [201, { id: "e9" }];
    await open(StartEncounter, { patientId: "p1" });
    await fireEvent.changeText(await screen.findByTestId("pc-free-text"), "Knee swelling");
    await fireEvent.press(screen.getByTestId("header-back"));
    expect(mockRouter.back).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId("confirm-cancel"));

    await fireEvent.press(screen.getByTestId("history-create"));
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/history/e9"));
    expect(sent("POST")[0].body).toMatchObject({ patient_id: "p1", complaints: [{ free_text: "Knee swelling" }] });
  });
});

describe("The date and time of a new encounter", () => {
  const startAt = async (when: string) => {
    routes["GET /clinical/presentations"] = [200, { presentations: [] }];
    routes["GET /complaints/favourites"] = [200, { complaint_ids: [] }];
    routes["GET /patients/p1"] = [200, { patient }];
    routes["POST /clinical/encounters"] = [201, { id: "e9" }];
    await open(StartEncounter, { patientId: "p1" });
    await fireEvent.changeText(await screen.findByTestId("pc-free-text"), "Knee swelling");
    await fireEvent.changeText(screen.getByTestId("enc-when"), when);
    await fireEvent.press(screen.getByTestId("history-create"));
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
  };

  it.each(["5/11/2026", "05-11-2026 10:00", "12", "10:30", "2026-12-23", "2026-02-30 10:00", "2026-12-23 24:00", ""])(
    "refuses '%s' instead of storing another day",
    async (when) => {
      await startAt(when);
      expect(sent("POST")).toHaveLength(0);
      expect(screen.getByTestId("history-new-error")).toHaveTextContent("Enter date/time as YYYY-MM-DD HH:MM");
    },
  );

  it.each(["2026-11-05 09:30", " 2028-02-29 23:59 "])("sends '%s' as that local time", async (when) => {
    await startAt(when);
    const [, year, month, day, hour, minute] = when.match(/(\d+)-(\d+)-(\d+) (\d+):(\d+)/)!.map(Number);
    expect(sent("POST")[0].body).toMatchObject({
      encounter_at: new Date(year, month - 1, day, hour, minute).toISOString(),
    });
  });
});

describe("Starting again after a failed try", () => {
  const ids = () => sent("POST").map((r) => (r.body as { client_request_id: string }).client_request_id);
  beforeEach(async () => {
    routes["GET /clinical/presentations"] = [200, { presentations: [] }];
    routes["GET /complaints/favourites"] = [200, { complaint_ids: [] }];
    routes["GET /patients/p1"] = [200, { patient }];
    routes["POST /clinical/encounters"] = "lost";
    await open(StartEncounter, { patientId: "p1" });
    await fireEvent.changeText(await screen.findByTestId("pc-free-text"), "Chest pain");
  });

  it("a double tap and an unchanged retry repeat the same request", async () => {
    await fireEvent.press(screen.getByTestId("history-create"));
    await fireEvent.press(screen.getByTestId("history-create"));
    expect(await screen.findByTestId("history-new-error")).toHaveTextContent(/may still have been saved/);
    routes["POST /clinical/encounters"] = [201, { id: "e9", idempotent_replay: true }];
    await waitFor(() => expect(screen.getByTestId("history-create")).toBeEnabled());
    await fireEvent.press(screen.getByTestId("history-create"));
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/history/e9"));
    expect(ids().length).toBeGreaterThan(1);
    expect(new Set(ids()).size).toBe(1);
    expect(mockToast).not.toHaveBeenCalledWith(expect.stringMatching(/earlier try/), "info");
  });

  it("a changed retry is a new request, so the API cannot answer with the first version, and says so", async () => {
    await fireEvent.press(screen.getByTestId("history-create"));
    await screen.findByTestId("history-new-error");
    await waitFor(() => expect(screen.getByTestId("history-create")).toBeEnabled());
    await fireEvent.press(screen.getByTestId("setting-ER"));
    await fireEvent.changeText(screen.getByTestId("enc-context"), "On warfarin");
    routes["POST /clinical/encounters"] = [201, { id: "e10" }];
    await fireEvent.press(screen.getByTestId("history-create"));
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/history/e10"));
    expect(sent("POST").at(-1)!.body).toMatchObject({ setting: "ER", context: "On warfarin" });
    expect(new Set(ids()).size).toBe(2);
    expect(mockToast).toHaveBeenCalledWith(expect.stringMatching(/earlier try may also be saved/), "info");
  });

  it("does not speak of an earlier encounter when the API refused the first try", async () => {
    routes["POST /clinical/encounters"] = [422, { detail: "Duplicate presenting complaint" }];
    await fireEvent.press(screen.getByTestId("history-create"));
    expect(await screen.findByTestId("history-new-error")).toHaveTextContent("Duplicate presenting complaint");
    await waitFor(() => expect(screen.getByTestId("history-create")).toBeEnabled());
    await fireEvent.changeText(screen.getByTestId("pc-free-text"), "Syncope");
    routes["POST /clinical/encounters"] = [201, { id: "e10" }];
    await fireEvent.press(screen.getByTestId("history-create"));
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/history/e10"));
    expect(mockToast).not.toHaveBeenCalledWith(expect.anything(), "info");
  });
});

describe("While the encounter is being started", () => {
  let release = () => {};
  beforeEach(async () => {
    routes["GET /clinical/presentations"] = [200, { presentations: [] }];
    routes["GET /complaints/favourites"] = [200, { complaint_ids: [] }];
    routes["GET /patients/p1"] = [200, { patient }];
    routes["POST /clinical/encounters"] = [201, { id: "e9" }];
    held = new Promise((resolve) => (release = resolve));
    await open(StartEncounter, { patientId: "p1" });
    await fireEvent.changeText(await screen.findByTestId("pc-free-text"), "Knee swelling");
    await fireEvent.press(screen.getByTestId("history-create"));
    await waitFor(() => expect(sent("POST")).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId("history-create")).toBeDisabled()); // the screen shows it is saving
  });

  it("the header does not leave or offer to, and the encounter then opens", async () => {
    await fireEvent.press(screen.getByTestId("header-back"));
    expect(screen.queryByText("Leave without starting?")).toBeNull();
    expect(mockRouter.back).not.toHaveBeenCalled();
    await act(async () => release());
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/history/e9"));
  });

  it("a doctor who left another way is not pulled into it", async () => {
    mockFocused = false;
    const refresh = jest.spyOn(QueryClient.prototype, "invalidateQueries");
    await act(async () => release());
    await waitFor(() => expect(refresh).toHaveBeenCalledWith({ queryKey: ["dashboard"] }));
    await act(async () => {});
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });
});

describe("Documents of an encounter", () => {
  const hub = (status: string) => ({ encounter: { id: "e1", status }, patient, open_addendum: null });

  it("makes an AI draft while unlocked and shows why it failed", async () => {
    routes["GET /clinical/encounters/e1"] = [200, hub("in_progress")];
    routes["GET /clinical/encounters/e1/documents"] = [200, { documents: [] }];
    routes["POST /clinical/encounters/e1/documents"] = [503, { detail: "AI is not available" }];
    await open(EncounterDocuments, { id: "e1" });
    expect(await screen.findByTestId("encounter-documents-empty")).toBeTruthy();
    expect(screen.getByTestId("prescription-document-note")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("generate-discharge-summary"));
    expect(await screen.findByTestId("generate-error")).toHaveTextContent("AI is not available");
    expect(sent("POST")[0].body).toEqual({ doc_type: "discharge_summary" });
  });

  it("waits as long as the AI may take, so the doctor is not led to make the same document twice", async () => {
    routes["GET /clinical/encounters/e1"] = [200, hub("in_progress")];
    routes["GET /clinical/encounters/e1/documents"] = [200, { documents: [] }];
    routes["POST /clinical/encounters/e1/documents"] = [201, { id: "d1", type: "full_history", title: "Full history" }];
    let answer = () => {};
    held = new Promise((resolve) => (answer = resolve));
    await open(EncounterDocuments, { id: "e1" });
    const button = await screen.findByTestId("generate-full-history");
    jest.useFakeTimers();
    try {
      await fireEvent.press(button);
      // The API gives the AI three tries of 90 seconds.
      await act(async () => void (await jest.advanceTimersByTimeAsync(275_000)));
      expect(screen.queryByTestId("generate-error")).toBeNull();
      expect(screen.getByTestId("generate-progress")).toBeTruthy();
      answer();
      await act(async () => void (await jest.advanceTimersByTimeAsync(1000)));
      expect(mockToast).toHaveBeenCalledWith("Draft ready. Review it before you use it.", "success");
    } finally {
      jest.useRealTimers();
    }
  });

  it("offers a button to look again for a prescription document that is not ready yet", async () => {
    routes["GET /clinical/encounters/e1"] = [200, { ...hub("completed"), after_lock_pending: true }];
    routes["GET /clinical/encounters/e1/documents"] = [200, { documents: [] }];
    await open(EncounterDocuments, { id: "e1" });
    expect(await screen.findByText(/still being prepared/)).toBeTruthy();
    expect(screen.queryByText(/pull down/i)).toBeNull(); // the web has no such gesture

    const document = { id: "d1", type: "prescription", source: "hub", title: "Prescription" };
    routes["GET /clinical/encounters/e1"] = [200, hub("completed")];
    routes["GET /clinical/encounters/e1/documents"] = [200, { documents: [document] }];
    await fireEvent.press(screen.getByTestId("check-again"));
    expect(await screen.findByTestId("document-d1")).toBeTruthy();
    expect(screen.queryByText(/still being prepared/)).toBeNull();
    expect(screen.queryByTestId("check-again")).toBeNull();
  });

  it.each([
    ["the list", "GET /clinical/encounters/e1/documents"],
    ["the encounter", "GET /clinical/encounters/e1"],
  ])("does not say that there are no documents when %s could not be read again", async (_, path) => {
    routes["GET /clinical/encounters/e1"] = [200, hub("in_progress")];
    routes["GET /clinical/encounters/e1/documents"] = [200, { documents: [] }];
    const client = newClient();
    await open(EncounterDocuments, { id: "e1" }, client);
    expect(await screen.findByTestId("encounter-documents-empty")).toBeTruthy();
    await screen.unmount();

    routes["GET /clinical/encounters/e1"] = [200, hub("completed")];
    const answer = routes[path];
    routes[path] = [503, { detail: "Try later" }];
    await open(EncounterDocuments, { id: "e1" }, client);
    expect(await screen.findByText("Could not refresh. This list may be out of date.")).toBeTruthy();
    expect(screen.queryByTestId("prescription-document-note")).toBeNull();
    expect(screen.queryByTestId("encounter-documents-empty")).toBeNull();

    routes[path] = answer;
    const document = { id: "d1", type: "prescription", source: "hub", title: "Prescription" };
    routes["GET /clinical/encounters/e1/documents"] = [200, { documents: [document] }];
    await fireEvent.press(screen.getByTestId("documents-retry"));
    expect(await screen.findByTestId("document-d1")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/Could not refresh/)).toBeNull());
  });

  it("offline: does not say that there are no documents, and reads them once the connection is back", async () => {
    routes["GET /clinical/encounters/e1"] = [200, hub("completed")];
    routes["GET /clinical/encounters/e1/documents"] = [200, { documents: [] }];
    const client = newClient();
    await open(EncounterDocuments, { id: "e1" }, client);
    expect(await screen.findByText(/There is no prescription document/)).toBeTruthy();
    await screen.unmount();
    onlineManager.setOnline(false);
    try {
      await open(EncounterDocuments, { id: "e1" }, client);
      expect(await screen.findByText(/Could not refresh/)).toBeTruthy();
      expect(screen.queryByText(/There is no prescription document/)).toBeNull();
      expect(screen.queryByTestId("encounter-documents-empty")).toBeNull();
      await act(async () => onlineManager.setOnline(true));
      expect(await screen.findByTestId("encounter-documents-empty")).toBeTruthy();
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it("is read-only once completed", async () => {
    const prescription = { id: "d1", type: "prescription", source: "hub", title: "Prescription", version: 2 };
    routes["GET /clinical/encounters/e1"] = [200, hub("completed")];
    routes["GET /clinical/encounters/e1/documents"] = [200, { documents: [{ ...prescription, amendments: [{}] }] }];
    await open(EncounterDocuments, { id: "e1" });
    expect(await screen.findByTestId("lock-notice")).toBeTruthy();
    expect(screen.queryByTestId("generate-full-history")).toBeNull();
    expect(screen.getByText("From the prescription")).toBeTruthy();
    expect(screen.getByText("Amended 1 time")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("document-d1"));
    expect(mockRouter.push).toHaveBeenCalledWith("/document/d1");
  });
});

describe("Patients tab", () => {
  it("shows a failed load as a failure, not as an empty register that invites a second record", async () => {
    routes["GET /patients"] = [500, { detail: "Database is down" }];
    await open(Patients);
    expect(await screen.findByText("Database is down")).toBeTruthy();
    expect(screen.queryByTestId("patients-empty")).toBeNull();

    routes["GET /patients"] = [200, [patient]];
    await fireEvent.press(screen.getByTestId("load-error-retry"));
    expect(await screen.findByTestId("patient-p1")).toBeTruthy();
  });

  it("does not call a failed search a search without results", async () => {
    routes["GET /patients"] = [200, []];
    routes["GET /patients?search=Asha"] = [500, { detail: "Search failed" }];
    await open(Patients);
    expect(await screen.findByText("No patients yet")).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId("patient-search"), "Asha");
    expect(await screen.findByText("Search failed")).toBeTruthy();
    expect(screen.queryByText("No patients found")).toBeNull();
  });
});

describe("New patient", () => {
  const save = () => fireEvent.press(screen.getByTestId("np-save"));
  beforeEach(async () => {
    routes["POST /patients"] = [200, { id: "p9" }];
    await open(NewPatient);
    await fireEvent.changeText(screen.getByTestId("np-first"), "Asha");
  });

  it("the header does not leave while the patient is being saved", async () => {
    let release = () => {};
    held = new Promise((resolve) => (release = resolve));
    await save();
    await waitFor(() => expect(screen.getByTestId("np-save")).toBeDisabled());
    await fireEvent.press(screen.getByTestId("header-back"));
    expect(mockRouter.back).not.toHaveBeenCalled();
    await act(async () => release());
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/patient/p9"));
  });

  it("a late answer does not replace the screen the doctor has moved to", async () => {
    mockFocused = false;
    await save();
    await waitFor(() => expect(mockToast).toHaveBeenCalledWith("Patient created", "success"));
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it("a blood group tapped by mistake can be set back to Unknown", async () => {
    await fireEvent.press(screen.getByTestId("segment-AB-"));
    await fireEvent.press(screen.getByTestId("segment-Unknown"));
    await save();
    await waitFor(() => expect(sent("POST")[0].body).toMatchObject({ blood_group: "Unknown" }));
  });

  it("shows the API's reason for refusing", async () => {
    const msg = "Input should be less than or equal to 150";
    routes["POST /patients"] = [422, { detail: [{ loc: ["body", "age"], msg }] }];
    await fireEvent.changeText(screen.getByTestId("np-age"), "350");
    await save();
    expect(await screen.findByTestId("np-error")).toHaveTextContent(`age: ${msg}`);
  });

  it("warns that the patient may exist already when the answer was lost", async () => {
    routes["POST /patients"] = "lost";
    await save();
    expect(await screen.findByTestId("np-error")).toHaveTextContent(/may be saved already/);
  });
});

describe("Patient page", () => {
  const record = {
    patient: { ...patient, patient_number: "P1" },
    encounters: [
      { id: "old", status: "complete", encounter_type: "OPD", department: "Cardiology", complaints: [] },
      { id: "workup", status: "in_progress", clinical_encounter_id: "e1" },
    ],
    medications: [
      { id: "m1", generic_name: "Metformin", strength: "500 mg", time_of_day: ["morning"], instructions: "After food" },
    ],
    documents: [],
    ischemia_alert: null,
  };
  const list = "GET /clinical/encounters?patient_id=p1&limit=30&skip=0";

  it("lists hub encounters, marks earlier ones and hides linked workups", async () => {
    routes["GET /patients/p1"] = [200, record];
    routes[list] = [200, { items: [pending("e1")], total: 1, skip: 0 }];
    await open(PatientProfile, { id: "p1" });
    await fireEvent.press(await screen.findByTestId("segment-Encounters"));
    expect(await screen.findByTestId("encounter-e1")).toBeTruthy();
    expect(screen.getByTestId("earlier-encounter-old")).toBeTruthy();
    expect(screen.getByText("Earlier form")).toBeTruthy();
    expect(screen.queryByTestId("earlier-encounter-workup")).toBeNull();

    await fireEvent.press(screen.getByTestId("segment-Meds"));
    expect(screen.getByText("morning")).toBeTruthy();
    expect(screen.getByText("After food")).toBeTruthy();
  });

  it("loads the next page again after it failed, not only the page already shown", async () => {
    const page = (skip: number) => `GET /clinical/encounters?patient_id=p1&limit=30&skip=${skip}`;
    routes["GET /patients/p1"] = [200, { ...record, encounters: [] }];
    routes[page(0)] = [200, { items: [pending("e1")], total: 2, skip: 0 }];
    routes[page(1)] = [500, { detail: "Page 2 failed" }];
    await open(PatientProfile, { id: "p1" });
    await fireEvent.press(await screen.findByTestId("segment-Encounters"));
    await fireEvent(await screen.findByTestId("encounter-e1"), "endReached");
    expect(await screen.findByText("Page 2 failed")).toBeTruthy();
    expect(screen.getByText("Could not load more encounters")).toBeTruthy();

    routes[page(1)] = [200, { items: [pending("e2")], total: 2, skip: 1 }];
    await fireEvent.press(screen.getByTestId("load-error-retry"));
    expect(await screen.findByTestId("encounter-e2")).toBeTruthy();
    expect(screen.getByTestId("encounter-e1")).toBeTruthy();
  });

  it("does not call a failed encounter list empty", async () => {
    routes["GET /patients/p1"] = [200, { ...record, encounters: [] }];
    routes[list] = [500, { detail: "List failed" }];
    await open(PatientProfile, { id: "p1" });
    await fireEvent.press(await screen.findByTestId("segment-Encounters"));
    expect(await screen.findByText("List failed")).toBeTruthy();
    expect(screen.queryByText("No encounters yet")).toBeNull();
  });
});

afterEach(async () => {
  await act(async () => {}); // let refetches started by the test settle
});

it("links a patient only after the doctor confirms who it is", async () => {
  routes["GET /patients"] = [200, [patient]];
  routes["PATCH /clinical/encounters/e1"] = [200, {}];
  await open(LinkPatient, { id: "e1" });
  await fireEvent.press(await screen.findByTestId("enc-patient-p1"));
  expect(screen.getByText("Link Asha Rao?")).toBeTruthy();
  expect(sent("PATCH")).toHaveLength(0);
  await fireEvent.press(screen.getByTestId("confirm-ok"));
  await waitFor(() => expect(sent("PATCH")[0].body).toEqual({ patient_id: "p1" }));
  await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
});

it("linking a patient after a browser reload ends on the encounter, with no history to go back to", async () => {
  mockHistory = false;
  routes["GET /patients"] = [200, [patient]];
  routes["PATCH /clinical/encounters/e1"] = [200, {}];
  await open(LinkPatient, { id: "e1" });
  await fireEvent.press(screen.getByTestId("header-back"));
  expect(mockRouter.replace).toHaveBeenCalledWith("/history/e1");
  mockRouter.replace.mockClear();
  await fireEvent.press(await screen.findByTestId("enc-patient-p1"));
  await fireEvent.press(screen.getByTestId("confirm-ok"));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/history/e1"));
  expect(mockRouter.back).not.toHaveBeenCalled();
});

it("a late answer to linking a patient does not close the screen the doctor has moved to", async () => {
  routes["GET /patients"] = [200, [patient]];
  routes["PATCH /clinical/encounters/e1"] = [200, {}];
  await open(LinkPatient, { id: "e1" });
  await fireEvent.press(await screen.findByTestId("enc-patient-p1"));
  mockFocused = false;
  await fireEvent.press(screen.getByTestId("confirm-ok"));
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith("Patient linked", "success"));
  expect(mockRouter.back).not.toHaveBeenCalled();
  expect(mockRouter.replace).not.toHaveBeenCalled();
});
