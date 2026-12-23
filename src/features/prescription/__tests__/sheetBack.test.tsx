/** @jest-environment jsdom */
// In a browser, Back must do what the sheet's Close does: the router would otherwise leave the screen and drop the text.
import { Platform } from "react-native";
import { act, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import "@/lib/browser-back"; // the root layout does this before the router starts listening
import { Sheet } from "../Sheet";

jest.mock("@/components/Icon", () => ({ Icon: () => null }));

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const router = jest.fn(); // expo-router's own listener, there before any sheet opens
let forward: jest.SpyInstance;
const onClose = jest.fn();
const show = (unsaved: string | null, busy = false) =>
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <Sheet title="Add medicine" unsaved={unsaved} busy={busy} onClose={onClose}>
        {null}
      </Sheet>
    </SafeAreaProvider>,
  );
const back = async () => {
  forward.mockClear();
  await act(async () => window.history.back());
  await waitFor(() => expect(forward).toHaveBeenCalled()); // the browser moves a moment later
  await waitFor(() => expect(window.location.pathname).toBe("/history/e1/prescription"));
};

beforeEach(() => {
  jest.replaceProperty(Platform, "OS", "web");
  jest.clearAllMocks();
  window.history.pushState(null, "", "/history/e1");
  window.history.pushState(null, "", "/history/e1/prescription");
  forward = jest.spyOn(window.history, "forward");
  window.addEventListener("popstate", router, true); // Chrome calls listeners in the order they were added
});
afterEach(() => {
  window.removeEventListener("popstate", router, true);
  jest.restoreAllMocks();
});

it("asks before dropping unsaved text, each time Back is pressed", async () => {
  await show("What you entered is not saved.");
  for (let i = 0; i < 2; i++) {
    await back();
    expect(await screen.findByTestId("sheet-discard")).toBeTruthy();
  }
  expect(onClose).not.toHaveBeenCalled();
  expect(router).not.toHaveBeenCalled();
});

it("stays open while it is saving", async () => {
  await show("What you entered is not saved.", true);
  await back();
  expect(screen.queryByTestId("sheet-discard")).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
  expect(router).not.toHaveBeenCalled();
});

it("closes only the sheet when nothing would be lost", async () => {
  await show(null);
  await back();
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("leaves Back to the router once the sheet is gone", async () => {
  const view = await show("What you entered is not saved.");
  await view.unmount();
  await act(async () => window.history.back());
  await waitFor(() => expect(router).toHaveBeenCalledTimes(1));
  expect(window.location.pathname).toBe("/history/e1");
});
