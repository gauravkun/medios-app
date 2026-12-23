// Leaving the ECG screen, with the real router: unsaved work is not lost without a question, saved work raises none.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, screen } from "@testing-library/react-native";
import { type Href, router, Stack, usePathname } from "expo-router";
import { renderRouter } from "expo-router/testing-library";
import { useEffect, useState } from "react";
import { Text } from "react-native";

import EcgReview from "@/app/ecg/[id]";

const mockApi = jest.fn();
const mockShow = jest.fn();
jest.mock("@/lib/api", () => ({
  ApiError: class extends Error {},
  apiFetch: (...args: unknown[]) => mockApi(...args),
  fileLink: async () => "https://api.test/file",
}));
jest.mock("@/components/toast", () => ({ useToast: () => ({ show: mockShow }) }));
jest.mock("@/components/Icon", () => ({ Icon: () => null }));
jest.mock("expo-image", () => ({ Image: () => null }));
// An ES module that Jest does not transform; expo-router only needs this function from it.
jest.mock("standard-navigation", () => ({
  createStandardNavigator: (NavigatorContent: unknown) => ({ type: "standard", version: 1, NavigatorContent }),
}));

let study: Record<string, any>;
let down: boolean;
let path = "";

function Layout() {
  const pathname = usePathname();
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity } } }),
  );
  useEffect(() => void (path = pathname), [pathname]);
  return (
    <QueryClientProvider client={client}>
      <Stack />
    </QueryClientProvider>
  );
}
const settle = () => act(async () => void (await jest.advanceTimersByTimeAsync(50))); // renderRouter fakes the timers
const press = async (id: string) => {
  await act(async () => fireEvent.press(screen.getByTestId(id)));
  await settle();
};
const type = (id: string, text: string) => act(async () => fireEvent.changeText(screen.getByTestId(id), text));
const asked = () => screen.queryByText(/What you entered is not saved/) !== null;

beforeEach(async () => {
  study = { id: "x1", patient_id: "p1", lock: null, ai_interpretation: { rapid_read: "Sinus rhythm", rate_bpm: 72 } };
  down = false;
  mockShow.mockClear();
  mockApi.mockReset().mockImplementation(async (asks: string, opts?: { method?: string; body?: any }) => {
    if (asks === "/patients/p1") return { patient: { id: "p1", first_name: "Asha" } };
    if (opts?.method && down) throw new Error("Failed to fetch");
    if (asks.endsWith("/structured")) study = { ...study, clinician_structured: opts!.body };
    else if (opts?.method) study = { ...study, ...opts.body };
    return study;
  });
  await renderRouter({ _layout: Layout, hub: () => <Text>HUB</Text>, "ecg/[id]": EcgReview }, { initialUrl: "/hub" });
  await act(async () => router.push("/ecg/x1" as Href));
  await screen.findByTestId("ecg-clinician-note");
  await settle();
  expect(path).toBe("/ecg/x1");
});

it.each([
  ["a typed value", () => type("ecg-input-rate", "38")],
  ["a marked lead", () => press("ecg-lead-V1")],
  ["a typed note", () => type("ecg-clinician-note", "Paced rhythm")],
  ["prefilled values", () => press("ecg-prefill")],
])("asks before %s is lost: Cancel stays, Leave leaves", async (_, enter) => {
  await enter();
  await press("header-back");
  expect(path).toBe("/ecg/x1");
  expect(asked()).toBe(true);
  await press("confirm-cancel");
  expect(path).toBe("/ecg/x1");
  await press("header-back");
  await press("confirm-ok");
  expect(path).toBe("/hub");
});

it("does not ask when nothing was entered", async () => {
  await press("header-back");
  expect(path).toBe("/hub");
});

it.each(["ecg-confirm", "ecg-save-structured"])("%s saves everything and closes without asking", async (button) => {
  await type("ecg-input-rate", "38");
  await press("ecg-lead-V1");
  await type("ecg-clinician-note", "Paced rhythm");
  await press(button);
  expect(study).toMatchObject({ clinician_structured: { rate_bpm: 38 }, clinician_interpretation: "Paced rhythm" });
  expect(path).toBe("/hub");
});

it("Reject with a note closes without asking", async () => {
  await type("ecg-clinician-note", "Artefact");
  await press("ecg-reject");
  expect(study).toMatchObject({ clinician_interpretation: "Artefact", review_status: "CLINICIAN_REJECTED" });
  expect(path).toBe("/hub");
});

it("still asks after a save that failed, and closes after the next one", async () => {
  await type("ecg-clinician-note", "Paced rhythm");
  down = true;
  await press("ecg-confirm");
  expect(path).toBe("/ecg/x1");
  await press("header-back");
  expect(asked()).toBe(true);
  await press("confirm-cancel");
  down = false;
  await press("ecg-confirm");
  expect(path).toBe("/hub");
});
