// Examination, vitals, background history and the history summary: what the doctor is told about typed text that is not
// saved, about a save without a clear answer, and about the age of the summary.
import type { ComponentType } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";

import Background from "@/app/history/[id]/background";
import Exam from "@/app/history/[id]/exam";
import Summary from "@/app/history/[id]/summary";
import Vitals from "@/app/history/[id]/vitals";
import { formatDateTime } from "@/features/encounters/format";
import { forgetUnsaved } from "@/features/history/saves";
import { ApiError } from "@/lib/api";

const mockApi = jest.fn();
const mockShow = jest.fn();
const mockAsk = jest.fn(); // what the real guard was last given
jest.mock("@/lib/api", () => {
  class ApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  return { ApiError, apiFetch: (...args: unknown[]) => mockApi(...args) };
});
jest.mock("@/components/AskBeforeLeaving", () => ({
  AskBeforeLeaving: (props: object) => {
    mockAsk(props);
    return null;
  },
}));
jest.mock("@/components/toast", () => ({ useToast: () => ({ show: mockShow }) }));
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
const LATENCY = 400;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let status: string;
/** The answer of each GET, read when the request arrives. */
let reads: Record<string, unknown>;
/** Stores a POST and gives its answer; an error is thrown. */
let write: (body: any) => unknown;
let client: QueryClient;

const wait = (ms = 2000) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
async function open(Screen: ComponentType) {
  const view = await render(
    <QueryClientProvider client={client}>
      <Screen />
    </QueryClientProvider>,
  );
  await wait();
  return view;
}
const type = (id: string, text: string) => fireEvent.changeText(screen.getByTestId(id), text);
const press = (id: string) => fireEvent.press(screen.getByTestId(id));
const posts = () => mockApi.mock.calls.filter(([, opts]) => opts?.method === "POST").map(([, opts]) => opts.body);
const question = () => mockAsk.mock.calls.at(-1)?.[0];
const asks = () => question()?.when;
const lockElsewhere = async () => {
  status = "completed";
  await act(async () => void client.refetchQueries());
  await wait();
};

beforeEach(() => {
  jest.useFakeTimers();
  status = "in_progress";
  reads = {};
  write = () => ({});
  [mockShow, mockAsk].forEach((m) => m.mockClear());
  mockApi.mockReset().mockImplementation(async (path: string, opts?: { method?: string; body?: object }) => {
    await sleep(LATENCY / 2);
    const answer = opts?.method ? write(opts.body) : path === BASE ? { encounter: { status } } : reads[path];
    await sleep(LATENCY / 2);
    if (answer instanceof Error) throw answer;
    return JSON.parse(JSON.stringify(answer));
  });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
});
afterEach(() => {
  client.clear();
  jest.useRealTimers();
});

type Section = {
  Screen: ComponentType;
  list: string;
  field: string;
  text: string;
  changed: string;
  save: string;
  /** Puts what was sent in the list, as medios-api does. */
  store: (body: any) => void;
  /** A list row that was stored. */
  row: string;
};
const SECTIONS: [string, Section][] = [
  [
    "examination",
    {
      Screen: Exam,
      list: `${BASE}/findings`,
      field: "exam-text",
      text: "Chest clear",
      changed: "Chest clear, no wheeze",
      save: "exam-save",
      store: ({ system, text }) =>
        (reads[`${BASE}/findings`] = { findings: [{ id: "1", key: system, detail: text, status: "active" }] }),
      row: "exam-row-1",
    },
  ],
  [
    "vital signs",
    {
      Screen: Vitals,
      list: `${BASE}/vitals`,
      field: "vital-hr",
      text: "88",
      changed: "90",
      save: "vitals-save",
      store: ({ vitals }) => (reads[`${BASE}/vitals`] = { vitals: [{ id: "1", ...vitals[0], status: "active" }] }),
      row: "vital-row-1",
    },
  ],
  [
    "background history",
    {
      Screen: Background,
      list: `${BASE}/additional-history`,
      field: "bg-text",
      text: "Asthma",
      changed: "Asthma since 2010",
      save: "bg-save",
      store: (body) => (reads[`${BASE}/additional-history`] = { entries: [{ id: "1", ...body, status: "active" }] }),
      row: "bg-entry-1",
    },
  ],
];

describe.each(SECTIONS)("%s", (_, s) => {
  beforeEach(async () => {
    reads[s.list] = { findings: [], vitals: [], entries: [] };
    await open(s.Screen);
  });

  it("asks before leaving while typed text is not saved, and not once it is", async () => {
    expect(asks()).toBe(false);
    await type(s.field, s.text);
    expect(asks()).toBe(true);
    await press(s.save);
    await wait();
    expect(asks()).toBe(false);
  });

  it("does not ask in a locked encounter", async () => {
    await type(s.field, s.text);
    await lockElsewhere();
    expect(screen.getByTestId("lock-notice")).toBeTruthy();
    expect(asks()).toBe(false);
  });

  it.each([
    ["the connection was lost", () => new TypeError("Failed to fetch")],
    ["the time limit was reached", () => new ApiError("The server took too long to respond. Please try again.", 0)],
  ])("stored, but %s: shows the stored entry and does not say to try again", async (__, failure) => {
    write = (body) => {
      s.store(body);
      return failure();
    };
    await type(s.field, s.text);
    await press(s.save);
    await wait();
    expect(screen.getByTestId(s.row)).toBeTruthy();
    expect(mockShow).toHaveBeenCalledTimes(1);
    expect(mockShow).toHaveBeenCalledWith(expect.stringMatching(/may already be saved.*check the list/i), "error");
    expect(screen.queryByText(/try again/i)).toBeNull();
    expect(screen.getByTestId(s.field).props.value).toBe(s.text);
  });

  it("stored, but no clear answer: the question before leaving does not say that it is not saved", async () => {
    write = (body) => {
      s.store(body);
      return new TypeError("Failed to fetch");
    };
    await type(s.field, s.text);
    expect(question()).toMatchObject({ when: true, text: expect.stringMatching(/is not saved/) });
    await press(s.save);
    await wait();
    const unclear = { when: true, unclear: true, text: expect.stringMatching(/not clear whether.*Check the list/) };
    expect(question()).toMatchObject(unclear);
    await type(s.field, s.changed);
    expect(question()).toMatchObject({ when: true, unclear: false, text: expect.stringMatching(/is not saved/) });

    await type(s.field, s.text);
    expect(question()).toMatchObject(unclear);
    write = () => ({});
    await press(s.save);
    await wait();
    expect(asks()).toBe(false);
    await type(s.field, s.text); // a new entry with the same words
    expect(question()).toMatchObject({ when: true, unclear: false });
  });

  it.each([
    ["an answer to the earlier session", () => new ApiError("Your session ended. Please sign in again.", 401)],
    ["a lost connection", () => new TypeError("Failed to fetch")],
  ])("%s after the session ended: says nothing to the next doctor", async (__, failure) => {
    write = failure;
    await type(s.field, s.text);
    await press(s.save);
    await act(async () => forgetUnsaved()); // as signing out does
    await screen.unmount();
    await wait();
    expect(posts()).toHaveLength(1);
    expect(mockShow).not.toHaveBeenCalled();
  });

  it("refused by the server after the screen was left: says so", async () => {
    write = () => new ApiError("Value out of range", 422);
    await type(s.field, s.text);
    await press(s.save);
    await screen.unmount();
    await wait();
    expect(mockShow).toHaveBeenCalledWith(expect.stringMatching(/Value out of range/), "error");
  });
});

it.each([
  ["examination", Exam, "findings", "exam-text", "exam-save", "exam-sys-respiratory"],
  ["background history", Background, "additional-history", "bg-text", "bg-save", "domain-past_surgical"],
])("%s: the same words in another part were never sent, so they are not saved", async (...row) => {
  const [, Screen, list, field, save, other] = row;
  reads[`${BASE}/${list}`] = {};
  write = () => new TypeError("Failed to fetch");
  await open(Screen);
  await type(field, "Normal");
  await press(save);
  await wait();
  expect(question()).toMatchObject({ when: true, unclear: true });
  await press(other);
  expect(question()).toMatchObject({ when: true, unclear: false, text: expect.stringMatching(/is not saved/) });
});

it("vital signs: a value that is not a number is only corrected in the form", async () => {
  reads[`${BASE}/vitals`] = { vitals: [] };
  await open(Vitals);
  await type("vital-hr", "8o");
  await press("vitals-save");
  await wait();
  expect(screen.getByTestId("vitals-error")).toHaveTextContent("Heart rate: enter a valid number");
  expect(mockShow).not.toHaveBeenCalled();
  expect(posts()).toEqual([]);
});

it("vital signs: with a measurement added after a save without a clear answer, the first one may still be stored", async () => {
  reads[`${BASE}/vitals`] = { vitals: [] };
  write = () => new TypeError("Failed to fetch");
  await open(Vitals);
  await type("vital-hr", "88");
  await press("vitals-save");
  await wait();
  await type("vital-rr", "16");
  expect(question()).toMatchObject({ when: true, unclear: true });
});

it("background history: Confirm waits until the list was read again after a failure", async () => {
  const patient_record = { allergies: [{ ref: "allergy:Penicillin", text: "Penicillin" }] };
  const list = `${BASE}/additional-history`;
  let stored: object = {};
  reads[list] = { entries: [], patient_record };
  write = (body) => {
    stored = { entries: [{ id: "1", ...body, status: "active" }], patient_record };
    reads[list] = new ApiError("Server error", 500);
    return {};
  };
  await open(Background);
  await press("domain-allergies");
  const confirm = "confirm-allergy:Penicillin";
  await press(confirm);
  await wait();
  expect(screen.getByTestId("load-error")).toBeTruthy();
  await press(confirm);
  await wait();
  expect(posts()).toHaveLength(1);

  reads[list] = stored;
  await press("load-error-retry");
  await wait();
  expect(screen.getByText("Confirmed this visit")).toBeTruthy();
});

it("background history: a second tap on Confirm does not store the item twice", async () => {
  const patient_record = { allergies: [{ ref: "allergy:Penicillin", text: "Penicillin" }] };
  reads[`${BASE}/additional-history`] = { entries: [], patient_record };
  write = (body) => {
    reads[`${BASE}/additional-history`] = { entries: [{ id: "1", ...body, status: "active" }], patient_record };
    return {};
  };
  await open(Background);
  await press("domain-allergies");
  const confirm = "confirm-allergy:Penicillin";
  await press(confirm);
  await wait(LATENCY / 2);
  await press(confirm); // still being saved
  await wait(LATENCY);
  await press(confirm); // saved, but the list has not been read again
  await wait();
  expect(posts()).toHaveLength(1);
  expect(screen.getByText("Confirmed this visit")).toBeTruthy();
});

describe("history summary", () => {
  const PATH = `${BASE}/history-summary`;
  const structured = { complaints: [], free_text_complaints: [], vitals_not_recorded: ["bp"] };
  const generated = { version: 1, kind: "generated", created_at: "2026-12-23T08:00:00+00:00" };
  const edited = { version: 2, kind: "clinician_edited", created_at: "2026-12-23T11:30:00+00:00" };
  const latest = (v: object, text: string) => ({ ...v, hpi_deterministic: text, structured });

  beforeEach(() => {
    reads[PATH] = { latest: latest(generated, "HPI"), versions: [generated] };
  });

  it("asks before leaving while an edit is not saved, and not once it is, even before the new version is read", async () => {
    write = ({ clinician_text }) => {
      reads[PATH] = { latest: latest(edited, clinician_text), versions: [edited, generated] };
      return {};
    };
    await open(Summary);
    expect(asks()).toBe(false);
    await type("summary-edit", "HPI, corrected");
    expect(asks()).toBe(true);
    await press("summary-save");
    await wait(LATENCY / 2);
    expect(asks()).toBe(true);
    await wait(LATENCY / 2 + 50);
    expect(mockShow).toHaveBeenCalledWith("Reviewed version saved", "success");
    expect(asks()).toBe(false);
    await wait();
    expect(asks()).toBe(false);
    await type("summary-edit", "HPI, corrected again");
    expect(asks()).toBe(true);
    await lockElsewhere();
    expect(asks()).toBe(false);
  });

  it("says when its lists were made, and that later entries are missing", async () => {
    await open(Summary);
    const age = () => screen.getByTestId("summary-age");
    expect(age()).toHaveTextContent(formatDateTime(generated.created_at), { exact: false });
    expect(age()).toHaveTextContent(/Entries made after that are not included. Regenerate to add them/);

    // An edit changes the text and keeps the lists.
    reads[PATH] = { latest: latest(edited, "HPI"), versions: [edited, generated] };
    await lockElsewhere();
    expect(age()).toHaveTextContent(formatDateTime(generated.created_at), { exact: false });
    expect(age()).not.toHaveTextContent(/Regenerate/);
  });
});
