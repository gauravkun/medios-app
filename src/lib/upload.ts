import { Platform } from "react-native";
import { fetch as expoFetch } from "expo/fetch";

import { apiRequest } from "@/lib/api";

// Uploads of up to ~20 MB can outlast the normal request timeout on a slow connection.
const UPLOAD_TIMEOUT_MS = 5 * 60_000;

/**
 * A picked file. `file` is the picker's own `asset.file`: set on web, undefined on a phone. It is not optional, because
 * leaving it out breaks uploads only on the live site (see uploadForm).
 */
export type UploadFile = { uri: string; name: string; file: File | undefined };

/** Multipart upload that works on web and on real devices (no RN FormDataPart objects). */
export async function uploadForm<T = any>(
  path: string,
  file: UploadFile,
  fields: Record<string, string> = {},
): Promise<T> {
  // expo/fetch reads local file URIs as blobs on native; the browser's fetch does it on web.
  const fetchImpl = (Platform.OS === "web" ? fetch : expoFetch) as (
    url: string,
    init?: RequestInit,
  ) => Promise<Response>;
  const form = new FormData();
  Object.entries(fields).forEach(([k, v]) => form.append(k, v));
  // On web the uri is a blob: address, which the Content-Security-Policy (public/_headers) does not let us fetch.
  const blob = file.file ?? (await (await fetchImpl(file.uri)).blob());
  form.append("file", blob, file.name);
  const request = { method: "POST", body: form, timeoutMs: UPLOAD_TIMEOUT_MS, fetchImpl };
  return apiRequest<T>(path, request, (res) => res.json());
}
