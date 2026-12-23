// API times are UTC. Shown as they are, an ECG of the early morning in India would get the wrong hour and the day before.
import type { ComponentType } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react-native";

import CardioScreen from "@/app/cardio/[id]";
import Timeline from "@/app/ecg/timeline/[patientId]";

const mockStudy = {
  id: "ecg1",
  created_at: new Date(2026, 11, 23, 0, 5).toISOString(),
  review_status: "CLINICIAN_REVIEW_PENDING",
  ai_interpretation: { rhythm: "Sinus rhythm" },
};
jest.mock("@/lib/api", () => ({
  ApiError: class extends Error {},
  apiFetch: async (path: string) => {
    if (path.startsWith("/ecg")) return [mockStudy, { ...mockStudy, id: "ecg2" }]; // the timeline needs two
    if (path.startsWith("/cardio/schema")) return { sections: [] };
    if (path !== "/encounters/c1") return [];
    return { patient: { id: "p1", first_name: "Asha" }, encounter: { cardio: { answers: {} } } };
  },
}));
jest.mock("@/components/toast", () => ({ useToast: () => ({ show: jest.fn() }) }));
jest.mock("@/components/Icon", () => ({ Icon: () => null }));
jest.mock("@react-native-community/slider", () => () => null);
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), canGoBack: () => true }),
  useNavigation: () => ({ isFocused: () => true }),
  useLocalSearchParams: () => ({ id: "c1", patientId: "p1" }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

it.each([
  ["heart workup", CardioScreen, "ecg-item-ecg1", /23 Dec 2026, 00:05/],
  ["timeline", Timeline, "timeline-ecg-ecg1", /23 Dec 2026.*00:05/],
] as [string, ComponentType, string, RegExp][])("%s: an ECG has the doctor's own date and time", async (...row) => {
  const [, Screen, item, shown] = row;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await render(
    <QueryClientProvider client={client}>
      <Screen />
    </QueryClientProvider>,
  );
  expect(await screen.findByTestId(item)).toHaveTextContent(shown);
  client.clear();
});
