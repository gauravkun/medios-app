// The two neurology screens against a fake API: what the doctor can see and change in each state.
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { QueryClientProvider } from "@tanstack/react-query";

import CaseWorkspace from "@/app/neuro/case";
import CnsExam from "@/app/neuro/exam";
import { caseStore, type NeuroRecord } from "@/features/neuro/caseStore";
import { flushNeuroCase } from "@/features/neuro/caseSync";
import kb from "@/features/neuro/data/kb.json";
import locData from "@/features/neuro/data/localisation.json";
import models from "@/features/neuro/data/models_v2.json";
import {
  buildEngines,
  loadEngines,
  LOGIC_IDS,
  type LocalisationData,
  type Logic,
  type Models,
} from "@/features/neuro/engine";
import { ApiError, apiFetch } from "@/lib/api";
import { queryClient } from "@/lib/query-client";

// jest.mock calls are hoisted above the imports by babel-jest.
jest.mock("@/config/env", () => ({ env: { backendUrl: "https://api.test", googleClientId: "" } }));
jest.mock("@/lib/storage", () => ({ storage: {} }));
jest.mock("@/lib/api", () => ({ ...jest.requireActual("@/lib/api"), apiFetch: jest.fn() }));
jest.mock("@/features/neuro/engine", () => ({
  ...jest.requireActual("@/features/neuro/engine"),
  loadEngines: jest.fn(),
}));
// Like the real one: a new object every time around the same `show`, so an effect must depend on `show` alone.
jest.mock("@/components/toast", () => {
  const show = jest.fn();
  return { useToast: () => ({ show }) };
});
jest.mock("@/components/Icon", () => ({ Icon: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => ({ encounter: "enc-a" }),
  useFocusEffect: (effect: () => void) => jest.requireActual("react").useEffect(effect, [effect]),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports -- Jest resolves the eight logic files by id.
const logics = LOGIC_IDS.map((id) => require(`@/features/neuro/data/logic/${id}.json`) as Logic);
const E = buildEngines(locData as unknown as LocalisationData, models as unknown as Models, logics);

const saved: NeuroRecord = {
  revision: 1,
  case_text: "Sudden right hemiparesis.",
  manual_logics: {},
  exam_done: ["A: Motor"],
  results: {
    engine_version: "loc-test",
    localisation: { levels: [{ level: "cerebrum", prob: 0.91 }], sub: null, low_confidence: false, supporting: [] },
    logics: [
      {
        id: "stroke_type",
        title: "Acute stroke syndrome",
        low_confidence: true,
        ranked: [{ dx: "ischaemic_stroke", prob: 0.4 }],
      },
    ],
    next_tests: [{ source: "cerebrum", tests: ["MRI brain"] }],
  },
};

let status: string;
let record: NeuroRecord | null;
let loadCase: () => Promise<{ record: NeuroRecord | null }>;
let saveCase: jest.Mock;

beforeEach(() => {
  toast.mockClear();
  // Both are given here because a dynamic import() of JSON is empty in some Jest runtimes.
  (loadEngines as jest.Mock).mockResolvedValue(E);
  queryClient.setQueryData(["neuro-kb"], kb);
  status = "in_progress";
  record = saved;
  loadCase = async () => ({ record });
  saveCase = jest.fn(async (body) => (record = { ...body, revision: (record?.revision ?? 0) + 1 }));
  (apiFetch as jest.Mock).mockImplementation(async (path: string, opts?: { body: unknown }) => {
    if (path === "/clinical/encounters/enc-a")
      return { encounter: { id: "enc-a", status }, patient: { first_name: "Asha", last_name: "Rao" } };
    return opts ? saveCase(opts.body) : loadCase();
  });
});
afterEach(async () => {
  await act(async () => caseStore.reset());
  queryClient.clear();
});

const toast: jest.Mock = jest.requireMock("@/components/toast").useToast().show;
const show = (screenElement: React.ReactElement) =>
  render(<QueryClientProvider client={queryClient}>{screenElement}</QueryClientProvider>);

describe("case workspace", () => {
  it("shows no editor until the saved case has loaded, then the saved text", async () => {
    let answer = () => {};
    loadCase = () => new Promise((resolve) => (answer = () => resolve({ record })));
    await show(<CaseWorkspace />);
    await waitFor(() => expect(caseStore.get().encounterId).toBe("enc-a"));
    expect(screen.queryByTestId("neuro-case-text")).toBeNull();
    await act(async () => answer());
    expect((await screen.findByTestId("neuro-case-text")).props.value).toBe("Sudden right hemiparesis.");
    expect(screen.getByTestId("save-status-saved")).toBeTruthy();
  });

  it("a failed load offers a retry instead of an empty editor", async () => {
    loadCase = async () => {
      throw new ApiError("Encounter not found", 404);
    };
    await show(<CaseWorkspace />);
    expect(await screen.findByText("Encounter not found")).toBeTruthy();
    expect(screen.queryByTestId("neuro-case-text")).toBeNull();
    loadCase = async () => ({ record });
    await fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByTestId("neuro-case-text")).toBeTruthy();
  });

  it("typing is saved, and a change made elsewhere is offered next to the doctor's own text", async () => {
    await show(<CaseWorkspace />);
    await fireEvent.changeText(await screen.findByTestId("neuro-case-text"), "Right hemiparesis. Aphasia.");
    expect(screen.getByTestId("save-status-saving")).toBeTruthy();
    record = { ...saved, revision: 2, case_text: "Changed on the phone." };
    saveCase.mockRejectedValueOnce(new ApiError("The neurology case changed elsewhere (now revision 2)", 409));
    await act(async () => void (await flushNeuroCase("enc-a").catch(() => {})));

    expect(screen.getByText("Changed on the phone.")).toBeTruthy();
    expect(screen.getByTestId("neuro-case-text").props.value).toBe("Right hemiparesis. Aphasia.");
    await fireEvent.press(screen.getByTestId("neuro-keep-mine"));
    await waitFor(() => expect(record).toMatchObject({ revision: 3, case_text: "Right hemiparesis. Aphasia." }));
    expect(screen.queryByTestId("neuro-conflict")).toBeNull();
    expect(saveCase).toHaveBeenCalledTimes(2);
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it("a failed save says so, keeps the text and can be retried", async () => {
    await show(<CaseWorkspace />);
    await fireEvent.changeText(await screen.findByTestId("neuro-case-text"), "Right hemiparesis. Aphasia.");
    saveCase.mockRejectedValueOnce(new ApiError("Server error", 500));
    await act(async () => void (await flushNeuroCase("enc-a").catch(() => {})));
    expect(toast.mock.calls).toEqual([["Server error", "error"]]);
    expect(screen.getByTestId("neuro-case-text").props.value).toBe("Right hemiparesis. Aphasia.");
    await fireEvent.press(screen.getByTestId("save-status-error"));
    expect(await screen.findByTestId("save-status-saved")).toBeTruthy();
    expect(record?.case_text).toBe("Right hemiparesis. Aphasia.");
  });

  it("a completed encounter is read-only and shows the results as saved", async () => {
    status = "completed";
    await show(<CaseWorkspace />);
    expect(await screen.findByTestId("lock-notice")).toBeTruthy();
    expect(screen.getByTestId("neuro-case-locked")).toHaveTextContent("Sudden right hemiparesis.");
    expect(screen.queryByTestId("neuro-case-text")).toBeNull();
    expect(screen.queryByText("Clear case")).toBeNull();
    expect(screen.queryByText("Add findings")).toBeNull();
    expect(screen.queryAllByRole("switch")).toEqual([]);

    expect(screen.getByText("91%")).toBeTruthy();
    expect(screen.getByText("Engine loc-test")).toBeTruthy();
    expect(screen.queryByText("40%")).toBeNull(); // a low-confidence logic gives no ranking
    expect(screen.getByText("Not enough findings for this logic.")).toBeTruthy();
    expect(saveCase).not.toHaveBeenCalled();
  });

  it("text that lost the race with the lock stays visible and is marked as not saved", async () => {
    await show(<CaseWorkspace />);
    await fireEvent.changeText(await screen.findByTestId("neuro-case-text"), "Right hemiparesis. Aphasia.");
    status = "completed";
    saveCase.mockRejectedValue(new ApiError("Encounter is completed. Start an addendum to make changes.", 409));
    await act(async () => void (await flushNeuroCase("enc-a").catch(() => {})));
    expect(await screen.findByTestId("neuro-case-locked")).toHaveTextContent("Right hemiparesis. Aphasia.");
    expect(screen.getByText(/last changes were not saved/)).toBeTruthy();
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20)))); // the new status is read
    expect(saveCase).toHaveBeenCalledTimes(1); // and does not send it again

    // An addendum: still not sent before the doctor says so.
    status = "in_progress";
    saveCase.mockImplementation(async (body) => (record = { ...body, revision: 2 }));
    await act(async () => void (await queryClient.refetchQueries({ queryKey: ["clinical-encounter", "enc-a"] })));
    await fireEvent.press(await screen.findByText("Save it with this addendum"));
    expect(saveCase).toHaveBeenCalledTimes(2);
    expect(await screen.findByTestId("save-status-saved")).toBeTruthy();
    expect(record?.case_text).toBe("Right hemiparesis. Aphasia.");
  });
});

describe("examination checklist", () => {
  const openSection = async () => {
    await show(<CnsExam />);
    await fireEvent.press(await screen.findByText(/^Screening examination/));
  };

  it("shows the saved ticks and saves a new one", async () => {
    await openSection();
    expect(screen.getByLabelText("Motor examined").props.accessibilityState.checked).toBe(true);
    await fireEvent.press(screen.getByLabelText("Reflexes examined"));
    await act(() => flushNeuroCase("enc-a"));
    expect(record?.exam_done).toEqual(["A: Motor", "A: Reflexes"]);
    expect(record?.case_text).toBe("Sudden right hemiparesis.");
  });

  it("ticks cannot be changed once the encounter is completed", async () => {
    status = "completed";
    await openSection();
    expect(screen.getByTestId("lock-notice")).toBeTruthy();
    const step = screen.getByLabelText("Reflexes examined");
    expect(step.props.accessibilityState).toMatchObject({ checked: false, disabled: true });
    await fireEvent.press(step);
    expect(caseStore.get().examDone).toEqual(["A: Motor"]);
    expect(saveCase).not.toHaveBeenCalled();
  });
});
