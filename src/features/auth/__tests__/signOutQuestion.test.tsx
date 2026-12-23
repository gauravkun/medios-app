// Signing out drops every change that is not stored yet, so Profile asks first and names them. With the real autosave,
// list of unsaved changes and neurology case.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Pressable } from "react-native";

import Profile from "@/app/(tabs)/profile";
import { useAutosave } from "@/features/history";
import { forgetUnsaved } from "@/features/history/saves";
import { caseStore } from "@/features/neuro/caseStore";
import { openNeuroCase } from "@/features/neuro/caseSync";

const mockSignOut = jest.fn();
const mockApi = jest.fn();
jest.mock("@/features/auth", () => ({ useAuth: () => ({ user: { name: "Dr Test" }, signOut: mockSignOut }) }));
jest.mock("@/lib/api", () => ({
  ApiError: class extends Error {},
  apiFetch: (...args: unknown[]) => mockApi(...args),
}));
jest.mock("@/features/neuro/engine", () => ({
  ...jest.requireActual("@/features/neuro/engine"),
  loadEngines: () => new Promise(() => {}),
}));
jest.mock("@/components/Icon", () => ({ Icon: () => null }));
jest.mock("@/components/toast", () => ({ useToast: () => ({ show: jest.fn() }) }));
jest.mock("@react-native-community/slider", () => () => null);
let mockFocused = true;
jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn() }), useIsFocused: () => mockFocused }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

/** Every save waits here for its answer. */
let saves: { resolve: (value?: unknown) => void; reject: (e: Error) => void }[];
let client: QueryClient;

function Section({ label }: { label: string }) {
  const save = useAutosave<string>((body) => mockApi("/section", { method: "PUT", body }), 500, false, {
    record: label,
    label,
    hub: "e1",
    href: "/",
    ready: true,
    restore: () => {},
  });
  return <Pressable testID={`type ${label}`} onPress={() => save.schedule("Murmur")} />;
}
const app = (sections: string[]) => (
  <QueryClientProvider client={client}>
    {sections.map((label) => (
      <Section key={label} label={label} />
    ))}
    <Profile />
  </QueryClientProvider>
);

/** The doctor changes these sections, leaves them while they are still being saved, and is on Profile. */
async function changeAndLeave(...sections: string[]) {
  const view = await render(app(sections));
  for (const label of sections) await fireEvent.press(screen.getByTestId(`type ${label}`));
  await view.rerender(app([]));
}
const press = (id: string) => fireEvent.press(screen.getByTestId(id));

beforeEach(() => {
  mockFocused = true;
  saves = [];
  mockSignOut.mockReset();
  mockApi.mockImplementation((path: string, opts?: { method?: string }) => {
    if (opts?.method === "PUT") return new Promise((resolve, reject) => saves.push({ resolve, reject }));
    return Promise.resolve(path.endsWith("/neuro") ? { record: null } : {});
  });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
});
afterEach(() => {
  client.clear();
  forgetUnsaved();
  caseStore.reset();
});

it("nothing unsaved: one tap signs out", async () => {
  await changeAndLeave("Examination");
  await act(async () => saves[0].resolve());
  await press("sign-out");
  expect(mockSignOut).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId("confirm-dialog")).toBeNull();
});

it("a save is still running: names each section once, and signs out only when the doctor says so", async () => {
  await changeAndLeave("Examination", "Vitals");
  await press("sign-out");
  expect(screen.getByTestId("confirm-dialog")).toHaveTextContent(/Not saved yet: Examination, Vitals\./);
  expect(mockSignOut).not.toHaveBeenCalled();

  await press("confirm-cancel");
  expect(screen.queryByTestId("confirm-dialog")).toBeNull();
  expect(mockSignOut).not.toHaveBeenCalled();

  await press("sign-out");
  await press("confirm-ok");
  expect(mockSignOut).toHaveBeenCalledTimes(1);
});

it("another tab is opened while the question is open: it does not stay on top of that tab", async () => {
  await changeAndLeave("Examination");
  await press("sign-out");
  mockFocused = false; // Profile stays mounted below the other tab
  await screen.rerender(app([]));
  expect(screen.queryByTestId("confirm-dialog")).toBeNull();
  mockFocused = true;
  await screen.rerender(app([]));
  expect(screen.queryByTestId("confirm-dialog")).toBeNull();
  expect(mockSignOut).not.toHaveBeenCalled();
});

it("a save fails while the question is open: it is still named", async () => {
  await changeAndLeave("Examination");
  await press("sign-out");
  await act(async () => saves[0].reject(new TypeError("Failed to fetch")));
  expect(screen.getByTestId("confirm-dialog")).toHaveTextContent(/Not saved yet: Examination\./);
});

it("the saves finish while the question is open: it says so", async () => {
  await changeAndLeave("Examination", "Vitals");
  await press("sign-out");
  await act(async () => saves[0].resolve());
  expect(screen.getByTestId("confirm-dialog")).toHaveTextContent(/Not saved yet: Vitals\./);
  await act(async () => saves[1].resolve());
  expect(screen.getByTestId("confirm-dialog")).toHaveTextContent(/Everything is saved now\./);
  expect(screen.getByTestId("confirm-dialog")).not.toHaveTextContent(/not saved/i);
  expect(mockSignOut).not.toHaveBeenCalled();
  await press("confirm-ok");
  expect(mockSignOut).toHaveBeenCalledTimes(1);
});

it("many unsaved changes: the question stays short enough to show its buttons", async () => {
  await changeAndLeave("A", "B", "C", "D", "E", "F", "G");
  await press("sign-out");
  expect(screen.getByTestId("confirm-dialog")).toHaveTextContent(/Not saved yet: A, B, C, D, E and 2 more\./);
});

it("neurology text of an encounter that is no longer open counts too, until it is stored", async () => {
  await openNeuroCase("e1", "Asha Rao", false);
  await render(app([]));
  await act(async () => caseStore.setText("Ptosis."));
  await act(async () => openNeuroCase("e2", "Ravi Shah", false));
  await press("sign-out");
  expect(screen.getByTestId("confirm-dialog")).toHaveTextContent(/Not saved yet: Neurology\./);
  expect(mockSignOut).not.toHaveBeenCalled();

  await act(async () => void openNeuroCase("e1", "Asha Rao", false)); // sends it
  await act(async () => void openNeuroCase("e2", "Ravi Shah", false));
  expect(saves).toHaveLength(1);
  await act(async () => saves[0].resolve({ revision: 1, case_text: "Ptosis.", manual_logics: {}, exam_done: [] }));
  expect(screen.getByTestId("confirm-dialog")).toHaveTextContent(/Everything is saved now\./);
});
