// API client for MediOS. Reads the shared auth token and talks to the FastAPI
// backend at EXPO_PUBLIC_BACKEND_URL/api.
import { env } from "@/config/env";
import { storage } from "@/lib/storage";

const BASE = `${env.backendUrl}/api`;
export const AUTH_TOKEN_KEY = "medios_session_token";

let memToken: string | null = null;

export function setToken(t: string | null) {
  memToken = t;
}
export function getToken() {
  return memToken;
}

async function authHeader(): Promise<Record<string, string>> {
  if (!memToken) {
    memToken = await storage.secureGet<string | null>(AUTH_TOKEN_KEY, null);
  }
  return memToken ? { Authorization: `Bearer ${memToken}` } : {};
}

type Opts = { method?: string; body?: any; auth?: boolean };

export async function apiFetch<T = any>(path: string, opts: Opts = {}): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.auth !== false) Object.assign(headers, await authHeader());
  const res = await fetch(`${BASE}${path}`, {
    method: opts.method || "GET",
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const j = await res.json();
      detail = Array.isArray(j.detail)
        ? j.detail.map((e: any) => `${(e.loc || []).slice(-1)[0] || "field"}: ${e.msg}`).join("; ")
        : j.detail || detail;
    } catch {}
    const err: any = new Error(detail);
    err.status = res.status;
    throw err;
  }
  if (res.status === 204) return undefined as any;
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) return res.json();
  return (await res.text()) as any;
}

export function fileUrl(attachmentId: string) {
  return `${BASE}/files/${attachmentId}?token=${encodeURIComponent(memToken || "")}`;
}

export function pdfUrl(documentId: string) {
  return `${BASE}/documents/${documentId}/pdf?token=${encodeURIComponent(memToken || "")}`;
}

export { BASE };
