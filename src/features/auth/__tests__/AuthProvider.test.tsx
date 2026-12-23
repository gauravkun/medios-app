import React from "react";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import { AuthProvider, useAuth } from "@/features/auth";
import { keepUnsaved, takeUnsaved } from "@/features/history/saves";
import { AUTH_TOKEN_KEY, apiFetch, saveToken } from "@/lib/api";

// jest.mock calls are hoisted above the imports by babel-jest.
jest.mock("@/config/env", () => ({ env: { backendUrl: "https://api.test", googleClientId: "" } }));
jest.mock("@/lib/storage", () => {
  const saved = new Map<string, unknown>();
  return {
    __saved: saved,
    storage: {
      secureGet: jest.fn(async (k: string, fallback: unknown) => (saved.has(k) ? saved.get(k) : fallback)),
      secureSet: jest.fn(async (k: string, v: unknown) => saved.set(k, v)),
      secureRemove: jest.fn(async (k: string) => saved.delete(k)),
    },
  };
});

const saved: Map<string, unknown> = jest.requireMock("@/lib/storage").__saved;
const doctor = { user_id: "u1", email: "dr@example.com", onboarded: true };

// Answer each API path with a status and body; anything else is a 404.
function mockApi(routes: Record<string, [number, unknown]>) {
  globalThis.fetch = jest.fn(async (url: string) => {
    const [status, body] = routes[url.replace("https://api.test/api", "")] ?? [404, { detail: "Not found" }];
    return { ok: status < 400, status, headers: { get: () => "application/json" }, json: async () => body };
  }) as any;
}

const wrapper = ({ children }: { children: React.ReactNode }) => <AuthProvider>{children}</AuthProvider>;

beforeEach(async () => {
  saved.clear();
  await saveToken(null);
});

it("restores a saved session on start", async () => {
  saved.set(AUTH_TOKEN_KEY, "tok");
  mockApi({ "/auth/me": [200, doctor] });
  const { result } = await renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.user).toEqual(doctor);
});

it("drops a saved session the API rejects", async () => {
  saved.set(AUTH_TOKEN_KEY, "expired");
  mockApi({ "/auth/me": [401, { detail: "Session expired" }] });
  const { result } = await renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.user).toBeNull();
  expect(result.current.sessionEnded).toBe(false); // nobody was at work in it
  expect(saved.has(AUTH_TOKEN_KEY)).toBe(false);
});

it("keeps the session when the server is unreachable at start", async () => {
  saved.set(AUTH_TOKEN_KEY, "tok");
  globalThis.fetch = jest.fn().mockRejectedValue(new TypeError("Network request failed")) as any;
  const { result } = await renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(saved.get(AUTH_TOKEN_KEY)).toBe("tok");
});

it("signs in with a Google ID token and stores the session", async () => {
  mockApi({ "/auth/google": [200, { session_token: "new", user: doctor }] });
  const { result } = await renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(result.current.loading).toBe(false));
  await act(() => result.current.signInWithIdToken("google-id-token"));
  expect(result.current.user).toEqual(doctor);
  expect(saved.get(AUTH_TOKEN_KEY)).toBe("new");
});

it("signs out when any later request gets a 401", async () => {
  saved.set(AUTH_TOKEN_KEY, "tok");
  mockApi({
    "/auth/me": [200, doctor],
    "/patients": [401, { detail: "Session expired" }],
    "/auth/google": [200, { session_token: "new", user: doctor }],
  });
  const { result } = await renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(result.current.user).toEqual(doctor));
  await act(async () => {
    await Promise.allSettled([apiFetch("/patients"), apiFetch("/patients")]); // the second one finds nobody signed in
    await expect(apiFetch("/patients")).rejects.toMatchObject({ status: 401 });
  });
  expect(result.current.user).toBeNull();
  expect(result.current.sessionEnded).toBe(true); // the sign-in page says that unsaved changes are lost
  expect(saved.has(AUTH_TOKEN_KEY)).toBe(false);

  await act(() => result.current.signInWithIdToken("google-id-token"));
  expect(result.current.sessionEnded).toBe(false);
});

it("signs out locally even if the logout call fails", async () => {
  saved.set(AUTH_TOKEN_KEY, "tok");
  mockApi({ "/auth/me": [200, doctor], "/auth/logout": [500, { detail: "boom" }] });
  const { result } = await renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(result.current.user).toEqual(doctor));
  await act(() => result.current.signOut());
  expect(result.current.user).toBeNull();
  expect(result.current.sessionEnded).toBe(false); // the doctor ended it, after Profile asked
  expect(saved.has(AUTH_TOKEN_KEY)).toBe(false);
});

it("signs out at once on a slow server, and its late answer does not sign the next doctor out", async () => {
  saved.set(AUTH_TOKEN_KEY, "tok");
  mockApi({ "/auth/me": [200, doctor], "/auth/google": [200, { session_token: "new", user: { user_id: "u2" } }] });
  const { result } = await renderHook(() => useAuth(), { wrapper });
  await waitFor(() => expect(result.current.user).toEqual(doctor));
  keepUnsaved({
    record: "exam/e1",
    label: "Examination",
    href: "/history/e1/exam",
    value: "Murmur",
    send: async () => false,
    open: false,
    failed: true,
    refused: false,
  });

  const others = globalThis.fetch;
  let answer!: () => void;
  const logout = jest.fn();
  globalThis.fetch = jest.fn((url: string, init: RequestInit) => {
    if (!url.endsWith("/auth/logout")) return others(url, init);
    logout((init.headers as Record<string, string>).Authorization);
    return new Promise(
      (resolve) => (answer = () => resolve({ ok: false, status: 401, json: async () => ({}) } as any)),
    );
  }) as any;
  await act(async () => void result.current.signOut());
  expect(result.current.user).toBeNull();
  expect(saved.has(AUTH_TOKEN_KEY)).toBe(false);
  expect(logout.mock.calls).toEqual([["Bearer tok"]]); // the server ends that session
  expect(takeUnsaved("exam/e1")).toEqual([]);

  await act(() => result.current.signInWithIdToken("google-id-token"));
  await act(async () => answer());
  expect(result.current.user).toEqual({ user_id: "u2" });
  expect(saved.get(AUTH_TOKEN_KEY)).toBe("new");
});
