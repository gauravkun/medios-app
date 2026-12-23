// The Pulse & BP form: whatever the doctor enters is stored, or the screen says that it is not.
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";

import PulseBp from "@/app/history/[id]/pulse-bp";
import { forgetUnsaved, saveSections } from "@/features/history/saves";

const mockApi = jest.fn();
const mockShow = jest.fn();
jest.mock("@/lib/api", () => ({
  ApiError: class extends Error {},
  apiFetch: (...args: unknown[]) => mockApi(...args),
}));
jest.mock("@/components/toast", () => ({ useToast: () => ({ show: mockShow }) }));
jest.mock("@/components/Icon", () => ({ Icon: () => null }));
jest.mock("@/features/pulse-bp/exportPdf", () => ({ exportNotePdf: jest.fn() }));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn() }));
jest.mock("expo-router", () => ({
  useRouter: () => ({ back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => ({ id: "e1" }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

type Row = { revision: number; data: Record<string, unknown>; note_text: string | null; generated_note: string };
const field = (key: string) => ({ key, label: key, type: "number", unit: "" });
const spec = {
  sections: [{ id: "radial", title: "Radial", fields: ["rate", "sbp", "dbp"].map(field) }],
  education: {},
  reference_ranges: {},
  viva: [],
};
const failure = (message: string, status?: number) => Object.assign(new Error(message), { status });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let rows: Row[];
let puts: { data: Row["data"]; note_text: string | null; expected_revision: number }[];
let latency: number;
let readFails: boolean;
let loseAnswer: boolean;
let status: string;
let client: QueryClient;

const store = (data: Row["data"], note_text: string | null = null) => {
  rows.push({ revision: rows.length + 1, data, note_text, generated_note: `Generated ${JSON.stringify(data)}` });
  return rows[rows.length - 1];
};
/** Behaves like medios-api: it stores when the request arrives, and the answer takes as long again. */
async function api(path: string, opts?: { method?: string; body?: any }) {
  if (path === "/clinical/pulse-bp/spec") return spec;
  await sleep(latency / 2);
  const answer = (() => {
    if (path.endsWith("/preview")) return { calculations: {}, generated_note: "Generated" };
    if (!path.endsWith("/pulse-bp")) return { encounter: { status }, patient: { age: 50 } };
    if (!opts?.method) return readFails ? failure("Request failed (500)", 500) : { record: rows.at(-1) ?? null };
    puts.push(opts.body);
    if (status === "down") return failure("Failed to fetch");
    if (status === "completed") return failure("Encounter is completed; start an addendum", 409);
    if (opts.body.expected_revision !== rows.length) return failure("Examination changed elsewhere", 409);
    const filled = Object.entries(opts.body.data as object).filter(([, v]) => v != null);
    const saved = store(Object.fromEntries(filled), opts.body.note_text);
    return loseAnswer ? failure("Failed to fetch") : saved;
  })();
  await sleep(latency / 2);
  if (answer instanceof Error) throw answer;
  return JSON.parse(JSON.stringify(answer));
}

const wait = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
const mount = () =>
  render(
    <QueryClientProvider client={client}>
      <PulseBp />
    </QueryClientProvider>,
  );
async function open() {
  const view = await mount();
  await wait(5000);
  return view;
}
const input = (key: string) => screen.getByTestId(`pbp-${key}`);
const type = (key: string, value: string) => fireEvent.changeText(input(key), value);
/** The sections that would stop the encounter from being completed. */
async function notSaved() {
  let left: string[] = [];
  void saveSections("e1").then((sections) => (left = sections.map((x) => x.label)));
  await wait(3000);
  return left;
}
const errors = () => mockShow.mock.calls.filter(([, kind]) => kind === "error");

beforeEach(() => {
  jest.useFakeTimers();
  rows = [];
  puts = [];
  latency = 50;
  readFails = loseAnswer = false;
  status = "in_progress";
  mockShow.mockClear();
  mockApi.mockReset().mockImplementation(api);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  onlineManager.setOnline(true);
  client.clear();
  forgetUnsaved();
  jest.useRealTimers();
});

it("stores both of two edits that follow each other faster than the connection answers", async () => {
  latency = 1500;
  await open();
  await type("rate", "80");
  await wait(900);
  await type("sbp", "210");
  await wait(9000);
  expect(rows.at(-1)?.data).toEqual({ rate: 80, sbp: 210 });
  expect(puts.map((p) => p.expected_revision)).toEqual([0, 1]);
  expect(screen.getByTestId("save-status-saved")).toBeTruthy();
  expect(errors()).toEqual([]);
});

it("stores the last change after leaving, and shows it when the screen is reopened at once", async () => {
  latency = 600;
  const view = await open();
  await type("rate", "80");
  await wait(200);
  await view.unmount();
  await wait(100);
  await mount();
  await wait(50);
  expect(screen.queryByTestId("pbp-rate")).toBeNull(); // still loading: a blank form would be wrong
  await wait(5000);
  expect(input("rate").props.value).toBe("80");
  await type("sbp", "210");
  await wait(3000);
  expect(rows.at(-1)?.data).toEqual({ rate: 80, sbp: 210 });
  expect(errors()).toEqual([]);
});

describe("changed elsewhere", () => {
  beforeEach(async () => {
    store({ rate: 70 });
    await open();
    store({ rate: 66, dbp: 90 });
    await type("sbp", "210");
    await wait(3000);
  });

  it("keeps what was typed, overwrites nothing, and stores it once the doctor keeps their version", async () => {
    expect(screen.getByTestId("pbp-conflict")).toBeTruthy();
    expect(screen.getByText(/"dbp":90/)).toBeTruthy(); // the saved version can be compared
    expect(input("sbp").props.value).toBe("210");
    expect(rows).toHaveLength(2);
    expect(screen.getByTestId("save-status-error")).toBeTruthy();

    await type("dbp", "120");
    await wait(3000);
    expect(rows).toHaveLength(2);
    await fireEvent.press(screen.getByTestId("pbp-keep-mine"));
    await wait(3000);
    expect(rows.at(-1)?.data).toEqual({ rate: 70, sbp: 210, dbp: 120 });
    expect(screen.queryByTestId("pbp-conflict")).toBeNull();
    expect(screen.getByTestId("save-status-saved")).toBeTruthy();
    await type("rate", "72");
    await wait(3000);
    expect(rows.at(-1)?.data).toEqual({ rate: 72, sbp: 210, dbp: 120 });
  });

  it("shows the saved version when the doctor chooses it, and does not send the other one later", async () => {
    await fireEvent.press(screen.getByTestId("pbp-load-saved"));
    await wait(3000);
    expect(input("rate").props.value).toBe("66");
    expect(input("dbp").props.value).toBe("90");
    expect(input("sbp").props.value).toBe("");
    await screen.unmount();
    await wait(3000);
    expect(rows).toHaveLength(2);
    expect(await notSaved()).toEqual([]);
  });

  it("keeps everything typed until the doctor chooses, however often the screen is left", async () => {
    await type("dbp", "120");
    for (let visit = 0; visit < 2; visit++) {
      await screen.unmount();
      await wait(3000);
      expect(await notSaved()).toEqual(["Pulse & BP"]);
      await open();
      expect([input("sbp").props.value, input("dbp").props.value]).toEqual(["210", "120"]);
      expect(screen.getByTestId("pbp-conflict")).toBeTruthy();
      expect(screen.getByTestId("save-status-error")).toBeTruthy();
      expect(await notSaved()).toEqual(["Pulse & BP"]);
    }
    expect(rows).toHaveLength(2);
    await fireEvent.press(screen.getByTestId("pbp-keep-mine"));
    await wait(3000);
    expect(rows.at(-1)?.data).toEqual({ rate: 70, sbp: 210, dbp: 120 });
    expect(await notSaved()).toEqual([]);
  });
});

describe("reading again", () => {
  /** As when the doctor returns to the browser tab. */
  const readAgain = () => act(async () => void client.refetchQueries({ queryKey: ["pulse-bp", "e1"] }));

  it("shows the stored values after the connection dropped and the screen was reopened", async () => {
    const view = await open();
    await type("sbp", "210");
    await wait(3000);
    onlineManager.setOnline(false);
    await readAgain();
    await view.unmount();
    await open();
    expect(input("sbp").props.value).toBe("210");
    await act(async () => onlineManager.setOnline(true));
    await wait(3000);
    await type("rate", "80");
    await wait(3000);
    expect(screen.queryByTestId("pbp-conflict")).toBeNull();
    expect(rows.at(-1)?.data).toEqual({ rate: 80, sbp: 210 });
  });

  it("shows what was stored elsewhere when nothing here is unsaved", async () => {
    store({ rate: 70 });
    await open();
    store({ rate: 66 });
    await readAgain();
    await wait(3000);
    expect(input("rate").props.value).toBe("66");
    await type("sbp", "210");
    await wait(3000);
    expect(rows.at(-1)?.data).toEqual({ rate: 66, sbp: 210 });
  });

  it("does not replace what is typed: a change that waits, or text that is not a number yet", async () => {
    store({ rate: 70 });
    await open();
    await type("sbp", "110/70");
    store({ rate: 66 });
    await readAgain();
    await wait(3000);
    expect(input("sbp").props.value).toBe("110/70");
    await type("sbp", "110");
    await wait(3000);
    expect(screen.getByTestId("pbp-conflict")).toBeTruthy();
    expect(input("sbp").props.value).toBe("110");
  });
});

it("does not call its own save a conflict when only the answer was lost", async () => {
  await open();
  loseAnswer = true;
  await type("rate", "80");
  await wait(3000);
  expect(screen.getByTestId("save-status-error")).toBeTruthy();
  loseAnswer = false;
  await type("sbp", "210");
  await wait(3000);
  expect(screen.queryByTestId("pbp-conflict")).toBeNull();
  expect(rows.at(-1)?.data).toEqual({ rate: 80, sbp: 210 });
  expect(screen.getByTestId("save-status-saved")).toBeTruthy();
});

it("keeps the typed value on the screen, read-only, when the encounter was locked first", async () => {
  await open();
  status = "completed";
  await type("rate", "80");
  await wait(3000);
  expect(screen.getByTestId("lock-notice")).toBeTruthy();
  expect(input("rate").props).toMatchObject({ value: "80", editable: false });
  expect(screen.getByTestId("save-status-error")).toBeTruthy();
  expect(screen.queryByTestId("pbp-conflict")).toBeNull();
  expect(rows).toEqual([]);
});

it("asks which version to keep when the lock refused a value and the record was then changed in an addendum", async () => {
  await open();
  await type("rate", "80");
  status = "completed";
  await wait(3000);
  status = "in_progress"; // the addendum
  store({ rate: 95 });
  await act(async () => void client.invalidateQueries({ queryKey: ["clinical-encounter"] }));
  await wait(3000);
  await wait(3000); // the screen learns of the unlock at the end of the first wait, and then reads the record
  expect(screen.getByTestId("pbp-conflict")).toBeTruthy();
  expect(input("rate").props.value).toBe("80");
  expect(rows.at(-1)?.data).toEqual({ rate: 95 });
});

describe("refused by the lock, and the screen was left", () => {
  const lock = async (to: string) => {
    status = to;
    await act(async () => void client.invalidateQueries({ queryKey: ["clinical-encounter"] }));
    await wait(3000);
  };
  beforeEach(async () => {
    const view = await open();
    await type("sbp", "210");
    status = "completed";
    await wait(3000);
    expect(puts).toHaveLength(1);
    await view.unmount();
    await wait(3000);
  });

  it("shows the value in the locked section, and still has it under the addendum", async () => {
    const view = await open();
    expect(input("sbp").props).toMatchObject({ value: "", editable: false });
    expect(screen.getByTestId("unsaved-notice")).toHaveTextContent(/sbp: 210/);
    expect(await notSaved()).toEqual(["Pulse & BP"]);
    await view.unmount();
    await lock("in_progress");
    await open();
    expect(input("sbp").props.value).toBe("210");
    expect(await notSaved()).toEqual(["Pulse & BP"]);
  });

  it("nothing recorded before: stores it under the addendum only when the doctor says so", async () => {
    await lock("in_progress");
    await open();
    expect(input("sbp").props.value).toBe("210");
    expect(screen.getByTestId("save-status-error")).toBeTruthy();
    await type("dbp", "120");
    await wait(3000);
    expect(puts).toHaveLength(1);
    expect(rows).toEqual([]);
    await fireEvent.press(screen.getByTestId("pbp-keep-mine"));
    await wait(3000);
    expect(rows.map((r) => r.data)).toEqual([{ sbp: 210, dbp: 120 }]);
    expect(screen.queryByTestId("pbp-refused")).toBeNull();
    expect(screen.getByTestId("save-status-saved")).toBeTruthy();
    expect(await notSaved()).toEqual([]);

    await type("sbp", "200");
    await wait(3000);
    await lock("completed");
    expect(screen.getByTestId("lock-notice")).toBeTruthy();
    expect(screen.queryByTestId("unsaved-notice")).toBeNull(); // the refused 210 is history by now
  });

  it("nothing recorded before: the doctor can discard it", async () => {
    await lock("in_progress");
    await open();
    await fireEvent.press(screen.getByTestId("pbp-discard"));
    await wait(3000);
    expect(input("sbp").props.value).toBe("");
    expect(screen.queryByTestId("pbp-refused")).toBeNull();
    expect(puts).toHaveLength(1);
    expect(await notSaved()).toEqual([]);
  });

  it("does not bring the refused value back after the doctor chose and the encounter was locked once more", async () => {
    await lock("in_progress");
    await open();
    await fireEvent.press(screen.getByTestId("pbp-keep-mine"));
    await wait(3000);
    await type("sbp", "200");
    await wait(3000);
    await lock("completed");
    await lock("in_progress");
    await wait(3000);
    expect(input("sbp").props.value).toBe("200");
    expect(screen.queryByTestId("pbp-conflict")).toBeNull();
    expect(screen.getByTestId("save-status-saved")).toBeTruthy();
    await type("dbp", "120");
    await screen.unmount();
    await wait(3000);
    expect(rows.map((r) => r.data)).toEqual([{ sbp: 210 }, { sbp: 200 }, { sbp: 200, dbp: 120 }]);
    expect(await notSaved()).toEqual([]);
  });

  it("does not bring it back either when the doctor chose the saved version", async () => {
    store({ rate: 66 });
    await lock("in_progress");
    await open();
    await fireEvent.press(screen.getByTestId("pbp-load-saved"));
    await wait(3000);
    await lock("completed");
    await lock("in_progress");
    await wait(3000);
    expect([input("rate").props.value, input("sbp").props.value]).toEqual(["66", ""]);
    expect(screen.queryByTestId("pbp-conflict")).toBeNull();
  });

  it("asks again about a change that was refused after the doctor chose", async () => {
    await lock("in_progress");
    await open();
    await fireEvent.press(screen.getByTestId("pbp-keep-mine"));
    await wait(3000);
    status = "completed";
    await type("sbp", "200");
    await wait(3000);
    await lock("in_progress");
    await wait(3000);
    expect(input("sbp").props.value).toBe("200");
    expect(screen.getByTestId("pbp-conflict")).toBeTruthy();
    expect(await notSaved()).toEqual(["Pulse & BP"]);
  });

  it("still asks after a newer record was read while the section was locked", async () => {
    await open();
    store({ rate: 66 });
    await act(async () => void client.refetchQueries({ queryKey: ["pulse-bp", "e1"] }));
    await wait(3000);
    await lock("in_progress");
    await wait(3000);
    expect(input("sbp").props.value).toBe("210");
    expect(screen.getByTestId("pbp-conflict")).toBeTruthy();
  });

  it("keeps it, and what is typed while the record is still being read, when the addendum starts meanwhile", async () => {
    await open();
    latency = 2000;
    status = "in_progress";
    store({ rate: 95 });
    await act(async () => void client.invalidateQueries({ queryKey: ["clinical-encounter"] }));
    await wait(2500); // the unlock is known, the newest record is not
    await type("dbp", "120");
    await wait(5000);
    expect(screen.getByTestId("pbp-conflict")).toBeTruthy();
    expect([input("sbp").props.value, input("dbp").props.value]).toEqual(["210", "120"]);
    expect(rows).toHaveLength(1);
  });
});

describe("a note that the doctor changed, refused by the lock", () => {
  const reopenAfter = async (edit: () => Promise<unknown>) => {
    store({ rate: 70 }, "Regular pulse");
    const view = await open();
    await edit();
    status = "completed";
    await wait(3000);
    await view.unmount();
    await wait(3000);
    await open();
    expect(await notSaved()).toEqual(["Pulse & BP"]);
    return screen.getByTestId("unsaved-notice");
  };

  it("emptied: the locked section says so", async () => {
    expect(await reopenAfter(async () => type("note", ""))).toHaveTextContent(/Note: blank/);
  });

  it("generated again: the locked section says so", async () => {
    const notice = await reopenAfter(async () => fireEvent.press(screen.getByTestId("pbp-regenerate")));
    expect(notice).toHaveTextContent(/Note: the generated text/);
  });
});

it("stops naming a value that is stored, when only its answer was lost and the encounter was locked", async () => {
  const view = await open();
  loseAnswer = true;
  await type("sbp", "210");
  await wait(3000);
  status = "completed";
  await view.unmount();
  await wait(3000);
  expect(await notSaved()).toEqual(["Pulse & BP"]);
  await open();
  expect(input("sbp").props.value).toBe("210");
  expect(screen.queryByTestId("unsaved-notice")).toBeNull();
  expect(await notSaved()).toEqual([]);
});

it("keeps a value that could not be saved while leaving, and shows and stores it on the next visit", async () => {
  const view = await open();
  status = "down";
  await type("sbp", "210");
  await view.unmount();
  await wait(3000);
  expect(rows).toEqual([]);
  expect(await notSaved()).toEqual(["Pulse & BP"]);
  status = "in_progress";
  await open();
  expect(input("sbp").props.value).toBe("210");
  expect(rows.at(-1)?.data).toEqual({ sbp: 210 });
});

it("does not wipe a value, nor call it saved, when the text is not a number", async () => {
  store({ sbp: 110 });
  await open();
  await type("sbp", "110/70");
  await wait(3000);
  expect(screen.getByTestId("pbp-not-number-sbp")).toBeTruthy();
  expect(rows.at(-1)?.data).toEqual({ sbp: 110 });
  await type("sbp", "");
  await wait(3000);
  expect(rows.at(-1)?.data).toEqual({}); // blank still means "not examined"
});

it("shows an error with a retry instead of a blank form when the examination cannot be read", async () => {
  readFails = true;
  store({ rate: 70 });
  await open();
  expect(screen.queryByTestId("pbp-rate")).toBeNull();
  readFails = false;
  await fireEvent.press(screen.getByTestId("load-error-retry"));
  await wait(3000);
  expect(input("rate").props.value).toBe("70");
});

it("sends nothing when the form was only opened and read", async () => {
  store({ rate: 70 }, "My own note");
  const view = await open();
  await view.unmount();
  await wait(3000);
  expect(puts).toEqual([]);
});
