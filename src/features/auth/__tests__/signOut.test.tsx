// Patient data that was read during a session must not be there for the next person who signs in on this device: not in
// memory, and not on a screen that Back can reach. With the real router, root layout and API client.
import { act, fireEvent, screen } from "@testing-library/react-native";
import { useQuery } from "@tanstack/react-query";
import { router, Slot, useLocalSearchParams } from "expo-router";
import { renderRouter } from "expo-router/testing-library";
import { BackHandler, Pressable, Text } from "react-native";

import RootLayout from "@/app/_layout";
import { useAuth } from "@/features/auth";
import { useAutosave } from "@/features/history";
import { takeUnsaved } from "@/features/history/saves";
import { caseStore } from "@/features/neuro/caseStore";
import { apiFetch, saveToken } from "@/lib/api";
import { queryClient } from "@/lib/query-client";

const mockStore = new Map<string, unknown>();
jest.mock("@/config/env", () => ({ env: { backendUrl: "https://api.test", googleClientId: "" } }));
jest.mock("@/lib/storage", () => ({
  storage: {
    secureGet: async (k: string) => mockStore.get(k) ?? null,
    secureSet: async (k: string, v: unknown) => void mockStore.set(k, v),
    secureRemove: async (k: string) => void mockStore.delete(k),
  },
}));
jest.mock("@/components/WakeBanner", () => ({ WakeBanner: () => null }));
jest.mock("@/components/Icon", () => ({ Icon: () => null }));
jest.mock("@react-native-community/slider", () => () => null);
jest.mock("@gorhom/bottom-sheet", () => ({
  BottomSheetModalProvider: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock("react-native-gesture-handler", () => ({
  GestureHandlerRootView: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock("@react-native-vector-icons/feather/fonts/Feather.ttf", () => 1, { virtual: true });
jest.mock("expo-font", () => ({ useFonts: () => [true], isLoaded: () => true, loadAsync: async () => {} }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
// An ES module that Jest does not transform; expo-router only needs this function from it.
jest.mock("standard-navigation", () => ({
  createStandardNavigator: (NavigatorContent: unknown) => ({ type: "standard", version: 1, NavigatorContent }),
}));

// ---- API: doctor A has the token "tA", doctor B gets "tB". Only A can read encounter e1. ----

let expired: boolean;
let onboarded: boolean;
let answerSave: (status: number) => void;
let reads: string[];
const answer = (status: number, body: unknown) => ({
  ok: status < 400,
  status,
  headers: { get: () => "application/json" },
  json: async () => body,
});
globalThis.fetch = jest.fn(async (url: string, init: RequestInit) => {
  const path = url.replace("https://api.test/api", "");
  const token = (init.headers as Record<string, string>).Authorization?.replace("Bearer ", "");
  if (path === "/auth/google")
    return answer(200, { session_token: "tB", user: { user_id: "B", name: "B", onboarded } });
  if (init.method === "PUT") return new Promise((resolve) => (answerSave = (status) => resolve(answer(status, {}))));
  if (!token || (token === "tA" && expired)) return answer(401, { detail: "Session expired" });
  if (path === "/auth/me") return answer(200, { user_id: "A", name: "A", onboarded: true });
  if (path !== "/encounter/e1") return answer(200, {});
  reads.push(token);
  return token === "tA" ? answer(200, { patient: "Asha Rao" }) : answer(404, { detail: "Encounter not found" });
}) as any;

// ---- Screens ----

function Login() {
  const { signInWithIdToken } = useAuth();
  return (
    <Pressable testID="sign-in" onPress={() => void signInWithIdToken("B")}>
      <Text>LOGIN</Text>
    </Pressable>
  );
}
function Onboarding() {
  const { user, setUser } = useAuth();
  return <Pressable testID="onboard" onPress={() => setUser({ ...user!, onboarded: true })} />;
}
const Home = () => <Text>HOME {useAuth().user?.name}</Text>;
function Encounter() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery({ queryKey: ["encounter", id], queryFn: () => apiFetch(`/encounter/${id}`) });
  return <Text>{q.data?.patient ?? (q.error as Error)?.message ?? "Loading"}</Text>;
}
function Section() {
  const save = useAutosave<string>((body) => apiFetch("/exam", { method: "PUT", body: { body } }), 100, false, {
    record: "exam/e1",
    label: "Examination",
    href: "/history/e1/exam",
    ready: true,
    restore: () => {},
  });
  return <Pressable testID="section" onPress={() => save.schedule("Murmur")} />;
}

const screens = {
  _layout: RootLayout,
  index: () => null,
  login: Login,
  onboarding: Onboarding,
  "(tabs)/_layout": () => <Slot />,
  "(tabs)/index": Home,
  "history/[id]/index": Encounter,
  "history/[id]/exam": Section,
};

let nav: ReturnType<typeof renderRouter>;
const settle = (ms = 300) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
async function start(initialUrl: string, routes: Record<string, unknown> = screens) {
  nav = renderRouter(routes as any, { initialUrl });
  await nav;
  await settle();
}
const go = async (href: string) => {
  await act(async () => router.push(href as any));
  await settle();
};
const press = async (id: string) => {
  await fireEvent.press(screen.getByTestId(id));
  await settle();
};
/** Mounted anywhere, also below another screen. */
const mounted = (text: string) => !!screen.queryByText(text, { includeHiddenElements: true });
/** The routes the root stack can show now. */
const reachable = (): string[] =>
  (nav.getRouterState() as any).routes[0].state.routeNames.filter((n: string) => !/^(_sitemap|\+not-found)$/.test(n));

beforeEach(async () => {
  expired = false;
  onboarded = true;
  reads = [];
  (globalThis.fetch as jest.Mock).mockClear();
  mockStore.clear();
  await saveToken("tA");
  jest.spyOn(console, "warn").mockImplementation(() => {}); // the root layout names more routes than these tests have
});
afterEach(() => {
  queryClient.clear(); // its timers would keep Jest open
  jest.restoreAllMocks();
});

async function expireOnSection() {
  await start("/");
  await go("/history/e1");
  expect(screen.getByText("Asha Rao")).toBeTruthy();
  await go("/history/e1/exam");
  expired = true;
  await act(async () => void (await apiFetch("/anything").catch(() => {})));
  await settle();
}

describe("the session ends on a section of an encounter", () => {
  it("removes every screen of the first doctor, for good", async () => {
    await expireOnSection();
    expect(nav.getPathname()).toBe("/login");
    expect(mounted("Asha Rao")).toBe(false);
    expect(router.canGoBack()).toBe(false);

    await press("sign-in");
    expect(screen.getByText("HOME B")).toBeTruthy();
    expect(mounted("Asha Rao")).toBe(false);
    expect(router.canGoBack()).toBe(false);
  });

  it("the phone's Back does not go to the first doctor's patient either", async () => {
    const handlers: Parameters<typeof BackHandler.addEventListener>[1][] = [];
    jest.spyOn(BackHandler, "addEventListener").mockImplementation((_, handler) => {
      handlers.push(handler);
      return { remove: () => void handlers.splice(handlers.indexOf(handler), 1) };
    });
    await expireOnSection();
    await press("sign-in");
    await act(async () => void [...handlers].reverse().some((handler) => handler({} as any)));
    await settle();
    expect(handlers.length).toBeGreaterThan(0);
    expect(mounted("Asha Rao")).toBe(false);
    expect(screen.getByText("HOME B")).toBeTruthy();
  });

  it("asks the server again, as the next doctor, when that encounter's address is opened", async () => {
    await expireOnSection();
    await press("sign-in");
    await go("/history/e1");
    expect(reads).toEqual(["tA", "tB"]);
    expect(screen.getByText("Encounter not found")).toBeTruthy();
  });

  it("forgets what was read and typed, and a save that was still running does not bring it back", async () => {
    await start("/");
    await go("/history/e1");
    await go("/history/e1/exam");
    caseStore.open("e1", "Asha Rao");
    await press("section"); // its save gets no answer yet
    expired = true;
    await act(async () => void (await apiFetch("/anything").catch(() => {})));
    await settle();
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
    expect(caseStore.peek("e1")).toBeUndefined();

    await act(async () => answerSave(500));
    await settle();
    await press("sign-in");
    expect(takeUnsaved("exam/e1")).toEqual([]);
  });
});

it("a change that waits for its delay when the session ends is not sent, and nothing is left of it", async () => {
  await start("/");
  await go("/history/e1/exam");
  await fireEvent.press(screen.getByTestId("section"));
  expired = true;
  await act(async () => void (await apiFetch("/anything").catch(() => {})));
  await settle();
  await press("sign-in");
  await settle();
  const puts = (globalThis.fetch as jest.Mock).mock.calls.filter(([, init]) => init.method === "PUT");
  expect(puts).toEqual([]);
  expect(screen.getByText("HOME B")).toBeTruthy();
  expect(takeUnsaved("exam/e1")).toEqual([]);
});

it("signed in: an address and a page reload open the page that was asked for", async () => {
  await start("/history/e1");
  expect(nav.getPathname()).toBe("/history/e1");
  expect(screen.getByText("Asha Rao")).toBeTruthy();
});

it("signed out: an address of an encounter opens the sign-in page and reads nothing", async () => {
  await saveToken(null);
  await start("/history/e1");
  expect(nav.getPathname()).toBe("/login");
  expect(router.canGoBack()).toBe(false);
  expect(reads).toEqual([]);
});

it("a new doctor goes through onboarding once, then to Home", async () => {
  await saveToken(null);
  onboarded = false;
  await start("/");
  await press("sign-in");
  expect(nav.getPathname()).toBe("/onboarding");
  await go("/history/e1");
  expect(nav.getPathname()).toBe("/onboarding");
  await press("onboard");
  expect(screen.getByText("HOME B")).toBeTruthy();
  expect(router.canGoBack()).toBe(false);
});

it("every page of the app needs a session", async () => {
  const pages: string[] = jest.requireActual("node:fs").readdirSync("src/app", { recursive: true });
  const files = pages
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => file.endsWith(".tsx"))
    .map((file) => file.replace(/\.tsx$/, ""));
  expect(files.length).toBeGreaterThan(40);
  const routes = Object.fromEntries(files.map((file) => [file, screens[file as keyof typeof screens] ?? Home]));
  await saveToken(null);
  await start("/", { ...routes, "(tabs)/_layout": screens["(tabs)/_layout"] });
  expect(reachable().sort()).toEqual(["index", "login"]);
  onboarded = false;
  await press("sign-in");
  expect(reachable().sort()).toEqual(["index", "onboarding"]);
  await press("onboard");
  expect(reachable()).toContain("history/[id]/index");
  expect(reachable()).not.toContain("login");
});
