import { Platform } from "react-native";
import { fetch as expoFetch } from "expo/fetch";
import { BASE, getToken } from "@/lib/api";

/** Multipart upload that works on web and on real devices (no RN FormDataPart objects). */
export async function uploadForm<T = any>(
  path: string,
  file: { uri: string; name: string; mimeType?: string },
  fields: Record<string, string>,
): Promise<T> {
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => form.append(k, v));
  const blob = Platform.OS === "web" ? await (await fetch(file.uri)).blob() : await (await expoFetch(file.uri)).blob();
  form.append("file", blob as any, file.name);
  const token = getToken();
  const doFetch: any = Platform.OS === "web" ? fetch : expoFetch;
  const res = await doFetch(`${BASE}${path}`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  if (!res.ok) {
    let detail = `Upload failed (${res.status})`;
    try {
      detail = (await res.json()).detail || detail;
    } catch {}
    const err: any = new Error(detail);
    err.status = res.status;
    throw err;
  }
  return res.json();
}
