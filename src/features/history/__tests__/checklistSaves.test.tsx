// Checklist answers and the server: an answer that is not stored yet is never replaced, dropped or called saved.
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";

import Checklist from "@/app/history/[id]/checklist";
import { forgetUnsaved, saveSections } from "@/features/history/saves";

const mockApi = jest.fn();
const mockShow = jest.fn();
jest.mock("@/lib/api", () => ({
  ApiError: class extends Error {},
  apiFetch: (...args: unknown[]) => mockApi(...args),
}));
jest.mock("@/components/toast", () => ({ useToast: () => ({ show: mockShow }) }));
jest.mock("@/components/Icon", () => ({ Icon: () => null }));
jest.mock("@react-native-community/slider", () => () => null);
jest.mock("expo-router", () => ({
  useRouter: () => ({ back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => ({ id: "e1", template: "t1" }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

type Answer = { state: string; value?: unknown; notes?: string | null; revision: number };
type Put = Omit<Answer, "revision"> & { expected_revision: number };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const item = (id: string, response_type = "text") => ({ id, key: id, text: `Q ${id}`, response_type, options: [] });
const template = {
  key: "k",
  version: 1,
  sections: [
    { id: "s1", title: "S1", items: [item("a"), item("d", "duration")] },
    { id: "s2", title: "S2", items: [item("b"), { ...item("c"), show_if: { item_id: "a", states: ["positive"] } }] },
  ],
};

let answers: Record<string, Answer>;
let puts: Put[];
let online: boolean;
let loseReply: boolean;
let status: string;
let latency: { read: number; write: number };
let client: QueryClient;

/** Behaves like medios-api: it reads or stores when the request arrives, and the reply takes as long again. */
async function api(path: string, opts?: { method?: string; body?: Put }) {
  const ms = opts?.method ? latency.write : latency.read;
  await sleep(ms / 2);
  const reply = (() => {
    if (!online) return new Error("Failed to fetch");
    if (!opts?.body)
      return { status, checklists: [{ template_id: "t1", complaint: "Pain", responses: answers, template }] };
    const id = path.split("/").pop()!;
    const { expected_revision, ...answer } = opts.body;
    puts.push(opts.body);
    const revision = answers[id]?.revision ?? 0;
    if (status === "completed") return Object.assign(new Error("Encounter is completed."), { status: 409 });
    if (expected_revision !== revision) return Object.assign(new Error("Changed elsewhere"), { status: 409 });
    answers[id] = { ...answer, revision: revision + 1 };
    return loseReply ? new Error("Failed to fetch") : answers[id];
  })();
  const sent = reply instanceof Error ? reply : JSON.parse(JSON.stringify(reply));
  await sleep(ms / 2);
  if (sent instanceof Error) throw sent;
  return sent;
}

const wait = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
const press = (id: string) => fireEvent.press(screen.getByTestId(id));
const type = (id: string, text: string) => fireEvent.changeText(screen.getByTestId(id), text);
const selected = (id: string) => screen.getByTestId(id).props.accessibilityState?.selected;
const refetch = () => act(async () => void client.refetchQueries());
async function open() {
  const view = await render(
    <QueryClientProvider client={client}>
      <Checklist />
    </QueryClientProvider>,
  );
  await wait(3000);
  return view;
}

beforeEach(() => {
  jest.useFakeTimers();
  answers = { a: { state: "negative", value: null, notes: null, revision: 1 } };
  puts = [];
  online = true;
  loseReply = false;
  status = "in_progress";
  latency = { read: 100, write: 100 };
  mockShow.mockClear();
  mockApi.mockReset().mockImplementation(api);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(async () => {
  onlineManager.setOnline(true);
  await jest.runAllTimersAsync();
  client.clear();
  forgetUnsaved();
  jest.useRealTimers();
});

it("a read that started before the Yes does not turn the next save back into No", async () => {
  await open();
  latency = { read: 1000, write: 600 };
  await refetch();
  await wait(550); // the old No is on its way back
  await press("q-a-positive");
  await wait(3000);
  await press("q-a-add-note");
  await type("q-a-notes", "since morning");
  await fireEvent(screen.getByTestId("q-a-notes"), "blur");
  await wait(3000);
  expect(answers.a).toMatchObject({ state: "positive", notes: "since morning", revision: 3 });
});

it("a Yes that failed offline survives the reconnect, and the retry sends the Yes", async () => {
  await open();
  online = false;
  await press("q-a-positive");
  await wait(3000);
  expect(mockShow).toHaveBeenCalledWith(expect.stringMatching(/“Q a” is not saved/), "error");
  online = true;
  await refetch();
  await wait(3000);
  expect(screen.getByTestId("save-status-error")).toBeTruthy();
  await press("save-status-error");
  await wait(3000);
  expect(answers.a.state).toBe("positive");
  expect(screen.getByTestId("save-status-saved")).toBeTruthy();
});

it("an answer changed after a lost reply goes on top of our own save", async () => {
  await open();
  loseReply = true;
  await press("q-a-positive");
  await wait(3000);
  loseReply = false;
  await press("q-a-unknown");
  await wait(3000);
  expect(answers.a).toMatchObject({ state: "unknown", revision: 3 });
  expect(screen.getByTestId("save-status-saved")).toBeTruthy();
});

it("says what was saved elsewhere, and overwrites it only when the doctor taps", async () => {
  await open();
  answers.a = { state: "positive", value: "tearing", notes: null, revision: 2 };
  await press("q-a-unknown");
  await wait(3000);
  expect(answers.a.value).toBe("tearing");
  expect(screen.getByText(/changed elsewhere to: Yes \/ present, tearing/)).toBeTruthy();
  await refetch();
  await wait(3000);
  expect(answers.a.value).toBe("tearing");
  await press("save-status-error");
  await wait(3000);
  expect(answers.a).toMatchObject({ state: "unknown", revision: 3 });
});

it("names the question when its save fails after the next section was opened, and marks the section", async () => {
  await open();
  await press("q-a-positive");
  await wait(500);
  online = false;
  await type("q-a-value", "tearing, radiates to back");
  await press("section-next");
  await wait(3000);
  expect(mockShow).toHaveBeenCalledWith(expect.stringMatching(/“Q a” is not saved/), "error");
  expect(screen.getByText(/S1 .*not saved/)).toBeTruthy();
});

it("an answer that failed while leaving stops the completion, and is stored once the connection is back", async () => {
  const view = await open();
  await press("q-a-positive");
  await wait(500);
  online = false;
  await type("q-a-value", "tearing");
  await view.unmount();
  await wait(3000);
  expect(mockShow).toHaveBeenCalledWith(expect.stringMatching(/“Q a” is not saved/), "error");
  let left = saveSections("e1");
  await wait(3000);
  expect((await left).map((x) => x.label)).toEqual(["Checklist question “Q a”"]);
  online = true;
  left = saveSections("e1");
  await wait(3000);
  expect(await left).toEqual([]);
  expect(answers.a.value).toBe("tearing");
});

it("an answer refused by the lock is shown again, as not saved, beside the stored one", async () => {
  const view = await open();
  status = "completed";
  await press("q-a-positive");
  await view.unmount();
  await wait(3000);
  status = "in_progress"; // an addendum was started
  await open();
  expect(answers.a.state).toBe("negative");
  expect(selected("q-a-positive")).toBe(true);
  expect(screen.getByText(/not saved earlier. Saved answer: No \/ absent/)).toBeTruthy();
});

it("a question that is hidden now is shown as long as its answer is not saved", async () => {
  answers.a = { state: "positive", value: null, notes: null, revision: 1 };
  await open();
  await press("section-next");
  answers.c = { state: "negative", value: null, notes: null, revision: 1 }; // elsewhere
  await press("q-c-positive");
  await wait(3000);
  await press("section-tab-0");
  await press("q-a-negative");
  await wait(3000);
  await press("section-tab-1");
  expect(screen.getByText(/changed elsewhere to: No/)).toBeTruthy();
  await press("save-status-error"); // keep mine
  await wait(3000);
  expect(answers.c).toMatchObject({ state: "positive", revision: 2 });
  expect(screen.queryByTestId("q-c-positive")).toBeNull();
  const left = saveSections("e1");
  await wait(3000);
  expect(await left).toEqual([]);
});

it("reopened while a save and an older read are still running, it shows the answer as saved", async () => {
  const view = await open();
  latency = { read: 4000, write: 1000 };
  await refetch(); // the doctor returned to the browser tab
  await wait(100);
  await press("q-a-positive");
  await press("q-a-unknown"); // waits for the first
  await view.unmount();
  await open();
  expect(screen.queryByText(/not saved earlier/)).toBeNull();
  await wait(9000);
  expect(answers.a).toMatchObject({ state: "unknown", revision: 3 });
  expect(selected("q-a-unknown")).toBe(true);
  expect(screen.queryByText(/not saved/)).toBeNull();
  const left = saveSections("e1");
  await wait(3000);
  expect(await left).toEqual([]);
});

it("opened from the copy at hand while offline, the form stays when the connection returns", async () => {
  answers.a = { state: "positive", value: null, notes: null, revision: 1 };
  const view = await open();
  onlineManager.setOnline(false);
  await refetch(); // waits for the connection
  await view.unmount();
  await open();
  await type("q-a-value", "since Mon");
  latency = { read: 60_000, write: 100 };
  await act(async () => onlineManager.setOnline(true));
  await wait(30_000);
  expect(screen.getByTestId("q-a-value").props.value).toBe("since Mon");
  expect(puts).toEqual([]); // the field was not left
  await wait(60_000);
  expect(screen.getByTestId("q-a-value").props.value).toBe("since Mon");
  await fireEvent(screen.getByTestId("q-a-value"), "blur");
  await wait(3000);
  expect(puts).toHaveLength(1);
  expect(answers.a).toMatchObject({ value: "since Mon", revision: 2 });
});

it("an answer that waits behind a slow save is not sent after the session ended, and nobody is told about it", async () => {
  const view = await open();
  latency = { read: 100, write: 4000 };
  await press("q-a-positive");
  await press("q-a-negative");
  await press("q-a-add-note");
  await type("q-a-notes", "typed by doctor A");
  forgetUnsaved(); // sign-out
  online = false;
  await view.unmount();
  await wait(9000);
  expect(puts).toEqual([]);
  expect(mockApi.mock.calls.filter(([, opts]) => opts)).toHaveLength(1);
  expect(mockShow).not.toHaveBeenCalled();
  expect(await saveSections("e1")).toEqual([]);
});

it("leaves the message to the sign-in page when a save finds the session ended", async () => {
  await open();
  mockApi.mockRejectedValue(Object.assign(new Error("Session expired"), { status: 401 }));
  await press("q-a-positive");
  await wait(3000);
  expect(mockShow).not.toHaveBeenCalled();
});

it("says so when a duration cannot be read as a number", async () => {
  answers.d = { state: "positive", value: null, revision: 1 };
  await open();
  await type("q-d-duration-amount", "3 days");
  await press("section-next");
  await wait(2000);
  expect(mockShow).toHaveBeenCalledWith(expect.stringMatching(/“3 days” is not saved/), "error");
});

it("a checklist that cannot be read is an error with a retry, not a missing checklist", async () => {
  online = false;
  await open();
  expect(screen.queryByText(/not found/)).toBeNull();
  online = true;
  await press("load-error-retry");
  await wait(3000);
  expect(screen.getByTestId("q-a-positive")).toBeTruthy();
});
