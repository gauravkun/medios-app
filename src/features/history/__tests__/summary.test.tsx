// The history summary: the doctor's unsaved corrections are never replaced by a version that was made elsewhere, and
// never saved over that version without the doctor knowing.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import Summary from "@/app/history/[id]/summary";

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
  useLocalSearchParams: () => ({ id: "e1" }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const PATH = "/clinical/encounters/e1/history-summary";
const structured = { complaints: [], free_text_complaints: [], vitals_not_recorded: [] };
type Version = { version: number; kind: string; hpi_ai_text?: string; clinician_text?: string; ai_generated: boolean };
let status: string;
let latest: Version;
let client: QueryClient;
let readFails: boolean;
const conflict = (message: string) => Object.assign(new Error(message), { status: 409 });
const generated = (version: number): Version => ({
  version,
  kind: "generated",
  hpi_ai_text: `HPI v${version}`,
  ai_generated: true,
});

// As medios-api's history-summary endpoints do it: an edit names the version it is based on and becomes the next one.
beforeEach(() => {
  status = "in_progress";
  latest = generated(1);
  readFails = false;
  mockShow.mockClear();
  mockApi.mockReset().mockImplementation(async (path: string, opts?: { method: string; body: any }) => {
    if (!path.startsWith(PATH)) return { encounter: { status } };
    if (!opts) {
      if (readFails) throw new Error("boom");
      return { latest: { ...latest, structured } };
    }
    if (status === "completed") throw conflict("Encounter is completed. Start an addendum to make changes.");
    if (path === PATH) return (latest = generated(latest.version + 1));
    if (opts.body.expected_version !== latest.version)
      throw conflict(`Summary changed (now version ${latest.version}); reload first`);
    return (latest = {
      ...latest,
      version: latest.version + 1,
      kind: "clinician_edited",
      clinician_text: opts.body.clinician_text,
    });
  });
  const gcTime = Infinity; // no timers that keep Jest open
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime }, mutations: { gcTime } } });
});
afterEach(() => client.clear());

const open = async () => {
  await render(
    <QueryClientProvider client={client}>
      <Summary />
    </QueryClientProvider>,
  );
  await screen.findByTestId("summary-edit");
};
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
const refetch = async () => {
  await act(async () => void (await client.refetchQueries()));
  await settle(); // the screen hears about it a moment later
};
const text = () => screen.getByTestId("summary-edit").props.value;
const type = (t: string) => fireEvent.changeText(screen.getByTestId("summary-edit"), t);
const press = (id: string) => fireEvent.press(screen.getByTestId(id));
const newer = () => screen.queryByTestId("summary-newer");
const edits = () => mockApi.mock.calls.filter(([path]) => path === `${PATH}/edit`).map(([, opts]) => opts.body);

it("shows a newer version at once while nothing is typed", async () => {
  await open();
  latest = generated(2);
  await refetch();
  expect(text()).toBe("HPI v2");
  expect(newer()).toBeNull();
});

it("a newer version arrives while the doctor types: the typed text stays, and both are shown", async () => {
  await open();
  await type("HPI v1 with ten minutes of corrections");
  latest = generated(2);
  await refetch();
  expect(text()).toBe("HPI v1 with ten minutes of corrections");
  expect(newer()).toBeTruthy();
  expect(screen.getByText("HPI v2")).toBeTruthy();
  // Not over the newer version before the doctor has decided.
  await press("summary-save");
  await press("summary-generate");
  expect(edits()).toEqual([]);
  expect(latest.version).toBe(2);
});

it("the doctor keeps the typed text: it is saved on top of the newer version", async () => {
  await open();
  await type("My corrections");
  latest = generated(2);
  await refetch();
  await press("summary-keep-mine");
  expect(newer()).toBeNull();
  expect(text()).toBe("My corrections");
  await press("summary-save");
  await waitFor(() => expect(latest).toMatchObject({ version: 3, clinician_text: "My corrections" }));
  expect(edits()).toEqual([{ clinician_text: "My corrections", expected_version: 2 }]);
  await waitFor(() => expect(screen.getByText("Clinician reviewed")).toBeTruthy());
  expect(newer()).toBeNull();

  // Nothing is unsaved now, so the next version from elsewhere is shown at once.
  latest = { ...latest, version: 4, clinician_text: "Corrected elsewhere" };
  await refetch();
  expect(text()).toBe("Corrected elsewhere");
  expect(newer()).toBeNull();
});

it("the doctor takes the newer version", async () => {
  await open();
  await type("My corrections");
  latest = generated(2);
  await refetch();
  await press("summary-use-newer");
  expect(text()).toBe("HPI v2");
  expect(newer()).toBeNull();
  await type("HPI v2, reviewed");
  expect(newer()).toBeNull();
});

it("a save that is refused because of a newer version keeps the text and shows that version", async () => {
  await open();
  await type("My corrections");
  latest = generated(2);
  await press("summary-save");
  await waitFor(() => expect(newer()).toBeTruthy());
  expect(text()).toBe("My corrections");
  expect(latest.version).toBe(2);
  expect(mockShow).toHaveBeenCalledWith("Not saved. The summary was changed elsewhere.", "error"); // not "reload"
});

it("a save that is refused by the lock keeps the text and says that the encounter is locked", async () => {
  await open();
  await type("My corrections");
  status = "completed";
  await press("summary-save");
  await screen.findByTestId("lock-notice");
  expect(screen.getByTestId("unsaved-notice")).toBeTruthy();
  expect(text()).toBe("My corrections");
  expect(mockShow).toHaveBeenCalledWith(expect.stringMatching(/start an addendum/i), "error");
});

it("our own save, stored although its answer never came, is not shown as a newer version", async () => {
  await open();
  await type("My corrections");
  latest = { ...latest, version: 2, clinician_text: "My corrections" };
  await refetch();
  expect(newer()).toBeNull();
  await type("My corrections, and more");
  expect(newer()).toBeNull();
  await press("summary-save");
  await waitFor(() => expect(latest).toMatchObject({ version: 3, clinician_text: "My corrections, and more" }));
});

it("a failed refresh leaves the typed and the saved text on screen", async () => {
  await open();
  await type("My corrections");
  readFails = true;
  await refetch();
  expect(text()).toBe("My corrections");
  await press("summary-save");
  await waitFor(() => expect(mockShow).toHaveBeenCalledWith("Reviewed version saved", "success"));
  await refetch();
  expect(text()).toBe("My corrections"); // not the text from before the save
  readFails = false;
  await refetch();
  expect(text()).toBe("My corrections");
  expect(newer()).toBeNull();
});

it("Regenerate replaces the text when nothing is unsaved, also after a space was typed", async () => {
  await open();
  await type("HPI v1 ");
  await press("summary-generate");
  await waitFor(() => expect(text()).toBe("HPI v2"));
  expect(newer()).toBeNull();
});
