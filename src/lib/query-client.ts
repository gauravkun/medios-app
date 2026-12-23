// One QueryClient for the whole app; the provider in app/_layout.tsx uses
// this instance. Import it for cache calls outside components, for example
// queryClient.invalidateQueries or setQueryData in websocket or push
// handlers; inside components useQueryClient() returns this same instance.
import { QueryClient } from "@tanstack/react-query";

import { ApiError } from "@/lib/api";

// Retry network failures, timeouts and 5xx up to twice; a 4xx (auth, not found, validation) will
// fail the same way again, so show it at once.
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
  return failureCount < 2;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: shouldRetry },
    // By default a save made offline waits, with no error, until the browser is online again: the form stays locked as
    // "saving" and the text is lost on a reload. Send it anyway, so it fails at once and the doctor is told.
    mutations: { networkMode: "always" },
  },
});
