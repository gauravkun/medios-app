// Typed text must not disappear because the doctor went back. With the real router.
import { act, fireEvent, screen } from "@testing-library/react-native";
import { type Href, router, Stack, usePathname } from "expo-router";
import { renderRouter } from "expo-router/testing-library";
import { useEffect, useSyncExternalStore } from "react";
import { BackHandler, Text } from "react-native";

import { AskBeforeLeaving } from "../AskBeforeLeaving";

// An ES module that Jest does not transform; expo-router only needs this function from it.
jest.mock("standard-navigation", () => ({
  createStandardNavigator: (NavigatorContent: unknown) => ({ type: "standard", version: 1, NavigatorContent }),
}));

const backHandlers: Parameters<typeof BackHandler.addEventListener>[1][] = [];
beforeEach(() => {
  backHandlers.length = 0;
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_, handler) => {
    backHandlers.push(handler);
    return { remove: () => void backHandlers.splice(backHandlers.indexOf(handler), 1) };
  });
});

const START = { typed: true, unclear: false, signedIn: true };
let state = START;
const listeners = new Set<() => void>();
const set = (change: Partial<typeof state>) =>
  act(async () => {
    state = { ...state, ...change };
    listeners.forEach((l) => l());
  });
const useStore = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => state,
  );

let path = "";
function Layout() {
  const { signedIn } = useStore();
  const pathname = usePathname();
  useEffect(() => void (path = pathname), [pathname]);
  return (
    <Stack>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="login" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="hub" />
        <Stack.Screen name="exam" />
      </Stack.Protected>
    </Stack>
  );
}
function Exam() {
  const { typed, unclear } = useStore();
  return <AskBeforeLeaving when={typed} text="The finding you typed is not saved." unclear={unclear} />;
}

async function openExam() {
  state = START;
  await renderRouter(
    { _layout: Layout, login: () => <Text>LOGIN</Text>, hub: () => <Text>HUB</Text>, exam: Exam },
    { initialUrl: "/hub" },
  );
  await act(async () => router.push("/exam" as Href));
  expect(path).toBe("/exam");
}
const ways: [string, () => void][] = [
  ["header Back", () => router.back()],
  ["the header's way out after a reload", () => router.replace("/hub" as Href)],
  ["the phone's Back", () => void [...backHandlers].reverse().some((handler) => handler({} as any))],
];

it.each(ways)("%s asks first, Cancel stays, Leave leaves", async (_, back) => {
  await openExam();
  await act(async () => back());
  expect(path).toBe("/exam");
  expect(screen.getByText(/The finding you typed is not saved/)).toBeTruthy();
  await act(async () => fireEvent.press(screen.getByTestId("confirm-cancel")));
  expect(path).toBe("/exam");
  expect(screen.queryByTestId("confirm-ok")).toBeNull();

  await act(async () => back());
  await act(async () => fireEvent.press(screen.getByTestId("confirm-ok")));
  expect(path).toBe("/hub");
});

it("does not ask when everything is saved", async () => {
  await openExam();
  await set({ typed: false });
  await act(async () => router.back());
  expect(path).toBe("/hub");
});

it("closes when the text is saved while it asks, and asks again only at the next Back", async () => {
  await openExam();
  await act(async () => router.back());
  expect(screen.getByTestId("confirm-ok")).toBeTruthy();
  await set({ typed: false });
  expect(screen.queryByTestId("confirm-ok")).toBeNull();
  expect(path).toBe("/exam");

  await set({ typed: true });
  expect(screen.queryByTestId("confirm-ok")).toBeNull();
  await act(async () => router.back());
  await act(async () => fireEvent.press(screen.getByTestId("confirm-ok")));
  expect(path).toBe("/hub");
});

it("does not say that the text will be lost when it may be stored", async () => {
  await openExam();
  await act(async () => router.back());
  expect(screen.getByText(/It will be lost if you leave/)).toBeTruthy();
  await set({ unclear: true });
  expect(screen.queryByText(/It will be lost if you leave/)).toBeNull();
  expect(screen.getByText(/What is not saved will be lost if you leave/)).toBeTruthy();
});

it("does not hold up the end of the session", async () => {
  await openExam();
  await set({ signedIn: false });
  expect(path).toBe("/login");
  expect(screen.queryByTestId("confirm-ok")).toBeNull();
});
