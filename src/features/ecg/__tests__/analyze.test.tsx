// Reading an ECG and writing the heart history take long. The result opens only when the doctor still waits for it.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";

import CardioScreen from "@/app/cardio/[id]";

const mockApi = jest.fn();
const mockShow = jest.fn();
const mockPush = jest.fn();
let mockFocused: boolean;
jest.mock("@/lib/api", () => ({
  ApiError: class extends Error {},
  apiFetch: (...args: unknown[]) => mockApi(...args),
}));
jest.mock("@/lib/upload", () => ({ uploadForm: async () => ({ id: "a1" }) }));
jest.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: async () => ({ canceled: false, assets: [{ uri: "file://ecg.jpg" }] }),
}));
jest.mock("@/components/toast", () => ({ useToast: () => ({ show: mockShow }) }));
jest.mock("@/components/Icon", () => ({ Icon: () => null }));
jest.mock("@react-native-community/slider", () => () => null);
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), canGoBack: () => true }),
  useNavigation: () => ({ isFocused: () => mockFocused }),
  useLocalSearchParams: () => ({ id: "c1" }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

let finish: (result: unknown) => void;
let fail: (error: unknown) => void;
let locked: boolean;

async function api(path: string, opts?: { method?: string }) {
  if (opts?.method === "POST")
    return new Promise((resolve, reject) => {
      finish = resolve;
      fail = reject;
    });
  if (path === "/encounters/c1")
    return {
      lock: { encounter_id: "e1", locked, status: locked ? "completed" : "in_progress", addendum_id: null },
      patient: { id: "p1", first_name: "Asha", last_name: "Rao" },
      encounter: { cardio: { presentation: "chest_pain", answers: {} } },
    };
  return path.startsWith("/cardio/schema") ? { sections: [] } : [];
}
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
async function start(button: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await render(
    <QueryClientProvider client={client}>
      <CardioScreen />
    </QueryClientProvider>,
  );
  await fireEvent.press(await screen.findByTestId(button));
  await settle();
}
const toast = () => mockShow.mock.calls.at(-1);

beforeEach(() => {
  mockFocused = true;
  locked = false;
  mockApi.mockReset().mockImplementation(api);
  mockShow.mockClear();
  mockPush.mockClear();
});

it.each([
  ["cardio-analyze-ecg", "/ecg/r1", /ECG of Asha Rao is ready/],
  ["cardio-generate", "/document/r1", /history of Asha Rao is ready/],
])("%s opens the result only while the doctor is still on the screen", async (button, path, ready) => {
  await start(button);
  await act(async () => finish({ id: "r1", encounter_id: "c1" }));
  await settle();
  expect(mockPush).toHaveBeenCalledWith(path);
  expect(mockShow).not.toHaveBeenCalled();
  await screen.unmount();
  mockPush.mockClear();

  await start(button);
  mockFocused = false;
  await act(async () => finish({ id: "r1", encounter_id: "c1" }));
  await settle();
  expect(mockPush).not.toHaveBeenCalled();
  expect(toast()).toEqual([expect.stringMatching(ready), "info"]);
});

it.each([true, false])(
  "says that the encounter was completed while the ECG was being read (still on the screen: %s)",
  async (here) => {
    await start("cardio-analyze-ecg");
    mockFocused = here;
    locked = true;
    await act(async () => finish({ id: "r1", encounter_id: null }));
    await settle();
    expect(mockPush).toHaveBeenCalledTimes(here ? 1 : 0);
    expect(toast()).toEqual([expect.stringMatching(/encounter was completed.*ECG is saved with Asha Rao/i), "info"]);
    expect(screen.getByTestId("lock-notice")).toBeTruthy();
  },
);

it.each([
  ["cardio-analyze-ecg", /ECG of Asha Rao: Could not reach the server/],
  ["cardio-generate", /history of Asha Rao: Could not reach the server/],
])("%s names the patient when it fails after the doctor left", async (button, text) => {
  await start(button);
  mockFocused = false;
  await act(async () => fail(new Error("Failed to fetch")));
  await settle();
  expect(toast()).toEqual([expect.stringMatching(text), "error"]);
});

const LOADED_LATER = [
  ["/cardio/presentations", "the presentations", [{ id: "chest_pain", icon: "heart", display_name: "Chest pain" }]],
  [
    "/cardio/schema/chest_pain",
    "the questions and red flags",
    {
      sections: [
        {
          name: "Pain",
          fields: [{ id: "tearing", label: "Tearing pain", type: "yes_no_unknown", priority: "HIGH_RISK" }],
        },
      ],
    },
  ],
  ["/ecg?patient_id=p1", "the earlier ECGs", [{ id: "r1", ai_interpretation: { rapid_read: "Sinus rhythm" } }]],
] as const;
const SHOWN = ["cardio-present-chest_pain", "cardio-red-flags", "ecg-item-r1"];

it.each(LOADED_LATER.map(([path, what], i) => [what, path, SHOWN[i]]))(
  "says that %s could not be loaded, and loads them with Try again",
  async (what, path, shown) => {
    let down = true;
    mockApi.mockImplementation(async (asked: string, opts?: { method?: string }) => {
      if (asked === "/encounters/c1" && !opts?.method)
        return {
          lock: null,
          patient: { id: "p1", first_name: "Asha", last_name: "Rao" },
          encounter: { cardio: { presentation: "chest_pain", answers: { tearing: "Yes" } } },
        };
      if (asked === path && down) throw new Error("Failed to fetch");
      return LOADED_LATER.find(([p]) => p === asked)?.[2] ?? [];
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    await render(
      <QueryClientProvider client={client}>
        <CardioScreen />
      </QueryClientProvider>,
    );
    expect(await screen.findByText(`Could not load ${what}`)).toBeTruthy();
    expect(screen.getAllByTestId("load-error")).toHaveLength(1);
    expect(screen.queryByTestId(shown)).toBeNull();
    down = false;
    await fireEvent.press(screen.getByTestId("load-error-retry"));
    expect(await screen.findByTestId(shown)).toBeTruthy();
    expect(screen.queryByTestId("load-error")).toBeNull();
  },
);

it("does not show an old empty ECG list as none when it could not be read again", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  client.setQueryData(["ecg", "p1"], [], { updatedAt: 1 });
  mockApi.mockImplementation(async (path: string) => {
    if (path.startsWith("/ecg?")) throw new Error("Failed to fetch");
    return api(path);
  });
  await render(
    <QueryClientProvider client={client}>
      <CardioScreen />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("Could not load the earlier ECGs")).toBeTruthy();
});

it.each(["cardio-analyze-ecg", "cardio-generate"])("%s says nothing after the session ended", async (button) => {
  await start(button);
  mockFocused = false;
  mockShow.mockClear();
  await act(async () => fail(Object.assign(new Error("Your session ended."), { status: 401 })));
  await settle();
  expect(mockShow).not.toHaveBeenCalled(); // the sign-in page must not show a patient's name
});
