// API client for MediOS. Owns the session token and talks to the FastAPI backend at
// EXPO_PUBLIC_BACKEND_URL/api. Every request goes through `apiRequest`.
import { Platform } from "react-native";

import { env } from "@/config/env";
import { storage } from "@/lib/storage";
import type { components } from "@/lib/api-types.gen";

const BASE = `${env.backendUrl}/api`;
export const AUTH_TOKEN_KEY = "medios_session_token";

// ---- Session token: the only place that reads or writes it ----
// Web stores the raw token in localStorage (existing sessions use that format); native uses SecureStore.
// shortcut: localStorage is readable by any script on the page; move to an HttpOnly cookie once app and
// API share a domain (TODO.md, "Session in an HttpOnly cookie").
// undefined: not read from storage yet. null: signed out in this tab, even if another tab has stored a newer session.
let memToken: string | null | undefined;

export async function loadToken(): Promise<string | null> {
  if (Platform.OS === "web") {
    try {
      memToken = window.localStorage.getItem(AUTH_TOKEN_KEY);
    } catch {
      memToken = null;
    }
  } else {
    memToken = await storage.secureGet<string | null>(AUTH_TOKEN_KEY, null);
  }
  return memToken;
}

export async function saveToken(token: string | null): Promise<void> {
  const own = memToken;
  memToken = token;
  if (Platform.OS === "web") {
    try {
      if (token) window.localStorage.setItem(AUTH_TOKEN_KEY, token);
      // In another tab the next doctor may have signed in since.
      else if (window.localStorage.getItem(AUTH_TOKEN_KEY) === own) window.localStorage.removeItem(AUTH_TOKEN_KEY);
    } catch {}
  } else if (token) {
    await storage.secureSet(AUTH_TOKEN_KEY, token);
  } else {
    await storage.secureRemove(AUTH_TOKEN_KEY);
  }
}

// ---- Slow-server banner ----
// Render's free tier sleeps when idle and the first request can take ~60 s. Track requests that
// outlive SLOW_MS so the UI can tell the user the server is waking up instead of looking frozen.
export const SLOW_MS = 4000;
let slowCount = 0;
const slowListeners = new Set<() => void>();
export function subscribeApiSlow(listener: () => void) {
  slowListeners.add(listener);
  return () => {
    slowListeners.delete(listener);
  };
}
export function isApiSlow() {
  return slowCount > 0;
}
function setSlow(delta: number) {
  slowCount += delta;
  slowListeners.forEach((l) => l());
}

// ---- Session expiry ----
// A 401 on an authenticated call means the session expired or was revoked. AuthProvider registers
// this so any screen's failed request signs the user out instead of leaving them stuck.
let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

// ---- Errors ----
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function toApiError(res: Response): Promise<ApiError> {
  let detail = `Request failed (${res.status})`;
  try {
    const j = await res.json();
    if (Array.isArray(j.detail)) {
      detail = j.detail
        .map((e: { loc?: (string | number)[]; msg?: string }) => `${(e.loc || []).slice(-1)[0] || "field"}: ${e.msg}`)
        .join("; ");
    } else if (typeof j.detail === "string") {
      detail = j.detail;
    }
  } catch {}
  return new ApiError(detail, res.status);
}

// ---- Requests ----
// Long enough for a Render cold start (~60 s); uploads pass a longer limit.
export const TIMEOUT_MS = 90_000;
// The API gives the AI up to three tries of 90 seconds. Giving up sooner than that leads the doctor to try again, and
// both requests then make a document, a summary or an ECG reading.
export const AI_TIMEOUT_MS = 5 * 60_000;

type RequestOpts = {
  method?: string;
  headers?: Record<string, string>;
  body?: BodyInit;
  auth?: boolean;
  timeoutMs?: number;
  fetchImpl?: (url: string, init: RequestInit) => Promise<Response>;
};

/**
 * One path for every API call: auth header, slow banner, timeout, 401 sign-out and readable errors. The body of a good
 * answer is taken in by `read`, so that the time limit covers it as well.
 */
export async function apiRequest<T = Response>(
  path: string,
  opts: RequestOpts = {},
  read: (res: Response) => Promise<T> = async (res) => res as T,
): Promise<T> {
  const auth = opts.auth !== false;
  const token = !auth ? null : memToken === undefined ? await loadToken() : memToken;
  const headers = { ...opts.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  const controller = new AbortController();
  const abortTimer = setTimeout(() => controller.abort(), opts.timeoutMs ?? TIMEOUT_MS);
  let slow = false;
  const slowTimer = setTimeout(() => {
    slow = true;
    setSlow(1);
  }, SLOW_MS);
  try {
    const res = await (opts.fetchImpl ?? fetch)(`${BASE}${path}`, {
      method: opts.method || "GET",
      headers,
      body: opts.body,
      signal: controller.signal,
    });
    const body = res.ok ? await read(res) : undefined;
    // The answer to a request of an earlier session says nothing about this one, and must not reach the next doctor.
    if (auth && token !== memToken) throw new ApiError("Your session ended. Please sign in again.", 401);
    if (!res.ok) {
      if (auth && res.status === 401) onUnauthorized?.();
      throw await toApiError(res);
    }
    return body as T;
  } catch (e) {
    if (controller.signal.aborted && !(e instanceof ApiError))
      throw new ApiError("The server took too long to respond. Please try again.", 0);
    throw e;
  } finally {
    clearTimeout(abortTimer);
    clearTimeout(slowTimer);
    if (slow) setSlow(-1);
  }
}

type Opts = { method?: string; body?: unknown; auth?: boolean; timeoutMs?: number };

/** JSON request; returns the parsed body (or text, or undefined for 204). */
export async function apiFetch<T = any>(path: string, opts: Opts = {}): Promise<T> {
  const request = {
    method: opts.method,
    auth: opts.auth,
    headers: { "Content-Type": "application/json" },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    timeoutMs: opts.timeoutMs,
  };
  return apiRequest<T>(path, request, async (res) => {
    if (res.status === 204) return undefined as T;
    const ct = res.headers.get("content-type") || "";
    if (ct.includes("application/json")) return res.json();
    return (await res.text()) as T;
  });
}

// Files and PDFs open from a plain link, so ask the API for a short-lived signed one instead of
// putting the session token in the URL (medios-api ADR-015/016; links live ~120 s).
async function signedLink(path: string): Promise<string> {
  const { url } = await apiFetch<{ url: string }>(path, { method: "POST" });
  return `${env.backendUrl}${url}`;
}

export const fileLink = (attachmentId: string) => signedLink(`/files/${attachmentId}/link`);
export const pdfLink = (documentId: string) => signedLink(`/documents/${documentId}/pdf-link`);

// Request bodies as the API declares them (generated from medios-api's OpenAPI snapshot by
// `bun run api:types`). Use with `satisfies` so a renamed or extra field fails the typecheck
// instead of a 422 at runtime. Responses are not in the schema yet.
export type ApiBody<K extends keyof components["schemas"]> = components["schemas"][K];
