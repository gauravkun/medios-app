// Validated public env. Expo inlines `process.env.EXPO_PUBLIC_*` at build time, and only when
// written out literally, so each variable is read by name here.
function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`Missing ${name}. Copy .env.example to .env.local and set it.`);
  return value;
}

export const env = {
  backendUrl: required("EXPO_PUBLIC_BACKEND_URL", process.env.EXPO_PUBLIC_BACKEND_URL).replace(/\/+$/, ""),
  googleClientId: process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID ?? "",
} as const;
