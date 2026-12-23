import { isApiSlow } from "@/lib/api";
import { uploadForm } from "@/lib/upload";

jest.mock("@/config/env", () => ({ env: { backendUrl: "https://api.test", googleClientId: "" } }));
jest.mock("expo/fetch", () => ({ fetch: (...args: unknown[]) => (globalThis.fetch as any)(...args) }));
jest.mock("@/lib/storage", () => ({ storage: { secureGet: async () => null } }));

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it("ends at the time limit when the answer starts but its body never arrives", async () => {
  globalThis.fetch = jest.fn(async (_url: string, init: RequestInit) => ({
    ok: true,
    status: 200,
    json: () =>
      new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted")))),
  })) as any;
  const settled = jest.fn();
  uploadForm("/upload", { uri: "", name: "ecg.jpg", file: new Blob(["x"]) as File }).then(settled, settled);
  await jest.advanceTimersByTimeAsync(5 * 60_000 - 1);
  expect(settled).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(1);
  expect(settled).toHaveBeenCalledWith(
    expect.objectContaining({ status: 0, message: expect.stringContaining("too long") }),
  );
  expect(isApiSlow()).toBe(false);
});
