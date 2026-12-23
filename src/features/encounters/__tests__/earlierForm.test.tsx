// The earlier encounter form: medicines read by AI from a photo or PDF are a draft until the doctor has checked each one.
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import EarlierEncounter from "@/app/encounter/[id]";

// jest.mock calls are hoisted above the imports by babel-jest.
jest.mock("@/config/env", () => ({ env: { backendUrl: "https://api.test", googleClientId: "" } }));
jest.mock("@/lib/storage", () => ({ storage: { secureGet: async () => "tok" } }));
jest.mock("@/lib/upload", () => ({ uploadForm: jest.fn(async () => ({ id: "att1" })) }));
jest.mock("@/components/Icon", () => ({ Icon: () => null }));
jest.mock("@/components/toast", () => ({ useToast: () => ({ show: mockToast }) }));
jest.mock("@react-native-community/slider", () => () => null);
jest.mock("expo-image-picker", () => ({}));
jest.mock("expo-document-picker", () => ({
  getDocumentAsync: async () => ({ canceled: false, assets: [{ uri: "blob:x", name: "old-rx.pdf", file: {} }] }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({ id: "old1" }),
}));
jest.mock("@gorhom/bottom-sheet", () => {
  const { forwardRef, useImperativeHandle } = jest.requireActual("react");
  const { ScrollView } = jest.requireActual("react-native");
  const Sheet = forwardRef(function Sheet({ children, onClose }: any, ref: any) {
    useImperativeHandle(ref, () => ({ expand() {}, close: () => (mockClose(), onClose?.()) }));
    return children;
  });
  return { __esModule: true, default: Sheet, BottomSheetScrollView: ScrollView, BottomSheetBackdrop: () => null };
});

const mockToast = jest.fn();
const mockClose = jest.fn();
const mockRouter = { push: jest.fn(), back: jest.fn() };

const patient = { id: "p1", first_name: "Asha", last_name: "Rao", mrn: "M1", sex: "Female", age: 40 };
const telma = {
  id: "x1",
  source: "AI_OCR",
  generic_name: null,
  brand_name: "Telma 40",
  strength: "40 mg",
  route: "oral",
  frequency: "OD",
  duration: "90 days",
  indication: "BP",
};
const statin = { ...telma, id: "x2", generic_name: "Atorvastatin", brand_name: null, duration: null };

type Reply = [status: number, body: unknown];
let routes: Record<string, Reply>;
let requests: { path: string; body: any }[];
/** Paths that are answered only after the promise resolves. */
let held: Record<string, Promise<void>>;
const sentTo = (path: string) => requests.filter((r) => r.path === path);

beforeEach(async () => {
  jest.clearAllMocks();
  requests = [];
  held = {};
  const encounter = { id: "old1", status: "draft", encounter_type: "OPD", department: "General Medicine" };
  routes = {
    "/encounters/old1": [200, { encounter: { ...encounter, complaints: [{ instance_id: "c1", id: "c" }] }, patient }],
    "/patients/p1": [200, { patient, medications: [] }],
    "/medications/confirm": [200, { saved: [] }],
  };
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit) => {
    const path = url.replace("https://api.test/api", "");
    const gaveUp = new Promise((_, reject) =>
      init.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
    );
    if (init.body) {
      requests.push({ path, body: JSON.parse(init.body as string) });
      await Promise.race([held[path], gaveUp]);
    }
    const [status, body] = routes[path] ?? [200, []];
    return { ok: status < 400, status, headers: { get: () => "application/json" }, json: async () => body };
  }) as any;
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
  await render(
    <QueryClientProvider client={client}>
      <EarlierEncounter />
    </QueryClientProvider>,
  );
  await screen.findByTestId("med-upload-pdf");
});
afterEach(async () => {
  await act(async () => {}); // let refetches started by the test settle
});

const readPdf = (medications: unknown[], missed = {}) => {
  routes["/medications/extract"] = [200, { medications, pages: 4, pages_failed: [], items_unread: 0, ...missed }];
  return fireEvent.press(screen.getByTestId("med-upload-pdf"));
};

it("says which pages and medicines were not read, also when no medicine was", async () => {
  await readPdf([telma], { pages_failed: [2, 3], items_unread: 2 });
  expect(await screen.findByText(/Pages 2, 3 could not be read/)).toBeTruthy();
  expect(screen.getByText(/name could not be read: 2/)).toBeTruthy();

  await readPdf([], { pages_failed: [1] });
  expect(await screen.findByText(/Page 1 could not be read/)).toBeTruthy();
  expect(screen.getByText("No medicines were read")).toBeTruthy();
});

it("shows everything that will be saved, and adds only what the doctor ticked", async () => {
  await readPdf([telma, statin]);
  for (const value of ["Telma 40", "Atorvastatin"]) expect(await screen.findByDisplayValue(value)).toBeTruthy();
  expect(screen.getByTestId("med-duration-0").props.value).toBe("90 days");
  expect(screen.getByTestId("med-route-0").props.value).toBe("oral");
  expect(screen.getByTestId("med-indication-0").props.value).toBe("BP");
  expect(screen.getByTestId("med-duration-1").props.placeholder).toBe("Not read");
  expect(screen.getByTestId("confirm-meds")).toBeDisabled();

  await fireEvent.changeText(screen.getByTestId("med-duration-0"), "30 days");
  await fireEvent.press(screen.getByTestId("med-check-0"));
  await fireEvent.press(screen.getByTestId("confirm-meds"));
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith("1 medication(s) added", "success"));
  const { medications } = sentTo("/medications/confirm")[0].body;
  expect(medications).toHaveLength(1);
  expect(medications[0]).toMatchObject({ brand_name: "Telma 40", duration: "30 days", source: "AI_OCR" });

  // The one that was not ticked is still there to decide on.
  expect(mockClose).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue("Atorvastatin")).toBeTruthy();
  expect(screen.queryByDisplayValue("Telma 40")).toBeNull();
  await fireEvent.press(screen.getByTestId("med-check-0"));
  await fireEvent.press(screen.getByTestId("confirm-meds"));
  await waitFor(() => expect(mockClose).toHaveBeenCalled());
});

it("does not add a medicine without a name", async () => {
  await readPdf([telma]);
  await fireEvent.changeText(await screen.findByTestId("med-brand_name-0"), " ");
  await fireEvent.press(screen.getByTestId("med-check-0"));
  await fireEvent.press(screen.getByTestId("confirm-meds"));
  expect(mockToast).toHaveBeenCalledWith("Enter the medicine name.", "error");
  expect(sentTo("/medications/confirm")).toHaveLength(0);
});

it("adds a medicine once on a double tap, and says when it may already be stored", async () => {
  await fireEvent.press(screen.getByTestId("add-manual-med"));
  await fireEvent.changeText(screen.getByTestId("med-generic_name-0"), "Metformin");
  routes["/medications/confirm"] = [502, {}];
  let answer!: () => void;
  held["/medications/confirm"] = new Promise<void>((resolve) => (answer = resolve));
  await fireEvent.press(screen.getByTestId("confirm-meds"));
  await fireEvent.press(screen.getByTestId("confirm-meds"));
  expect(screen.getByTestId("confirm-meds")).toBeDisabled();
  await act(async () => answer());
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith(expect.stringMatching(/may already be stored/), "error"));
  expect(sentTo("/medications/confirm")).toHaveLength(1);
  expect(screen.getByDisplayValue("Metformin")).toBeTruthy();
  expect(screen.getByTestId("confirm-meds")).toBeEnabled();
});

it("shows a failed reading as a failure with its reason, and tries the same file again", async () => {
  await readPdf([]);
  await screen.findByText("No medicines were read");
  routes["/medications/extract"] = [503, { detail: "The reader is not available" }];
  await fireEvent.press(screen.getByTestId("med-upload-pdf"));
  expect(await screen.findByTestId("med-read-error")).toHaveTextContent("The reader is not available");
  expect(screen.queryByText("No medicines were read")).toBeNull();

  routes["/medications/extract"] = [200, { medications: [telma] }];
  await fireEvent.press(screen.getByTestId("med-read-retry"));
  expect(await screen.findByDisplayValue("Telma 40")).toBeTruthy();
});

it("a medicine typed by hand is not called AI, and is ready to add", async () => {
  await fireEvent.press(screen.getByTestId("add-manual-med"));
  await fireEvent.changeText(screen.getByTestId("med-generic_name-0"), "Metformin");
  expect(screen.queryByText(/Read by AI/)).toBeNull();
  expect(screen.getByTestId("med-strength-0").props.placeholder).toBe("Not entered");
  await fireEvent.press(screen.getByTestId("confirm-meds"));
  await waitFor(() => expect(sentTo("/medications/confirm")).toHaveLength(1));
  expect(sentTo("/medications/confirm")[0].body.medications[0]).toMatchObject({
    generic_name: "Metformin",
    source: "DOCTOR",
  });
});

describe("slow AI answers", () => {
  let answer = () => {};
  const wait = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
  beforeEach(() => {
    const slow = new Promise<void>((resolve) => (answer = resolve));
    held = { "/medications/extract": slow, "/documents/generate": slow };
    jest.useFakeTimers();
  });
  afterEach(() => jest.useRealTimers());

  it("reading a long PDF may take as long as in the newer form", async () => {
    await readPdf([telma]);
    await wait(275_000);
    expect(screen.queryByTestId("med-read-error")).toBeNull();
    answer();
    await wait(1000);
    expect(screen.getByDisplayValue("Telma 40")).toBeTruthy();
  });

  it("a document that takes minutes is waited for, not reported as failed and made twice", async () => {
    routes["/documents/generate"] = [200, { id: "d1" }];
    const pressed = fireEvent.press(screen.getByTestId("gen-hopi")); // settles once the document is made
    await jest.advanceTimersByTimeAsync(275_000);
    expect(mockToast).not.toHaveBeenCalled();
    answer();
    await pressed;
    expect(mockRouter.push).toHaveBeenCalledWith("/document/d1");
  });
});
