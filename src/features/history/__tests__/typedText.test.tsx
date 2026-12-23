// Typed findings are never cleared before they are stored: background history, vitals, examination, checklist
// and the history summary.
import type { ComponentType } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";

import Background from "@/app/history/[id]/background";
import Checklist from "@/app/history/[id]/checklist";
import Exam from "@/app/history/[id]/exam";
import Summary from "@/app/history/[id]/summary";
import Vitals from "@/app/history/[id]/vitals";
import { forgetUnsaved } from "@/features/history/saves";

const mockApi = jest.fn();
const mockShow = jest.fn();
jest.mock("@/lib/api", () => ({
  ApiError: class extends Error {},
  apiFetch: (...args: unknown[]) => mockApi(...args),
}));
jest.mock("@/components/AskBeforeLeaving", () => ({ AskBeforeLeaving: () => null })); // needs a navigator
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

const BASE = "/clinical/encounters/e1";
const LATENCY = 400;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
type Write = (path: string, body: any) => unknown;

let reads: Record<string, unknown>;
let write: Write;
let status: string;
let client: QueryClient;

const wait = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
async function open(Screen: ComponentType) {
  const view = await render(
    <QueryClientProvider client={client}>
      <Screen />
    </QueryClientProvider>,
  );
  await wait(2000);
  return view;
}
const input = (id: string) => screen.getByTestId(id);
const value = (id: string) => input(id).props.value;
const type = (id: string, text: string) => fireEvent.changeText(input(id), text);
const press = (id: string) => fireEvent.press(input(id));
const writes = () => mockApi.mock.calls.filter(([, opts]) => opts?.method).map(([path, opts]) => [path, opts.body]);

beforeEach(() => {
  jest.useFakeTimers();
  reads = {};
  write = () => ({});
  status = "in_progress";
  mockShow.mockClear();
  mockApi.mockReset().mockImplementation(async (path: string, opts?: { method?: string; body?: object }) => {
    await sleep(LATENCY / 2);
    const answer = opts?.method
      ? await write(path, opts.body)
      : path === BASE
        ? { encounter: { status } }
        : JSON.parse(JSON.stringify(reads[path]));
    await sleep(LATENCY / 2);
    return answer;
  });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(async () => {
  await jest.runAllTimersAsync(); // leaving a screen can save, and reading the record again waits for that
  client.clear();
  forgetUnsaved();
  jest.useRealTimers();
});

describe("background history", () => {
  beforeEach(async () => {
    reads[`${BASE}/additional-history`] = {
      entries: [],
      patient_record: { allergies: [{ ref: "a1", text: "Sulfa drugs" }] },
    };
    await open(Background);
    await press("domain-allergies");
  });

  it("keeps the typed allergy when an item from the patient record is confirmed", async () => {
    await type("bg-text", "Penicillin: rash");
    await press("confirm-a1");
    await wait(2000);
    expect(writes()).toHaveLength(1);
    expect(value("bg-text")).toBe("Penicillin: rash");
  });

  it("clears the typed entry once it is saved, but not what was typed meanwhile", async () => {
    await type("bg-text", "Penicillin: rash ");
    await press("bg-save");
    await wait(2000);
    expect(value("bg-text")).toBe("");

    await type("bg-text", "Latex");
    await press("bg-save");
    await type("bg-text", "Latex, and peanuts");
    await wait(2000);
    expect(value("bg-text")).toBe("Latex, and peanuts");
  });
});

it("examination: keeps the text typed while the finding before it was saved", async () => {
  reads[`${BASE}/findings`] = { findings: [] };
  await open(Exam);
  await type("exam-text", "Chest clear");
  await press("exam-save");
  await type("exam-text", "Chest clear. Murmur at apex");
  await wait(2000);
  expect(value("exam-text")).toBe("Chest clear. Murmur at apex");

  await press("exam-save");
  await wait(2000);
  expect(value("exam-text")).toBe("");
});

it("vitals: clears what was saved and keeps what was typed while it was saved", async () => {
  reads[`${BASE}/vitals`] = { vitals: [] };
  await open(Vitals);
  await type("vital-hr", "88");
  await type("vital-spo2", "9");
  await press("vitals-save");
  await type("vital-spo2", "97");
  await type("vital-rr", "18");
  await wait(2000);
  expect(writes()[0][1].vitals.map((v: { name: string }) => v.name)).toEqual(["hr", "spo2"]);
  expect([value("vital-hr"), value("vital-spo2"), value("vital-rr")]).toEqual(["", "97", "18"]);
});

describe("checklist", () => {
  type Answer = { state: string; value?: unknown; notes?: string | null; revision: number };
  let answers: Record<string, Answer>;
  const item = (id: string, response_type = "text") => ({ id, key: id, text: id, response_type, options: [] });
  const puts = () => writes().map(([, body]) => body);

  beforeEach(() => {
    answers = { a: { state: "positive", value: null, notes: null, revision: 1 } };
    const sections = [
      { id: "s1", title: "S1", items: [item("a"), item("d", "duration")] },
      { id: "s2", title: "S2", items: [item("b")] },
    ];
    const template = { key: "k", version: 1, sections };
    write = (path, { expected_revision, ...body }) => {
      const id = path.split("/").pop()!;
      const revision = answers[id]?.revision ?? 0;
      if (expected_revision !== revision) throw Object.assign(new Error("Changed elsewhere"), { status: 409 });
      return (answers[id] = { ...body, revision: revision + 1 });
    };
    Object.defineProperty(reads, `${BASE}/checklists`, {
      get: () => ({ status, checklists: [{ template_id: "t1", complaint: "Pain", responses: answers, template }] }),
    });
  });

  it("stores typed details and a typed note, in one save, when the doctor goes to the next section", async () => {
    answers.a.notes = "old";
    await open(Checklist);
    await type("q-a-value", "radiates to left arm ");
    await type("q-a-notes", "since morning");
    await press("section-next");
    await wait(2000);
    expect(puts()).toEqual([
      { state: "positive", value: "radiates to left arm", notes: "since morning", expected_revision: 1 },
    ]);
    await press("section-prev");
    expect([value("q-a-value"), value("q-a-notes")]).toEqual(["radiates to left arm", "since morning"]);
  });

  it("stores them when the doctor goes back, and shows them when the checklist is reopened at once", async () => {
    const view = await open(Checklist);
    await type("q-a-value", "radiates to left arm");
    await view.unmount();
    await open(Checklist);
    expect(answers.a.value).toBe("radiates to left arm");
    expect(value("q-a-value")).toBe("radiates to left arm");
  });

  it("stores a duration that was typed but not left", async () => {
    answers.d = { state: "positive", value: null, revision: 1 };
    await open(Checklist);
    await type("q-d-duration-amount", "3");
    await press("section-next");
    await wait(2000);
    expect(answers.d.value).toEqual({ amount: 3, unit: "days" });
  });

  it("saves once when the field is left before the section is", async () => {
    await open(Checklist);
    await type("q-a-value", "dull");
    await fireEvent(input("q-a-value"), "blur");
    await press("section-next");
    await wait(2000);
    expect(puts()).toHaveLength(1);
  });

  it("does not turn a newer No back into Yes, and keeps a note typed before it", async () => {
    answers.a.notes = "old";
    answers.d = { state: "positive", value: null, revision: 1 };
    await open(Checklist);
    await type("q-a-value", "dull");
    await type("q-a-notes", "patient unsure");
    await type("q-d-duration-amount", "3");
    await press("q-a-negative");
    await press("q-d-negative");
    await press("section-next");
    await wait(2000);
    expect(answers.a).toMatchObject({ state: "negative", value: null, notes: "patient unsure" });
    expect(answers.d).toMatchObject({ state: "negative", value: null });
  });

  it("keeps text typed while the Yes before it is still being saved", async () => {
    answers = {};
    await open(Checklist);
    await press("q-a-positive");
    await type("q-a-value", "du");
    await wait(2000);
    expect(value("q-a-value")).toBe("du");
  });

  it("does not overwrite an answer that was changed elsewhere, and says so", async () => {
    await open(Checklist);
    await type("q-a-value", "mine");
    answers.a = { state: "positive", value: "theirs", notes: null, revision: 2 };
    await act(async () => void client.refetchQueries());
    await wait(2000);
    await press("section-next");
    await wait(2000);
    expect(answers.a.value).toBe("theirs");
    expect(mockShow).toHaveBeenCalledWith(expect.stringMatching(/changed elsewhere.*not saved/i), "error");
  });

  it("sends nothing for a locked encounter, and says that the typed text is not saved", async () => {
    await open(Checklist);
    await type("q-a-value", "too late");
    status = "completed";
    await act(async () => void client.refetchQueries());
    await wait(2000);
    expect(value("q-a-value")).toBe("too late");
    await press("section-next");
    await wait(2000);
    expect(puts()).toEqual([]);
    expect(mockShow).toHaveBeenCalledWith(expect.stringMatching(/not saved/i), "error");
  });
});

it("summary: nothing can be typed while a new version, which replaces the text, is made or saved", async () => {
  const structured = { complaints: [], free_text_complaints: [], vitals_not_recorded: [] };
  const latest = (version: number) => ({
    version,
    kind: "generated",
    hpi_deterministic: `HPI v${version}`,
    structured,
  });
  const path = `${BASE}/history-summary`;
  let version = 1;
  reads[path] = { latest: latest(version) };
  write = () => {
    reads[path] = { latest: latest(++version) };
    return {};
  };
  await open(Summary);
  expect(input("summary-edit").props.editable).toBe(true);
  await press("summary-generate");
  await wait(LATENCY / 2);
  expect(input("summary-edit").props.editable).toBe(false);
  await wait(LATENCY); // generated, but the new text is still being read
  expect(value("summary-edit")).toBe("HPI v1");
  expect(input("summary-edit").props.editable).toBe(false);
  await wait(2000);
  expect(input("summary-edit").props).toMatchObject({ value: "HPI v2", editable: true });

  await type("summary-edit", "HPI v2, reviewed");
  await press("summary-save");
  await wait(LATENCY / 2);
  expect(input("summary-edit").props.editable).toBe(false);
});
