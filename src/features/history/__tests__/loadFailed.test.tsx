// A section that could not be loaded must not say that nothing is recorded: background history, examination, vitals
// and the history summary.
import type { ComponentType } from "react";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import Background from "@/app/history/[id]/background";
import Exam from "@/app/history/[id]/exam";
import Summary from "@/app/history/[id]/summary";
import Vitals from "@/app/history/[id]/vitals";

const mockApi = jest.fn();
jest.mock("@/lib/api", () => ({
  ApiError: class extends Error {},
  apiFetch: (...args: unknown[]) => mockApi(...args),
}));
jest.mock("@/components/AskBeforeLeaving", () => ({ AskBeforeLeaving: () => null })); // needs a navigator
jest.mock("@/components/toast", () => ({ useToast: () => ({ show: jest.fn() }) }));
jest.mock("@/components/Icon", () => ({ Icon: () => null }));
jest.mock("@react-native-community/slider", () => () => null);
jest.mock("expo-router", () => ({
  useRouter: () => ({ back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => ({ id: "e1" }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const BASE = "/clinical/encounters/e1";
const structured = { complaints: [], free_text_complaints: [], vitals_not_recorded: [] };
type Case = { Screen: ComponentType; path: string; none: object; some: object; empty: RegExp; recorded: string };
const CASES: [string, Case][] = [
  [
    "background history",
    {
      Screen: Background,
      path: `${BASE}/additional-history`,
      none: { entries: [], patient_record: {} },
      some: { entries: [{ id: "1", domain: "past_medical", state: "positive", text: "Asthma", status: "active" }] },
      empty: /Nothing recorded/,
      recorded: "Asthma",
    },
  ],
  [
    "examination",
    {
      Screen: Exam,
      path: `${BASE}/findings`,
      none: { findings: [] },
      some: { findings: [{ id: "1", key: "respiratory", detail: "Wheeze", status: "active" }] },
      empty: /No examination findings/,
      recorded: "Wheeze",
    },
  ],
  [
    "vitals",
    {
      Screen: Vitals,
      path: `${BASE}/vitals`,
      none: { vitals: [] },
      some: { vitals: [{ id: "1", name: "hr", value: 88, unit: "bpm", source: "measured", status: "active" }] },
      empty: /No vitals recorded/,
      recorded: "Heart rate: 88 bpm",
    },
  ],
  [
    "history summary",
    {
      Screen: Summary,
      path: `${BASE}/history-summary`,
      none: { latest: null },
      some: { latest: { version: 1, kind: "generated", hpi_deterministic: "HPI", structured } },
      empty: /Generate a summary|Not generated/,
      recorded: "History of presenting illness",
    },
  ],
];

let client: QueryClient;
/** What the section's own read gives; an error is thrown. */
let answer: object | Error;
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
});
afterEach(() => {
  onlineManager.setOnline(true);
  client.clear();
});

function open({ Screen, path }: Case, first: object | Error) {
  answer = first;
  mockApi.mockReset().mockImplementation(async (asked: string) => {
    if (asked !== path) return { encounter: { status: "in_progress" } };
    if (answer instanceof Error) throw answer;
    return answer;
  });
  return render(
    <QueryClientProvider client={client}>
      <Screen />
    </QueryClientProvider>,
  );
}
const says = (text: string | RegExp) => screen.queryAllByText(text).length > 0;
const reads = (path: string) => mockApi.mock.calls.filter(([asked]) => asked === path).length;

describe.each(CASES)("%s", (_, c) => {
  it("says that nothing is recorded when that is what the server says", async () => {
    await open(c, c.none);
    await waitFor(() => expect(says(c.empty)).toBe(true));
    expect(screen.queryByTestId("load-error")).toBeNull();
  });

  it("the server answers with an error: says so, and Try again loads it", async () => {
    await open(c, new Error("boom"));
    await screen.findByTestId("load-error");
    expect(says(c.empty)).toBe(false);
    answer = c.some;
    await fireEvent.press(screen.getByTestId("load-error-retry"));
    await waitFor(() => expect(says(c.recorded)).toBe(true));
    expect(screen.queryByTestId("load-error")).toBeNull();
  });

  it("offline: says that it could not be loaded, and loads it once the connection is back", async () => {
    onlineManager.setOnline(false);
    await open(c, c.some);
    await screen.findByTestId("load-error");
    expect(says(c.empty)).toBe(false);
    expect(reads(c.path)).toBe(0);
    await act(async () => onlineManager.setOnline(true));
    await waitFor(() => expect(says(c.recorded)).toBe(true));
  });

  it("a later read fails: no longer says that nothing is recorded", async () => {
    await open(c, c.none);
    await waitFor(() => expect(says(c.empty)).toBe(true));
    answer = new Error("boom");
    await act(async () => void (await client.refetchQueries()));
    await waitFor(() => expect(says(c.empty)).toBe(false));
    expect(screen.getByTestId("load-error")).toBeTruthy();
  });

  it("a later read fails: keeps what was read before on screen", async () => {
    await open(c, c.some);
    await waitFor(() => expect(says(c.recorded)).toBe(true));
    answer = new Error("boom");
    await act(async () => void (await client.refetchQueries()));
    await screen.findByTestId("load-error");
    expect(says(c.recorded)).toBe(true);
  });
});
