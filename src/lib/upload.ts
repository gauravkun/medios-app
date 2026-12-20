import { Platform } from "react-native";
import { fetch as expoFetch } from "expo/fetch";

import { apiRequest } from "@/lib/api";

// Uploads of up to ~20 MB can outlast the normal request timeout on a slow connection.
const UPLOAD_TIMEOUT_MS = 5 * 60_000;

/** Multipart upload that works on web and on real devices (no RN FormDataPart objects). */
export async function uploadForm<T = any>(
  path: string,
  file: { uri: string; name: string },
  fields: Record<string, string> = {},
): Promise<T> {
  // expo/fetch reads local file URIs as blobs on native; the browser's fetch does it on web.
  const fetchImpl = (Platform.OS === "web" ? fetch : expoFetch) as (
    url: string,
    init?: RequestInit,
  ) => Promise<Response>;
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => form.append(k, v));
  const blob = await (await fetchImpl(file.uri)).blob();
  form.append("file", blob, file.name);
  const res = await apiRequest(path, { method: "POST", body: form, timeoutMs: UPLOAD_TIMEOUT_MS, fetchImpl });
  return res.json();
}
