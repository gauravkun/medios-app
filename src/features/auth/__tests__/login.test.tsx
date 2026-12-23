import { render, screen } from "@testing-library/react-native";

import Login from "@/app/login";

let mockEnded = false;
jest.mock("@/features/auth", () => ({ useAuth: () => ({ signInWithIdToken: jest.fn(), sessionEnded: mockEnded }) }));
jest.mock("@/features/auth/GoogleSignInButton", () => ({ GoogleSignInButton: () => null }));
jest.mock("@/components/Icon", () => ({ Icon: () => null }));
jest.mock("@/components/toast", () => ({ useToast: () => ({ show: jest.fn() }) }));
jest.mock("expo-linear-gradient", () => ({ LinearGradient: () => null }));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

it("says that unsaved changes are lost when the session ended by itself, and only then", async () => {
  const view = await render(<Login />);
  expect(screen.queryByTestId("session-ended")).toBeNull();
  mockEnded = true;
  await view.rerender(<Login />);
  expect(screen.getByTestId("session-ended")).toHaveTextContent(/session has ended.*not saved.*lost/i);
});
