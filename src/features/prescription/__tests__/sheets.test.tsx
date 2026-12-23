import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SafeAreaProvider } from "react-native-safe-area-context";

import PrescriptionScreen from "@/app/history/[id]/prescription";
import { queryClient } from "@/lib/query-client";
import { useReadPrescription, usePrescriptionWrites } from "../api";
import { InstructionsSheet } from "../InstructionsSheet";
import { MedicineSheet } from "../MedicineSheet";
import { PatientListSheet } from "../PatientListSheet";
import { ReviewSheet } from "../ReviewSheet";
import type { PatientMedicine, Prescription, PrescriptionItem } from "../types";

jest.mock("@/config/env", () => ({ env: { backendUrl: "https://api.test", googleClientId: "" } }));
jest.mock("@/lib/storage", () => ({ storage: { secureGet: jest.fn(async () => null) } }));
jest.mock("@/lib/upload", () => ({ uploadForm: jest.fn(async () => ({ id: "att1" })) }));
jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ id: "e1" }),
  useRouter: () => mockRouter,
}));
jest.mock("@/components/Icon", () => ({ Icon: () => null }));
jest.mock("@/components/toast", () => ({ useToast: () => mockToast }));
jest.mock("@shopify/flash-list", () => ({ FlashList: jest.requireActual("react-native").FlatList }));

const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) };
const mockToast = { show: jest.fn() };

const base = "https://api.test/api/clinical/encounters/e1/prescription";
const item: PrescriptionItem = {
  item_key: "m0001",
  revision: 1,
  generic_name: "Metformin",
  strength: "500 mg",
  frequency: "BD",
  duration: null,
  time_of_day: [],
  instructions: null,
  source: "manual",
  source_medication_id: null,
};
const prescription = (items: PrescriptionItem[], patch: Partial<Prescription> = {}): Prescription => ({
  items,
  no_medicines: false,
  general_instructions: [],
  patient_medicines: [],
  ready: true,
  locked: false,
  document: null,
  ...patch,
});

const listed: PatientMedicine = {
  ...item,
  id: "pm2",
  generic_name: "Aspirin",
  strength: "75 mg",
  brand_name: null,
  created_at: null,
  on_prescription: false,
};

type Reply = { status?: number; body: unknown };
/** While set, the answer to a write is held back: `await act(async () => release())` sends it. */
let held: Promise<void> | null = null;
let release = () => {};
const holdWrites = () => (held = new Promise((resolve) => (release = resolve)));
const requests: { method: string; url: string; body: any }[] = [];
function mockApi(reply: (method: string, url: string) => Reply) {
  requests.length = 0;
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    if (method !== "GET") requests.push({ method, url, body: JSON.parse(init.body as string) });
    if (method !== "GET" && url.startsWith(base)) await held;
    const { status = 200, body } = reply(method, url);
    return { ok: status < 400, status, headers: { get: () => "application/json" }, json: async () => body };
  }) as any;
}

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
let client: QueryClient;
const show = (ui: React.ReactElement) =>
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </SafeAreaProvider>,
  );

beforeEach(() => {
  held = null;
  jest.clearAllMocks();
  // The app's own settings for saves. Infinity: otherwise the cache's clean-up timers keep Jest running for minutes.
  client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { ...queryClient.getDefaultOptions().mutations, gcTime: Infinity },
    },
  });
});
afterEach(() => client.clear());

it("keeps the doctor's text after a stale revision and replaces the newer one on the next save", async () => {
  let current = item;
  mockApi((method) => {
    if (method === "GET") return { body: prescription([current]) };
    if (current.revision === 1) {
      current = { ...item, revision: 2, strength: "850 mg" };
      return { status: 409, body: { detail: "The prescription changed elsewhere" } };
    }
    return { body: current };
  });
  const onClose = jest.fn();
  await show(<MedicineSheet encounterId="e1" item={item} onClose={onClose} />);
  await fireEvent.changeText(screen.getByTestId("medicine-strength"), "1 g");
  await fireEvent.press(screen.getByTestId("medicine-save"));

  await waitFor(() => expect(screen.getByTestId("sheet-error")).toHaveTextContent(/now says: Metformin 850 mg/));
  expect(screen.getByTestId("medicine-strength").props.value).toBe("1 g");
  expect(onClose).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByTestId("medicine-save"));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(requests.map((r) => [r.method, r.url, r.body.expected_revision, r.body.strength])).toEqual([
    ["PUT", `${base}/items/m0001`, 1, "1 g"],
    ["PUT", `${base}/items/m0001`, 2, "1 g"],
  ]);
});

it("asks before closing a form with unsaved text", async () => {
  mockApi(() => ({ body: prescription([]) }));
  const onClose = jest.fn();
  await show(<MedicineSheet encounterId="e1" item={null} onClose={onClose} />);
  await fireEvent.changeText(screen.getByTestId("medicine-name"), "Paracetamol");
  await fireEvent.press(screen.getByTestId("sheet-close"));
  expect(onClose).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId("sheet-discard"));
  expect(onClose).toHaveBeenCalled();
});

it("fails a save at once when the browser is offline, and keeps the text to try again", async () => {
  let offline = true;
  mockApi((method) => {
    if (method === "GET") return { body: prescription([]) };
    if (offline) throw new TypeError("Failed to fetch");
    return { body: { items: [item] } };
  });
  const onClose = jest.fn();
  await show(<MedicineSheet encounterId="e1" item={null} onClose={onClose} />);
  await fireEvent.changeText(screen.getByTestId("medicine-name"), "Paracetamol");
  onlineManager.setOnline(false);
  try {
    await fireEvent.press(screen.getByTestId("medicine-save"));
    await waitFor(() =>
      expect(screen.getByTestId("sheet-error")).toHaveTextContent(
        "Could not reach the server. Check your connection and try again.",
      ),
    );
    expect(screen.getByTestId("medicine-name").props).toMatchObject({ value: "Paracetamol", editable: true });
    await fireEvent.press(screen.getByTestId("sheet-close"));
    expect(screen.getByTestId("sheet-discard")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("sheet-keep"));
  } finally {
    onlineManager.setOnline(true);
  }
  offline = false;
  expect(onClose).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId("medicine-save"));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
});

it("can still add the others when a ticked medicine turns out to be on the prescription", async () => {
  const statin = { ...listed, id: "pm3", generic_name: "Statin" };
  let posts = 0;
  mockApi((method) => {
    if (method === "GET")
      return { body: prescription([], { patient_medicines: [{ ...listed, on_prescription: posts > 0 }, statin] }) };
    posts += 1;
    if (posts === 1) throw new TypeError("Failed to fetch"); // saved, but the answer was lost
    if (posts === 2) return { status: 409, body: { detail: "Medicine 1 is already on the prescription" } };
    return { body: { items: [] } };
  });
  const onClose = jest.fn();
  await show(<PatientListSheet encounterId="e1" onClose={onClose} />);
  await fireEvent.press(await screen.findByTestId("patient-medicine-pm2"));
  await fireEvent.press(screen.getByTestId("patient-list-add"));
  await screen.findByTestId("sheet-error");
  await fireEvent.press(screen.getByTestId("patient-medicine-pm3"));
  await fireEvent.press(screen.getByTestId("patient-list-add"));

  await waitFor(() => expect(screen.getByTestId("patient-medicine-pm2")).toBeDisabled());
  expect(screen.getByTestId("patient-medicine-pm2")).not.toBeChecked();
  expect(screen.getByTestId("patient-medicine-pm3")).toBeChecked();
  await fireEvent.press(screen.getByTestId("patient-list-add"));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(requests[2].body.items.map((i: { generic_name: string }) => i.generic_name)).toEqual(["Statin"]);
});

function Reader({ onClose }: { onClose: () => void }) {
  const read = useReadPrescription("e1", "p1");
  const { mutate } = read;
  React.useEffect(() => mutate({ uri: "file:///rx.pdf", name: "rx.pdf", file: undefined }), [mutate]);
  return <ReviewSheet encounterId="e1" read={read} onClose={onClose} />;
}

it("adds only the medicines the doctor ticked and keeps the others in the review", async () => {
  mockApi((method, url) => {
    if (url.endsWith("/medications/extract"))
      return {
        body: {
          medications: [{ generic_name: "Amlodipine", strength: "5 mg" }, { brand_name: "Dolo 650" }],
          pages: 2,
          pages_failed: [2],
          reader: "test",
        },
      };
    return { body: method === "GET" ? prescription([]) : { items: [] } };
  });
  const onClose = jest.fn();
  await show(<Reader onClose={onClose} />);
  await waitFor(() => expect(screen.getByTestId("draft-0")).toBeTruthy());

  expect(screen.getByText("Read by AI. Check every medicine against the original.")).toBeTruthy();
  expect(screen.getByTestId("review-missed")).toHaveTextContent(/Page 2 could not be read/);
  expect(screen.getByTestId("draft-0-frequency").props.placeholder).toBe("Not read");
  expect(screen.getByTestId("draft-0-check")).not.toBeChecked();
  await fireEvent.press(screen.getByTestId("review-add"));
  expect(requests.filter((r) => r.url.startsWith(base))).toEqual([]);

  await fireEvent.press(screen.getByTestId("draft-1-check"));
  expect(screen.getByTestId("draft-1-check")).toBeChecked();
  await fireEvent.press(screen.getByTestId("review-add"));
  await waitFor(() => expect(screen.queryByTestId("draft-1")).toBeNull());
  expect(requests.filter((r) => r.url.startsWith(base)).map((r) => r.body)).toEqual([
    { items: [{ generic_name: "Dolo 650", time_of_day: [], source: "photo" }] },
  ]);
  expect(screen.getByTestId("draft-0")).toBeTruthy();
  expect(onClose).not.toHaveBeenCalled();
});

function Instructions({ onClose }: { onClose: () => void }) {
  const { savePlan } = usePrescriptionWrites("e1");
  return <InstructionsSheet prescription={prescription([item])} savePlan={savePlan} onClose={onClose} />;
}

/** Every sheet, filled in up to its save button; `fields` are what the doctor could still touch. */
const sheets = [
  {
    name: "medicine form",
    sheet: (onClose: () => void) => <MedicineSheet encounterId="e1" item={null} onClose={onClose} />,
    fill: async () => fireEvent.changeText(await screen.findByTestId("medicine-name"), "Aspirin"),
    save: "medicine-save",
    text: "medicine-name",
    ticks: ["medicine-time-morning"],
  },
  {
    name: "patient's list",
    sheet: (onClose: () => void) => <PatientListSheet encounterId="e1" onClose={onClose} />,
    fill: async () => fireEvent.press(await screen.findByTestId("patient-medicine-pm2")),
    save: "patient-list-add",
    ticks: ["patient-medicine-pm2"],
  },
  {
    name: "review of a read prescription",
    sheet: (onClose: () => void) => <Reader onClose={onClose} />,
    fill: async () => fireEvent.press(await screen.findByTestId("draft-0-check")),
    save: "review-add",
    text: "draft-0-strength",
    ticks: ["draft-0-check", "draft-0-time-morning"],
  },
  {
    name: "general instructions",
    sheet: (onClose: () => void) => <Instructions onClose={onClose} />,
    fill: async () => {
      await fireEvent.press(await screen.findByTestId("instructions-add-line"));
      await fireEvent.changeText(screen.getByTestId("line-own-0"), "Rest");
    },
    save: "instructions-save",
    text: "line-own-0",
    ticks: ["line-own-0-remove"],
  },
];

describe.each(sheets)("while the $name is saving", ({ sheet, fill, save, text, ticks }) => {
  const onClose = jest.fn();
  let view: Awaited<ReturnType<typeof show>>;
  beforeEach(async () => {
    mockApi((method, url) => {
      if (url.endsWith("/medications/extract"))
        return { body: { medications: [{ generic_name: "Aspirin", strength: "75 mg" }] } };
      if (url.endsWith("/instruction-bundles")) return { body: { bundles: [] } };
      if (method === "PUT") return { body: { no_medicines: false, general_instructions: [{ text: "Rest" }] } };
      return { body: prescription([], { patient_medicines: [listed] }) };
    });
    view = await show(sheet(onClose));
    await fill();
    holdWrites();
    await fireEvent.press(screen.getByTestId(save));
    await waitFor(() => expect(requests.some((r) => r.url.startsWith(base))).toBe(true));
    await waitFor(() => expect(screen.getByTestId(save)).toBeDisabled()); // the sheet shows it is saving
  });

  it("cannot be closed or changed, and closes when the answer comes", async () => {
    await fireEvent.press(screen.getByTestId("sheet-close"));
    expect(screen.queryByTestId("sheet-discard")).toBeNull();
    if (text) expect(screen.getByTestId(text).props.editable).toBe(false);
    for (const id of ticks) expect(screen.getByTestId(id)).toBeDisabled();
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => release());
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("does not close another sheet when the answer comes after this one is gone", async () => {
    await view.unmount();
    await act(async () => release());
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 50))));
    expect(client.isMutating()).toBe(0);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("the screen", () => {
  const encounter = (status: string) => ({ encounter: { status }, patient: { id: "p1" } });

  it("shows what was saved, and says the list may be old, when the reload after a save fails", async () => {
    let down = false;
    mockApi((method, url) => {
      if (method === "GET") {
        if (down) return { status: 503, body: { detail: "Down" } };
        return { body: url.includes("/prescription") ? prescription([item]) : encounter("in_progress") };
      }
      down = true;
      if (url.endsWith("/plan")) return { body: { no_medicines: true, general_instructions: [] } };
      if (url.endsWith("/items")) return { body: { items: [{ ...item, item_key: "m0002", generic_name: "Aspirin" }] } };
      return { body: { ...item, revision: 2, strength: "850 mg" } };
    });
    await show(<PrescriptionScreen />);
    await fireEvent.press(await screen.findByTestId("medicine-m0001-edit"));
    expect(screen.queryByTestId("prescription-stale")).toBeNull();
    await fireEvent.changeText(screen.getByTestId("medicine-strength"), "850 mg");
    await fireEvent.press(screen.getByTestId("medicine-save"));

    expect(await screen.findByText("Metformin 850 mg")).toBeTruthy();
    expect(await screen.findByText("Could not refresh. This list may be out of date.")).toBeTruthy();

    await fireEvent.press(screen.getByTestId("medicine-m0001-remove"));
    await fireEvent.press(screen.getByTestId("medicine-m0001-remove-confirm"));
    await waitFor(() => expect(screen.queryByTestId("medicine-m0001")).toBeNull());
    expect(requests[1].body).toEqual({ expected_revision: 2 });

    await fireEvent(screen.getByTestId("no-medicines"), "valueChange", true);
    await waitFor(() => expect(screen.getByTestId("save-status-saved")).toBeTruthy());
    expect(screen.getByTestId("no-medicines").props.value).toBe(true);

    await fireEvent.press(screen.getByTestId("add-by-hand"));
    await fireEvent.changeText(screen.getByTestId("medicine-name"), "Aspirin");
    await fireEvent.press(screen.getByTestId("medicine-save"));
    expect(await screen.findByTestId("medicine-m0002")).toBeTruthy();
    expect(screen.queryByTestId("no-medicines")).toBeNull();
  });

  it("does not offer to keep a medicine whose removal is on its way, and says when it is gone", async () => {
    let items = [item, { ...item, item_key: "m0002", generic_name: "Aspirin" }];
    mockApi((method, url) => {
      if (method !== "GET") items = items.slice(1);
      return { body: url.includes("/prescription") ? prescription(items) : encounter("in_progress") };
    });
    await show(<PrescriptionScreen />);
    await fireEvent.press(await screen.findByTestId("medicine-m0001-remove"));
    expect(screen.getByTestId("medicine-m0001-keep")).toBeEnabled();
    holdWrites();
    await fireEvent.press(screen.getByTestId("medicine-m0001-remove-confirm"));
    await waitFor(() => expect(screen.getByTestId("medicine-m0001-keep")).toBeDisabled());
    expect(screen.getByTestId("medicine-m0002-remove")).toBeDisabled();
    expect(mockToast.show).not.toHaveBeenCalled();

    await act(async () => release());
    await waitFor(() => expect(screen.queryByTestId("medicine-m0001")).toBeNull());
    expect(mockToast.show).toHaveBeenCalledWith("Medicine removed: Metformin 500 mg", "success");
    expect(screen.getByTestId("medicine-m0002-remove")).toBeEnabled();
  });

  it("drops a failed no-medicines mark once a medicine is on the prescription", async () => {
    let items: PrescriptionItem[] = [];
    mockApi((method, url) => {
      if (url.endsWith("/plan")) return { status: 500, body: { detail: "Down" } };
      if (method === "POST") {
        items = [item];
        return { body: { items } };
      }
      return { body: url.includes("/prescription") ? prescription(items) : encounter("in_progress") };
    });
    await show(<PrescriptionScreen />);
    await fireEvent(await screen.findByTestId("no-medicines"), "valueChange", true);
    expect(await screen.findByTestId("save-status-error")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("add-by-hand"));
    await fireEvent.changeText(screen.getByTestId("medicine-name"), "Metformin");
    await fireEvent.press(screen.getByTestId("medicine-save"));
    expect(await screen.findByTestId("medicine-m0001")).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId("save-status-error")).toBeNull());
  });

  describe("a change that the API stored but whose answer was lost", () => {
    let now: Prescription;
    const open = async (items: PrescriptionItem[], store: (body: any) => PrescriptionItem[]) => {
      now = prescription(items);
      mockApi((method, url) => {
        if (method === "GET") return { body: url.includes("/prescription") ? now : encounter("in_progress") };
        now = prescription(store(requests.at(-1)!.body));
        throw new TypeError("Failed to fetch");
      });
      await show(<PrescriptionScreen />);
      await screen.findByTestId("add-by-hand");
    };
    const saveAndDiscard = async (field: string, text: string) => {
      await fireEvent.changeText(screen.getByTestId(field), text);
      await fireEvent.press(screen.getByTestId("medicine-save"));
      await screen.findByTestId("sheet-error");
      await fireEvent.press(screen.getByTestId("sheet-close"));
      await fireEvent.press(screen.getByTestId("sheet-discard"));
    };

    it("says that the list may be old while there is no connection to reload it", async () => {
      await open([item], (body) => [{ ...item, revision: 2, strength: body.strength }]);
      await fireEvent.press(screen.getByTestId("medicine-m0001-edit"));
      onlineManager.setOnline(false);
      try {
        await saveAndDiscard("medicine-strength", "1 g");
        expect(screen.getByText("Metformin 500 mg")).toBeTruthy();
        expect(screen.getByTestId("prescription-stale")).toBeTruthy();
      } finally {
        await act(async () => onlineManager.setOnline(true));
      }
      expect(await screen.findByText("Metformin 1 g")).toBeTruthy();
      expect(screen.queryByTestId("prescription-stale")).toBeNull();
    });

    it("shows the added medicine, also after the doctor discards the form", async () => {
      await open([], ({ items }) => [{ ...item, ...items[0] }]);
      await fireEvent.press(screen.getByTestId("add-by-hand"));
      await saveAndDiscard("medicine-name", "Warfarin");
      expect(await screen.findByText(/^Warfarin/)).toBeTruthy();
    });

    it("shows the new dose, also after the doctor discards the form", async () => {
      await open([item], ({ strength }) => [{ ...item, revision: 2, strength }]);
      await fireEvent.press(screen.getByTestId("medicine-m0001-edit"));
      await saveAndDiscard("medicine-strength", "1 g");
      expect(await screen.findByText("Metformin 1 g")).toBeTruthy();
    });

    it("no longer lists the removed medicine", async () => {
      await open([item], () => []);
      await fireEvent.press(screen.getByTestId("medicine-m0001-remove"));
      await fireEvent.press(screen.getByTestId("medicine-m0001-remove-confirm"));
      await waitFor(() => expect(screen.queryByTestId("medicine-m0001")).toBeNull());
      expect(mockToast.show).toHaveBeenCalledWith(expect.stringMatching(/Could not reach the server/), "error");
    });
  });

  it("shows the medicine added elsewhere when the API refuses the plan, and the next save works", async () => {
    let now = prescription([], { no_medicines: true });
    mockApi((method, url) => {
      if (url.endsWith("/instruction-bundles")) return { body: { bundles: [] } };
      if (method === "GET") return { body: url.includes("/prescription") ? now : encounter("in_progress") };
      const { no_medicines, general_instructions } = requests.at(-1)!.body;
      if (no_medicines) return { status: 422, body: { detail: "Remove the medicines first" } };
      now = { ...now, no_medicines, general_instructions };
      return { body: { no_medicines, general_instructions } };
    });
    await show(<PrescriptionScreen />);
    await fireEvent.press(await screen.findByTestId("edit-instructions"));
    now = prescription([item]); // from another device
    await fireEvent.press(await screen.findByTestId("instructions-add-line"));
    await fireEvent.changeText(screen.getByTestId("line-own-0"), "Drink water");
    await fireEvent.press(screen.getByTestId("instructions-save"));
    await waitFor(() => expect(screen.getByTestId("sheet-error")).toHaveTextContent("Remove the medicines first"));
    expect(await screen.findByTestId("medicine-m0001")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("instructions-save"));
    await waitFor(() => expect(screen.queryByTestId("instructions-save")).toBeNull());
    expect(await screen.findByText("1. Drink water")).toBeTruthy();
  });

  it("goes back to the encounter when a reload left no history", async () => {
    mockApi((_method, url) => ({
      body: url.includes("/prescription") ? prescription([item]) : encounter("in_progress"),
    }));
    await show(<PrescriptionScreen />);
    await screen.findByTestId("prescription-header");
    await fireEvent.press(screen.getByTestId("header-back"));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    mockRouter.canGoBack.mockReturnValueOnce(false);
    await fireEvent.press(screen.getByTestId("header-back"));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).toHaveBeenCalledWith("/history/e1");
  });

  it("saves the no-medicines mark with the instructions, without the ids the API refuses", async () => {
    const saved = { id: "x1", bundle_key: null, item_id: null, text: "Rest" };
    mockApi((_method, url) => ({
      body: url.includes("/prescription")
        ? prescription([], { ready: false, general_instructions: [saved] })
        : encounter("in_progress"),
    }));
    await show(<PrescriptionScreen />);
    await waitFor(() => expect(screen.getByTestId("prescription-needed")).toHaveTextContent(/Add a medicine or mark/));
    await fireEvent(screen.getByTestId("no-medicines"), "valueChange", true);
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]).toEqual({
      method: "PUT",
      url: `${base}/plan`,
      body: { no_medicines: true, general_instructions: [{ text: "Rest" }] },
    });
  });

  it("adds from the patient's list, but not what is already prescribed", async () => {
    const prescribed = { ...listed, id: "pm1", generic_name: "Metformin", on_prescription: true };
    const other = { ...listed, route: "oral", indication: "stroke prevention" };
    mockApi((_method, url) => ({
      body: url.includes("/prescription")
        ? prescription([item], { patient_medicines: [prescribed, other] })
        : encounter("in_progress"),
    }));
    await show(<PrescriptionScreen />);
    await waitFor(() => expect(screen.getByTestId("add-from-list")).toBeTruthy());
    expect(screen.queryByTestId("no-medicines")).toBeNull();
    await fireEvent.press(screen.getByTestId("add-from-list"));
    expect(screen.getByText("Route: oral. For: stroke prevention")).toBeTruthy(); // seen before it is ticked
    await fireEvent.press(screen.getByTestId("patient-medicine-pm1"));
    await fireEvent.press(screen.getByTestId("patient-medicine-pm2"));
    await fireEvent.press(screen.getByTestId("patient-list-add"));
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0].body.items).toEqual([
      {
        generic_name: "Aspirin",
        strength: "75 mg",
        frequency: "BD",
        time_of_day: [],
        instructions: "Route: oral. For: stroke prevention",
        source: "patient_list",
        source_medication_id: "pm2",
      },
    ]);
  });

  it("marks draft instruction sets and saves the edited wording", async () => {
    const bundle = {
      key: "htn",
      version: 1,
      title: "Hypertension",
      review_status: "draft",
      items: [{ id: "salt", text: "Eat less salt" }],
    };
    mockApi((_method, url) => {
      if (url.endsWith("/instruction-bundles")) return { body: { bundles: [bundle] } };
      return { body: url.includes("/prescription") ? prescription([item]) : encounter("in_progress") };
    });
    await show(<PrescriptionScreen />);
    await waitFor(() => expect(screen.getByTestId("edit-instructions")).toBeTruthy());
    await fireEvent.press(screen.getByTestId("edit-instructions"));
    await waitFor(() => expect(screen.getByTestId("bundle-htn")).toBeTruthy());
    await fireEvent.press(screen.getByTestId("bundle-htn"));
    expect(screen.getByText("Draft wording, review before use")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("option-htn-salt"));
    await fireEvent.changeText(screen.getByTestId("line-htn/salt"), "Eat less salt and pickle");
    await fireEvent.press(screen.getByTestId("instructions-save"));
    await waitFor(() => expect(screen.getByTestId("save-status-saved")).toBeTruthy());
    expect(requests[0].body.general_instructions).toEqual([
      { bundle_key: "htn", item_id: "salt", text: "Eat less salt and pickle" },
    ]);
  });

  it("is read-only once the encounter is locked", async () => {
    mockApi((_method, url) => ({
      body: url.includes("/prescription") ? prescription([item], { locked: true }) : encounter("completed"),
    }));
    await show(<PrescriptionScreen />);
    await waitFor(() => expect(screen.getByTestId("lock-notice")).toBeTruthy());
    expect(screen.getByTestId("medicine-m0001")).toBeTruthy();
    for (const id of ["medicine-m0001-edit", "medicine-m0001-remove", "add-by-hand", "edit-instructions"])
      expect(screen.queryByTestId(id)).toBeNull();
  });
});
