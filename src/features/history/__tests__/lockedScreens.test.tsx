// A locked encounter is read-only everywhere: the heart workup, its ECG and the history summary.
import type { ReactElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";

import CardioScreen from "@/app/cardio/[id]";
import EcgReview from "@/app/ecg/[id]";
import HistorySummary from "@/app/history/[id]/summary";
import { forgetUnsaved } from "@/features/history/saves";

const mockApi = jest.fn();
jest.mock("@/lib/api", () => ({
  ApiError: class extends Error {},
  apiFetch: (...args: unknown[]) => mockApi(...args),
  fileLink: async () => "https://api.test/file",
}));
jest.mock("@/lib/upload", () => ({ uploadForm: jest.fn() }));
jest.mock("expo-image-picker", () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock("@/components/AskBeforeLeaving", () => ({ AskBeforeLeaving: () => null })); // needs a navigator
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("@react-native-community/slider", () => () => null);
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({ id: "x1" }),
  useNavigation: () => ({ isFocused: () => true }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const lock = { encounter_id: "e1", locked: true, status: "completed", addendum_id: null };
const writes = () => mockApi.mock.calls.filter(([, opts]) => opts?.method);

async function open(screenUnderTest: ReactElement, answers: Record<string, unknown>) {
  mockApi.mockImplementation(async (path: string) => answers[path] ?? []);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await render(<QueryClientProvider client={client}>{screenUnderTest}</QueryClientProvider>);
  await screen.findByTestId("lock-notice");
}
const absent = (...ids: string[]) => ids.forEach((id) => expect(screen.queryByTestId(id)).toBeNull());

beforeEach(() => mockApi.mockReset());

it("heart workup: no upload, no generate, and a tap changes and saves nothing", async () => {
  await open(<CardioScreen />, {
    "/encounters/x1": {
      lock,
      patient: { id: "p1", first_name: "Test" },
      encounter: { cardio: { presentation: "chest_pain", answers: {} } },
    },
    "/cardio/presentations": [{ id: "syncope", display_name: "Syncope", icon: "heart" }],
    "/cardio/schema/chest_pain": { sections: [] },
  });
  absent("cardio-analyze-ecg", "cardio-generate");
  await fireEvent.press(await screen.findByTestId("cardio-present-syncope"));
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 700))));
  expect(writes()).toEqual([]);
});

it("heart workup reopened before the last answer is stored: waits for it", async () => {
  const slow = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const presentations = ["chest_pain", "syncope"].map((id) => ({ id, display_name: id, icon: "heart" }));
  let cardio: unknown = { presentation: "chest_pain", answers: {} };
  mockApi.mockImplementation(async (path: string, opts?: { method?: string; body?: { cardio: unknown } }) => {
    if (path === "/cardio/presentations") return presentations;
    if (path !== "/encounters/x1") return path.startsWith("/cardio/schema") ? { sections: [] } : [];
    await slow(opts?.method ? 300 : 50);
    if (opts?.body) cardio = opts.body.cardio;
    return opts?.method ? { cardio } : { lock: null, patient: { id: "p1", first_name: "Test" }, encounter: { cardio } };
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const show = () =>
    render(
      <QueryClientProvider client={client}>
        <CardioScreen />
      </QueryClientProvider>,
    );
  await show();
  await fireEvent.press(await screen.findByTestId("cardio-present-syncope"));
  await screen.unmount();
  await act(async () => void (await slow(20)));
  mockApi.mockClear();
  await show();
  expect(screen.queryByTestId("cardio-present-syncope")).toBeNull();
  await screen.findByTestId("cardio-present-syncope", undefined, { timeout: 3000 });
  expect(cardio).toEqual({ presentation: "syncope", answers: {} });
  expect(mockApi).toHaveBeenCalledWith("/cardio/schema/syncope");
  expect(mockApi).not.toHaveBeenCalledWith("/cardio/schema/chest_pain"); // the answer from before the change
});

it("heart workup: an answer refused by the lock does not replace what an addendum stored since", async () => {
  const presentations = ["chest_pain", "syncope", "palpitations"].map((id) => ({
    id,
    display_name: id,
    icon: "heart",
  }));
  const stored = { lock: null as object | null, cardio: { presentation: "chest_pain", answers: {} } };
  let locked = true; // completed on another device, which this screen does not know yet
  mockApi.mockImplementation(
    async (path: string, opts?: { method?: string; body?: { cardio: typeof stored.cardio } }) => {
      if (path === "/cardio/presentations") return presentations;
      if (path !== "/encounters/x1") return path.startsWith("/cardio/schema") ? { sections: [] } : [];
      if (opts?.method && locked) throw Object.assign(new Error("Locked"), { status: 409 });
      if (opts?.body) stored.cardio = opts.body.cardio;
      return opts?.method
        ? { cardio: stored.cardio }
        : { lock: stored.lock, patient: { id: "p1", first_name: "Test" }, encounter: { cardio: stored.cardio } };
    },
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const show = () =>
    render(
      <QueryClientProvider client={client}>
        <CardioScreen />
      </QueryClientProvider>,
    );
  const wait = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 700))));
  const chosen = () =>
    presentations
      .map((p) => p.id)
      .filter((id) => screen.getByTestId(`cardio-present-${id}`).props.accessibilityState?.selected);
  await show();
  await fireEvent.press(await screen.findByTestId("cardio-present-syncope"));
  stored.lock = lock;
  await wait();
  expect(writes()).toHaveLength(1);
  await screen.findByTestId("unsaved-notice");

  locked = false;
  stored.lock = { ...lock, locked: false, addendum_id: "a1" };
  stored.cardio = { presentation: "palpitations", answers: {} }; // corrected under the addendum
  await act(async () => void (await client.refetchQueries({ queryKey: ["encounter", "x1"] })));
  await wait();
  for (const again of [false, true]) {
    if (again) {
      await screen.unmount();
      await show();
      await screen.findByTestId("cardio-present-syncope");
      await wait();
    }
    expect(writes()).toHaveLength(1);
    expect(stored.cardio.presentation).toBe("palpitations");
    expect(chosen()).toEqual(["palpitations"]);
  }
  forgetUnsaved();
});

it("ECG: no review buttons, and an unconfirmed AI read is not shown as the clinician's words", async () => {
  await open(<EcgReview />, {
    "/ecg/x1": { lock, patient_id: "p1", ai_interpretation: { rapid_read: "Sinus rhythm" } },
  });
  absent("ecg-confirm", "ecg-reject", "ecg-save-structured", "ecg-compare", "ecg-prefill", "unsaved-notice");
  const note = screen.getByTestId("ecg-clinician-note");
  expect(note.props.editable).toBe(false);
  expect(note.props.value).toBe("");
});

it("summary: no edit or regenerate, and neurology results are labelled as decision support", async () => {
  const structured = {
    complaints: [],
    free_text_complaints: [],
    vitals_not_recorded: [],
    neurology: {
      findings: "Right arm weakness",
      exam_steps_done: 0,
      support: {
        localisation: { levels: [{ level: "cerebrum", prob: 0.41 }], sub: null, low_confidence: true },
        logics: [],
        next_tests: [],
      },
    },
  };
  await open(<HistorySummary />, {
    "/clinical/encounters/x1": { encounter: { status: "completed" } },
    "/clinical/encounters/x1/history-summary": {
      latest: { version: 1, kind: "generated", hpi_deterministic: "HPI", structured },
    },
  });
  expect(await screen.findByText("Right arm weakness")).toBeTruthy();
  absent("summary-generate", "summary-save", "unsaved-notice");
  expect(screen.getByTestId("summary-edit").props.editable).toBe(false);
  expect(screen.getByText("Decision support, not a diagnosis")).toBeTruthy();
  expect(screen.getByText(/Localisation \(low confidence\): Cerebrum 41%/)).toBeTruthy();
});
