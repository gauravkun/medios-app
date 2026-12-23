// After a browser reload there is no history: the header of every encounter section must still lead to the encounter.
import type { ComponentType } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";

import CardioScreen from "@/app/cardio/[id]";
import DocumentEditor from "@/app/document/[id]";
import EcgReview from "@/app/ecg/[id]";
import Addenda from "@/app/history/[id]/addenda";
import Background from "@/app/history/[id]/background";
import Checklist from "@/app/history/[id]/checklist";
import EncounterDocuments from "@/app/history/[id]/documents";
import Exam from "@/app/history/[id]/exam";
import PulseBp from "@/app/history/[id]/pulse-bp";
import Summary from "@/app/history/[id]/summary";
import Vitals from "@/app/history/[id]/vitals";
import PatientRecord from "@/app/patient/[id]";

const mockRouter = { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn() };
jest.mock("@/components/AskBeforeLeaving", () => ({ AskBeforeLeaving: () => null })); // needs a navigator
jest.mock("@/lib/api", () => ({
  ApiError: class extends Error {},
  apiFetch: () => new Promise(() => {}), // still loading: the way back must be there already
}));
jest.mock("@/lib/upload", () => ({ uploadForm: jest.fn() }));
jest.mock("expo-image-picker", () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn() }));
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn() }));
jest.mock("@react-native-community/slider", () => () => null);
jest.mock("@/components/Icon", () => ({ Icon: () => null }));
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({ id: "e1", template: "chest_pain" }),
  useFocusEffect: () => {},
  useNavigation: () => ({ isFocused: () => true }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const screens: [string, ComponentType][] = [
  ["addenda", Addenda],
  ["background", Background],
  ["checklist", Checklist],
  ["documents", EncounterDocuments],
  ["exam", Exam],
  ["pulse-bp", PulseBp],
  ["summary", Summary],
  ["vitals", Vitals],
];
// Until they have loaded, these do not know their encounter, so the way back is Home.
const records: [string, ComponentType][] = [
  ["heart workup", CardioScreen],
  ["document", DocumentEditor],
  ["ECG", EcgReview],
  ["patient", PatientRecord],
];

const cases = [
  ...screens.map(([name, Screen]) => [name, Screen, "/history/e1"] as const),
  ...records.map(([name, Screen]) => [name, Screen, "/(tabs)"] as const),
];

it.each(cases)("%s", async (_name, Screen, target) => {
  jest.clearAllMocks();
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  await render(
    <QueryClientProvider client={client}>
      <Screen />
    </QueryClientProvider>,
  );
  mockRouter.canGoBack.mockReturnValue(true);
  await fireEvent.press(screen.getByTestId("header-back"));
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
  mockRouter.canGoBack.mockReturnValue(false);
  await fireEvent.press(screen.getByTestId("header-back"));
  expect(mockRouter.replace).toHaveBeenCalledWith(target);
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
});
