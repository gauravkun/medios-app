jest.mock("@/config/env", () => ({ env: { backendUrl: "https://api.test", googleClientId: "" } }));
jest.mock("@/lib/storage", () => ({ storage: { secureGet: jest.fn().mockResolvedValue(null) } }));

import { apiFetch, setToken } from "@/lib/api";

const mockFetch = (status: number, body: unknown) =>
  (globalThis.fetch = jest.fn().mockResolvedValue({
    ok: status < 400,
    status,
    headers: { get: () => "application/json" },
    json: async () => body,
  }) as any);

describe("apiFetch", () => {
  beforeEach(() => setToken(null));

  it("calls the /api base URL and returns JSON", async () => {
    mockFetch(200, { ok: true });
    await expect(apiFetch("/health", { auth: false })).resolves.toEqual({ ok: true });
    expect((globalThis.fetch as jest.Mock).mock.calls[0][0]).toBe("https://api.test/api/health");
  });

  it("sends the bearer token when one is set", async () => {
    mockFetch(200, {});
    setToken("abc");
    await apiFetch("/auth/me");
    expect((globalThis.fetch as jest.Mock).mock.calls[0][1].headers.Authorization).toBe("Bearer abc");
  });

  it("surfaces the API error detail and status", async () => {
    mockFetch(401, { detail: "Session expired" });
    await expect(apiFetch("/auth/me", { auth: false })).rejects.toMatchObject({
      message: "Session expired",
      status: 401,
    });
  });

  it("joins validation errors into one message", async () => {
    mockFetch(422, { detail: [{ loc: ["body", "id_token"], msg: "field required" }] });
    await expect(apiFetch("/auth/google", { method: "POST", auth: false })).rejects.toThrow("id_token: field required");
  });
});
