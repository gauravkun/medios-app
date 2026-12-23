import type { useRouter } from "expo-router";

/** Header back. After a web reload there is no history, so go to the encounter, or Home when there is none. */
export function backOrHub(router: ReturnType<typeof useRouter>, encounterId?: string) {
  if (router.canGoBack()) router.back();
  else router.replace(encounterId ? `/history/${encounterId}` : "/(tabs)");
}
