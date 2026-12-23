// The document screen: newer server text replaces untouched text, typing in progress is never replaced.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";

import DocumentEditor from "@/app/document/[id]";
import { forgetUnsaved, saveSections } from "@/features/history/saves";

const mockApi = jest.fn();
const mockPdf = jest.fn();
jest.mock("@/lib/api", () => ({
  ApiError: class extends Error {},
  apiFetch: (...args: unknown[]) => mockApi(...args),
  pdfLink: (id: string) => mockPdf(id),
}));
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({ id: "d1" }),
}));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn() }));
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const doc = (over: object = {}) => ({ id: "d1", title: "History", content: "first", lock: null, ...over });
const locked = { encounter_id: "e1", locked: true, status: "completed", addendum_id: null };
const patches = () => mockApi.mock.calls.filter(([, opts]) => opts?.method === "PATCH");
const editor = () => screen.getByTestId("document-editor-input");

let server: ReturnType<typeof doc>;
let client: QueryClient;

async function open(d: ReturnType<typeof doc>) {
  server = d;
  mockApi.mockImplementation(async (_path: string, opts?: { method?: string; body?: object }) => {
    if (opts?.method === "PATCH") server = { ...server, ...opts.body };
    return server;
  });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await render(
    <QueryClientProvider client={client}>
      <DocumentEditor />
    </QueryClientProvider>,
  );
  await screen.findByTestId("document-editor-input");
}
const serverChanges = (d: ReturnType<typeof doc>) =>
  act(async () => {
    server = d;
    await client.refetchQueries({ queryKey: ["document", "d1"] });
    await new Promise((resolve) => setTimeout(resolve, 0)); // react-query tells the screen on the next tick
  });

beforeEach(() => {
  mockApi.mockReset();
  mockPdf.mockReset().mockResolvedValue("https://api.test/pdf");
  forgetUnsaved();
});

it("shows a newer version from the server when nothing was typed", async () => {
  await open(doc());
  await serverChanges(doc({ content: "second" }));
  expect(editor().props.value).toBe("second");
});

it("keeps what the doctor is typing when a newer version arrives, then saves it", async () => {
  await open(doc());
  await fireEvent.changeText(editor(), "typed");
  await serverChanges(doc({ content: "second" }));
  expect(editor().props.value).toBe("typed");
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 900))));
  expect(patches()).toEqual([["/documents/d1", { method: "PATCH", body: { content: "typed" } }]]);
  expect(editor().props.value).toBe("typed");
});

it("sends nothing after the lock arrives, and tells the doctor the last change was not saved", async () => {
  await open(doc());
  await fireEvent.changeText(editor(), "too late");
  await serverChanges(doc({ lock: locked }));
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 900))));
  expect(patches()).toEqual([]);
  expect(editor().props.editable).toBe(false);
  expect(editor().props.value).toBe("too late");
  expect(screen.getByTestId("unsaved-notice")).toBeTruthy();
});

it("explains a document made from the prescription and lists its amendments", async () => {
  const amendments = [{ addendum_id: "a1", seq: 1, at: "2026-12-23T10:00:00+00:00", by_name: "Dr Test", version: 2 }];
  await open(doc({ read_only: true, amendments }));
  expect(editor().props.editable).toBe(false);
  expect(screen.getByText("Made from the prescription. Change the prescription to update it.")).toBeTruthy();
  expect(screen.getByText(/Addendum 1 · .* · Dr Test/)).toBeTruthy();
});

it("reopened before the last change is stored: waits for it instead of showing the text from before it", async () => {
  await open(doc());
  const slow = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  mockApi.mockImplementation(async (_path: string, opts?: { method?: string; body?: object }) => {
    await slow(opts?.method ? 300 : 50);
    if (opts?.method === "PATCH") server = { ...server, ...opts.body };
    return server;
  });
  await fireEvent.changeText(editor(), "first. Allergic to penicillin.");
  await screen.unmount();
  await act(async () => void (await slow(50)));
  await render(
    <QueryClientProvider client={client}>
      <DocumentEditor />
    </QueryClientProvider>,
  );
  expect(screen.queryByTestId("document-editor-input")).toBeNull();
  await screen.findByTestId("document-editor-input", undefined, { timeout: 3000 });
  expect(editor().props.value).toBe("first. Allergic to penicillin.");
  expect(screen.getByText("History")).toBeTruthy(); // the whole document, not only what the save returned
});

it("text refused by the lock never replaces what was written under the addendum", async () => {
  await open(doc({ content: "Warfarin 5 mg" }));
  await fireEvent.changeText(editor(), "Warfarin 3 mg");
  await serverChanges(doc({ content: "Warfarin 5 mg", lock: locked }));
  await serverChanges(doc({ content: "Warfarin 2 mg", lock: { ...locked, locked: false, status: "in_progress" } }));
  expect(editor().props.value).toBe("Warfarin 2 mg");
  expect(screen.getByText("Warfarin 3 mg")).toBeTruthy(); // to copy
  await screen.unmount();
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 100))));
  expect(patches()).toEqual([]);
});

describe("text refused by the lock, and opened again from the encounter", () => {
  const slow = (ms: number) => act(async () => void (await new Promise((resolve) => setTimeout(resolve, ms))));
  const unlocked = { ...locked, locked: false, status: "in_progress" };
  const named = async () => (await saveSections("e1")).map((x) => x.label);
  const openAgain = async () => {
    await render(
      <QueryClientProvider client={client}>
        <DocumentEditor />
      </QueryClientProvider>,
    );
    await screen.findByTestId("document-editor-input");
    await slow(50);
  };

  it("shows it although the first copy is still open below the encounter", async () => {
    await open(doc({ content: "Warfarin 5 mg", lock: unlocked }));
    await fireEvent.changeText(editor(), "Warfarin 3 mg");
    await serverChanges(doc({ content: "Warfarin 5 mg", lock: locked }));
    await openAgain();
    expect(editor().props.value).toBe("Warfarin 5 mg");
    expect(screen.getByTestId("unsaved-notice")).toHaveTextContent(/Warfarin 3 mg/);
    expect(await named()).toEqual(["History"]);
    expect(patches()).toEqual([]);
  });

  it("lets go of it when it is stored after all, because only the answer of its save was lost", async () => {
    await open(doc({ content: "Warfarin 5 mg", lock: unlocked }));
    mockApi.mockImplementation(async (_path: string, opts?: { method?: string; body?: object }) => {
      if (opts?.method !== "PATCH") return server;
      if (server.lock === locked) throw Object.assign(new Error("Encounter is completed"), { status: 409 });
      server = doc({ ...server, ...opts.body, lock: locked }); // stored, and then completed elsewhere
      throw new Error("Failed to fetch");
    });
    await fireEvent.changeText(editor(), "Warfarin 3 mg");
    await slow(900);
    await screen.unmount();
    await slow(50);
    expect(await named()).toEqual(["History"]);
    await openAgain();
    expect(editor().props.value).toBe("Warfarin 3 mg");
    expect(screen.queryByTestId("unsaved-notice")).toBeNull();
    expect(await named()).toEqual([]);
    expect(patches()).toHaveLength(2);
  });

  it("does not let go of it when it is only the same as an older copy", async () => {
    await open(doc({ content: "Warfarin 5 mg", lock: unlocked }));
    await fireEvent.changeText(editor(), "Warfarin 3 mg");
    await fireEvent.changeText(editor(), "Warfarin 5 mg");
    await serverChanges(doc({ content: "Warfarin 5 mg", lock: locked }));
    server = doc({ content: "Warfarin 2 mg", lock: locked }); // changed elsewhere, not read yet
    await openAgain();
    expect(editor().props.value).toBe("Warfarin 2 mg");
    expect(screen.getByTestId("unsaved-notice")).toHaveTextContent(/Warfarin 5 mg/);
    expect(await named()).toEqual(["History"]);
  });
});

describe("PDF", () => {
  it("is made after the last correction was stored", async () => {
    await open(doc({ content: "Warfarin 5 mg" }));
    let storedWhenMade = "";
    mockPdf.mockImplementation(async () => {
      storedWhenMade = server.content;
      return "https://api.test/pdf";
    });
    await fireEvent.changeText(editor(), "Warfarin 2 mg");
    await act(async () => void (await fireEvent.press(screen.getByTestId("doc-export-pdf"))));
    expect(storedWhenMade).toBe("Warfarin 2 mg");
  });

  it("is not made from the old text when the correction cannot be stored", async () => {
    await open(doc({ content: "Warfarin 5 mg" }));
    mockApi.mockRejectedValue(new Error("Failed to fetch"));
    await fireEvent.changeText(editor(), "Warfarin 2 mg");
    await act(async () => void (await fireEvent.press(screen.getByTestId("doc-export-pdf"))));
    expect(mockPdf).not.toHaveBeenCalled();
    expect(editor().props.value).toBe("Warfarin 2 mg");
  });
});
