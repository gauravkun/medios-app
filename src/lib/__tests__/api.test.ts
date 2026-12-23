import { Platform } from "react-native";

import {
  AUTH_TOKEN_KEY,
  apiFetch,
  saveToken,
  isApiSlow,
  SLOW_MS,
  TIMEOUT_MS,
  setUnauthorizedHandler,
  pdfLink,
  ApiError,
} from "@/lib/api";
import { shouldRetry } from "@/lib/query-client";
import { uploadForm } from "@/lib/upload";

// jest.mock calls are hoisted above the imports by babel-jest.
jest.mock("@/config/env", () => ({ env: { backendUrl: "https://api.test", googleClientId: "" } }));
// Route expo/fetch (used for uploads on native) through the same global fetch mock.
jest.mock("expo/fetch", () => ({ fetch: (...args: unknown[]) => (globalThis.fetch as any)(...args) }));
jest.mock("@/lib/storage", () => ({
  storage: {
    secureGet: jest.fn().mockResolvedValue(null),
    secureSet: jest.fn().mockResolvedValue(true),
    secureRemove: jest.fn().mockResolvedValue(true),
  },
}));

const mockFetch = (status: number, body: unknown) =>
  (globalThis.fetch = jest.fn().mockResolvedValue({
    ok: status < 400,
    status,
    headers: { get: () => "application/json" },
    json: async () => body,
  }) as any);

describe("apiFetch", () => {
  beforeEach(() => saveToken(null));

  it("calls the /api base URL and returns JSON", async () => {
    mockFetch(200, { ok: true });
    await expect(apiFetch("/health", { auth: false })).resolves.toEqual({ ok: true });
    expect((globalThis.fetch as jest.Mock).mock.calls[0][0]).toBe("https://api.test/api/health");
  });

  it("sends the bearer token when one is set", async () => {
    mockFetch(200, {});
    await saveToken("abc");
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

describe("session expiry", () => {
  afterEach(() => setUnauthorizedHandler(null));

  it("calls the unauthorized handler on a 401 from an authenticated call", async () => {
    const handler = jest.fn();
    setUnauthorizedHandler(handler);
    mockFetch(401, { detail: "Session expired" });
    await expect(apiFetch("/patients")).rejects.toMatchObject({ status: 401 });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("ignores 401s from unauthenticated calls such as sign-in", async () => {
    const handler = jest.fn();
    setUnauthorizedHandler(handler);
    mockFetch(401, { detail: "Invalid Google sign-in" });
    await expect(apiFetch("/auth/google", { method: "POST", auth: false })).rejects.toThrow();
    expect(handler).not.toHaveBeenCalled();
  });

  it.each([200, 401])("drops the answer (%s) to a request of an earlier session", async (status) => {
    const handler = jest.fn();
    setUnauthorizedHandler(handler);
    await saveToken("doctor-a");
    let answer!: (r: unknown) => void;
    globalThis.fetch = jest.fn(() => new Promise((resolve) => (answer = resolve))) as unknown as typeof fetch;
    const late = apiFetch("/patients/p1");
    await Promise.resolve();
    await saveToken("doctor-b");
    answer({
      ok: status < 400,
      status,
      headers: { get: () => "application/json" },
      json: async () => ({ first_name: "Asha", detail: "Session expired" }),
    });
    await expect(late).rejects.toMatchObject({ status: 401, message: "Your session ended. Please sign in again." });
    expect(handler).not.toHaveBeenCalled(); // doctor B stays signed in
    await saveToken(null);
  });

  it("a request sent after sign-out does not sign the next doctor out", async () => {
    const handler = jest.fn();
    setUnauthorizedHandler(handler);
    await saveToken(null);
    let answer!: (r: unknown) => void;
    globalThis.fetch = jest.fn(() => new Promise((resolve) => (answer = resolve))) as unknown as typeof fetch;
    const late = apiFetch("/exam", { method: "PUT", body: {} });
    await Promise.resolve();
    await saveToken("doctor-b");
    answer({ ok: false, status: 401, headers: { get: () => null }, json: async () => ({ detail: "Not signed in" }) });
    await expect(late).rejects.toMatchObject({ status: 401 });
    expect(handler).not.toHaveBeenCalled();
    await saveToken(null);
  });

  it("does not sign out on other errors", async () => {
    const handler = jest.fn();
    setUnauthorizedHandler(handler);
    mockFetch(403, { detail: "Forbidden" });
    await expect(apiFetch("/admin/users")).rejects.toThrow();
    expect(handler).not.toHaveBeenCalled();
  });
});

describe("two browser tabs", () => {
  const kept: Record<string, string> = {};
  const os = Platform.OS;
  const before = window.localStorage;
  beforeEach(() => {
    Platform.OS = "web";
    const localStorage = {
      getItem: (k: string) => kept[k] ?? null,
      setItem: (k: string, v: string) => (kept[k] = v),
      removeItem: (k: string) => delete kept[k],
    };
    Object.defineProperty(window, "localStorage", { configurable: true, value: localStorage });
    setUnauthorizedHandler(() => void saveToken(null)); // as AuthProvider does
  });
  afterEach(() => {
    Platform.OS = os;
    Object.defineProperty(window, "localStorage", { configurable: true, value: before });
    setUnauthorizedHandler(null);
  });

  it("the old tab's 401 keeps the session of the next doctor, and does not use it", async () => {
    await saveToken("doctor-a");
    kept[AUTH_TOKEN_KEY] = "doctor-b"; // signed in on the other tab
    mockFetch(401, { detail: "Session expired" });
    await expect(apiFetch("/patients")).rejects.toMatchObject({ status: 401 });
    expect(kept[AUTH_TOKEN_KEY]).toBe("doctor-b");
    await expect(apiFetch("/patients")).rejects.toMatchObject({ status: 401 });
    const headers = (globalThis.fetch as jest.Mock).mock.calls.map(([, init]) => init.headers.Authorization);
    expect(headers).toEqual(["Bearer doctor-a", undefined]);
  });

  it("removes its own session", async () => {
    await saveToken("doctor-a");
    await saveToken(null);
    expect(kept).toEqual({});
  });
});

describe("signed links", () => {
  it("asks the API for a signed link and never puts the session token in the URL", async () => {
    await saveToken("secret-session");
    mockFetch(200, { url: "/api/signed/documents/d1/pdf?uid=u1&exp=1&sig=s" });
    const url = await pdfLink("d1");
    const [calledUrl, init] = (globalThis.fetch as jest.Mock).mock.calls[0];
    expect(calledUrl).toBe("https://api.test/api/documents/d1/pdf-link");
    expect(init.method).toBe("POST");
    expect(url).toBe("https://api.test/api/signed/documents/d1/pdf?uid=u1&exp=1&sig=s");
    expect(url).not.toContain("secret-session");
  });
});

describe("slow request tracking", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("flags the API as slow only while a request outlives SLOW_MS", async () => {
    let finish!: (v: unknown) => void;
    globalThis.fetch = jest.fn().mockReturnValue(
      new Promise((r) => {
        finish = r;
      }),
    ) as any;
    const p = apiFetch("/auth/me", { auth: false });
    expect(isApiSlow()).toBe(false);
    jest.advanceTimersByTime(SLOW_MS + 1);
    expect(isApiSlow()).toBe(true);
    finish({ ok: true, status: 200, headers: { get: () => "application/json" }, json: async () => ({}) });
    await p;
    expect(isApiSlow()).toBe(false);
  });
});

describe("timeout", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("aborts a request that outlives TIMEOUT_MS with a readable error", async () => {
    globalThis.fetch = jest.fn(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted")))),
    ) as any;
    const p = apiFetch("/patients");
    const assertion = expect(p).rejects.toMatchObject({ status: 0, message: expect.stringContaining("too long") });
    await jest.advanceTimersByTimeAsync(TIMEOUT_MS + 1);
    await assertion;
    expect(isApiSlow()).toBe(false);
  });
});

describe("an answer whose body never arrives", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it.each([
    [200, { status: 0, message: expect.stringContaining("too long") }],
    [409, { status: 409 }],
  ])("ends at the time limit (%s)", async (status, error) => {
    globalThis.fetch = jest.fn(async (_url: string, init: RequestInit) => ({
      ok: status < 400,
      status,
      headers: { get: () => "application/json" },
      json: () =>
        new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted")))),
    })) as any;
    const settled = jest.fn();
    apiFetch("/patients").then(settled, settled);
    await jest.advanceTimersByTimeAsync(TIMEOUT_MS + 1);
    expect(settled).toHaveBeenCalledWith(expect.objectContaining(error));
    expect(isApiSlow()).toBe(false);
  });
});

describe("uploadForm", () => {
  it("posts multipart data with the bearer token and no JSON content type", async () => {
    await saveToken("tok");
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({ blob: async () => new Blob(["x"]) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ id: "att1" }) });
    globalThis.fetch = fetchMock as any;
    await expect(
      uploadForm("/upload?patient_id=p1", { uri: "file:///ecg.jpg", name: "ecg.jpg", file: undefined }),
    ).resolves.toEqual({
      id: "att1",
    });
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe("https://api.test/api/upload?patient_id=p1");
    expect(init.headers).toEqual({ Authorization: "Bearer tok" });
    expect(init.body).toBeInstanceOf(FormData);
  });

  it("sends the browser's own file on web: the site's security policy blocks fetching a blob: address", async () => {
    mockFetch(200, { id: "att1" });
    const file = new Blob(["x"]) as File;
    await uploadForm("/upload", { uri: "blob:https://app.test/1", name: "rx.pdf", file });
    const urls = (globalThis.fetch as jest.Mock).mock.calls.map(([url]) => url);
    expect(urls).toEqual(["https://api.test/api/upload"]);
  });
});

describe("shouldRetry", () => {
  it("does not retry client errors", () => {
    expect(shouldRetry(0, new ApiError("Not found", 404))).toBe(false);
    expect(shouldRetry(0, new ApiError("Session expired", 401))).toBe(false);
  });

  it("retries network errors, timeouts and server errors at most twice", () => {
    expect(shouldRetry(0, new Error("network"))).toBe(true);
    expect(shouldRetry(1, new ApiError("timeout", 0))).toBe(true);
    expect(shouldRetry(1, new ApiError("Bad gateway", 502))).toBe(true);
    expect(shouldRetry(2, new ApiError("Bad gateway", 502))).toBe(false);
  });
});
