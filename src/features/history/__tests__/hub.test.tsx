// The rules of the encounter form on the hub screen: what completes it, what stops it, and what a lock leaves open.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import HistoryHub from "@/app/history/[id]/index";
import { dropUnsaved, forgetUnsaved, keepUnsaved, type Unsaved } from "@/features/history/saves";
import { ApiError } from "@/lib/api";

const mockApi = jest.fn();
const mockFlush = jest.fn();
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };

jest.mock("@/lib/api", () => ({
  ApiError: class extends Error {},
  apiFetch: (...args: unknown[]) => mockApi(...args),
}));
jest.mock("@/features/neuro/caseSync", () => ({ flushNeuroCase: (id: string) => mockFlush(id) }));
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => ({ id: "e1" }) }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const hub = (over: { status?: string; open_addendum?: object; counts?: object; patient?: null } = {}) => ({
  encounter: {
    id: "e1",
    status: over.status ?? "in_progress",
    setting: "OPD",
    encounter_at: "2026-12-23T10:00:00+00:00",
    history_status: "in_progress",
    complaints: [],
  },
  open_addendum: over.open_addendum ?? null,
  after_lock_pending: false,
  neuro: null,
  patient: over.patient === null ? null : { id: "p1", first_name: "Test" },
  checklists: [],
  counts: { prescription_items: 0, documents: 0, addenda: 0, ...over.counts },
});

/** GET answers with the encounter; every write goes to `write`. */
async function open(encounter: object, write: jest.Mock = jest.fn().mockResolvedValue({})) {
  mockApi.mockImplementation(async (path: string, opts?: { method?: string }) =>
    opts?.method ? write(path, opts) : encounter,
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
  await render(
    <QueryClientProvider client={client}>
      <HistoryHub />
    </QueryClientProvider>,
  );
  await screen.findByTestId("history-hub-header");
  return write;
}
const press = async (id: string) => fireEvent.press(await screen.findByTestId(id));

beforeEach(() => {
  jest.clearAllMocks();
  mockFlush.mockResolvedValue(undefined);
  forgetUnsaved();
});

describe("a section that is not saved yet", () => {
  const change = (send: () => Promise<boolean>, failed = false): Unsaved => ({
    record: "pulse-bp/e1",
    label: "Pulse & BP",
    hub: "e1",
    href: "/history/e1/pulse-bp",
    value: {},
    send,
    open: false,
    failed,
    refused: false,
  });

  it("is waited for before the encounter is completed", async () => {
    const order: string[] = [];
    const pulse = change(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
      order.push("pulse");
      dropUnsaved(pulse);
      return true;
    });
    keepUnsaved(pulse);
    await open(
      hub(),
      jest.fn(async () => order.push("complete")),
    );
    await press("hub-complete");
    await press("lock-sheet-confirm");
    await waitFor(() => expect(order).toEqual(["pulse", "complete"]));
  });

  it("stops the completion when it cannot be saved, is named, and can be opened", async () => {
    keepUnsaved(change(async () => false, true));
    const write = await open(hub());
    expect(screen.getByText("Not saved: Pulse & BP")).toBeTruthy();
    await press("hub-complete");
    await press("lock-sheet-confirm");
    expect(await screen.findByText(/^Pulse & BP: your last change is not saved/)).toBeTruthy();
    expect(write).not.toHaveBeenCalled();
    await press("lock-sheet-fix");
    expect(mockRouter.push).toHaveBeenCalledWith("/history/e1/pulse-bp");
  });
});

describe("a change that was refused", () => {
  const refused: Unsaved = {
    record: "document/d1",
    label: "History",
    hub: "e1",
    href: "/document/d1",
    value: "Warfarin 3 mg",
    send: async () => true,
    open: false,
    failed: true,
    refused: true,
  };

  it("stops the completion until the doctor discards it, which needs a confirmation", async () => {
    keepUnsaved(refused);
    const write = await open(hub());
    await press("hub-complete");
    await press("lock-sheet-confirm");
    expect(await screen.findByText(/^History: your last change is not saved/)).toBeTruthy();
    expect(write).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText("Cancel"));

    await press("hub-not-saved-discard");
    expect(screen.getByText(/^History: what you typed there is removed/)).toBeTruthy();
    expect(screen.getByTestId("hub-not-saved")).toBeTruthy();
    await press("discard-sheet-confirm");
    expect(screen.queryByTestId("hub-not-saved")).toBeNull();

    await press("hub-complete");
    await press("lock-sheet-confirm");
    await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
  });

  it("cannot be discarded when it only waits for the connection", async () => {
    keepUnsaved({ ...refused, refused: false });
    await open(hub());
    expect(screen.getByTestId("hub-not-saved-open")).toBeTruthy();
    expect(screen.queryByTestId("hub-not-saved-discard")).toBeNull();
  });
});

it("does not complete when the session ended while a section was being saved", async () => {
  keepUnsaved({
    record: "exam/e1",
    label: "Examination",
    hub: "e1",
    href: "/history/e1/exam",
    value: "Murmur",
    send: async () => {
      forgetUnsaved(); // signed out; the sign-in that follows gives the API client a new token
      return false;
    },
    open: false,
    failed: false,
    refused: false,
  });
  const write = await open(hub());
  await press("hub-complete");
  await press("lock-sheet-confirm");
  expect(await screen.findByText(/^Examination: your last change is not saved/)).toBeTruthy();
  expect(write).not.toHaveBeenCalled();
});

it("saves neurology first and completes only after the doctor confirms", async () => {
  const write = await open(hub());
  await press("hub-complete");
  expect(write).not.toHaveBeenCalled();
  expect(screen.getByText(/every section is locked. Changes then need an addendum/)).toBeTruthy();

  await press("lock-sheet-confirm");
  await waitFor(() =>
    expect(write).toHaveBeenCalledWith("/clinical/encounters/e1", { method: "PATCH", body: { status: "completed" } }),
  );
  expect(mockFlush.mock.invocationCallOrder[0]).toBeLessThan(write.mock.invocationCallOrder[0]);
});

it("does not complete while neurology text is unsaved, and says why", async () => {
  mockFlush.mockRejectedValue(new Error("Neurology findings are not saved."));
  const write = await open(hub());
  await press("hub-complete");
  await press("lock-sheet-confirm");
  expect(await screen.findByText("Neurology findings are not saved.")).toBeTruthy();
  expect(write).not.toHaveBeenCalled();

  await press("lock-sheet-fix");
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: "/neuro/case", params: { encounter: "e1" } });
});

it("offers the prescription when the API refuses because there is none", async () => {
  const refusal = Object.assign(new (ApiError as any)("Add a prescription first."), { status: 422 });
  const write = jest.fn().mockRejectedValue(refusal);
  await open(hub(), write);
  await press("hub-complete");
  await press("lock-sheet-confirm");
  expect(await screen.findByText("Add a prescription first.")).toBeTruthy();
  await press("lock-sheet-fix");
  expect(mockRouter.push).toHaveBeenCalledWith("/history/e1/prescription");
});

it("leads to linking a patient when there is none", async () => {
  const refusal = Object.assign(new (ApiError as any)("Link a patient first."), { status: 422 });
  await open(hub({ patient: null }), jest.fn().mockRejectedValue(refusal));
  await press("hub-link-patient");
  expect(mockRouter.push).toHaveBeenLastCalledWith("/history/e1/patient");
  await press("hub-complete");
  await press("lock-sheet-confirm");
  expect((await screen.findByTestId("lock-sheet-fix")).props.accessibilityState?.disabled).toBeFalsy();
  mockRouter.push.mockClear();
  await press("lock-sheet-fix");
  expect(mockRouter.push).toHaveBeenCalledWith("/history/e1/patient");
});

it("only offers an addendum on a locked encounter, and needs a reason for it", async () => {
  const write = await open(hub({ status: "completed" }));
  expect(screen.getByTestId("lock-notice")).toBeTruthy();
  for (const id of ["hub-complete", "hub-remove", "hub-history-complete"]) expect(screen.queryByTestId(id)).toBeNull();

  await press("hub-start-addendum");
  await fireEvent.changeText(screen.getByTestId("addendum-reason"), "abc ");
  await press("addendum-sheet-confirm");
  expect(write).not.toHaveBeenCalled();

  await fireEvent.changeText(screen.getByTestId("addendum-reason"), "Dose corrected");
  await press("addendum-sheet-confirm");
  await waitFor(() =>
    expect(write).toHaveBeenCalledWith("/clinical/encounters/e1/reopen", {
      method: "POST",
      body: { reason: "Dose corrected" },
    }),
  );
});

it("finalises the open addendum, saving neurology first, and does not offer to remove the encounter", async () => {
  const addendum = { id: "a2", seq: 2, reason: "Dose corrected", started_by_name: "Dr Test", started_at: null };
  const write = await open(hub({ open_addendum: addendum, counts: { addenda: 2 } }));
  expect(screen.getByText("Addendum 2 open: Dose corrected")).toBeTruthy();
  expect(screen.queryByTestId("hub-remove")).toBeNull();

  await press("hub-finalise");
  await press("lock-sheet-confirm");
  await waitFor(() =>
    expect(write).toHaveBeenCalledWith("/clinical/encounters/e1/addenda/a2/finalise", { method: "POST" }),
  );
  expect(mockFlush).toHaveBeenCalledWith("e1");
});

it("removes a draft only after confirmation and then goes Home", async () => {
  const write = await open(hub({ status: "draft" }), jest.fn().mockResolvedValue({ id: "e1", removed: "hidden" }));
  await press("hub-remove");
  expect(write).not.toHaveBeenCalled();
  const refresh = jest.spyOn(QueryClient.prototype, "invalidateQueries");
  await press("remove-sheet-confirm");
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/(tabs)"));
  expect(write).toHaveBeenCalledWith("/clinical/encounters/e1", { method: "DELETE" });
  for (const key of ["dashboard", "clinical-encounters", "patient", "documents"])
    expect(refresh).toHaveBeenCalledWith({ queryKey: [key] });
});

it("goes Home from the header when a browser reload left no history", async () => {
  await open(hub());
  await press("header-back");
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
  mockRouter.canGoBack.mockReturnValueOnce(false);
  await press("header-back");
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
  expect(mockRouter.replace).toHaveBeenCalledWith("/(tabs)");
});
