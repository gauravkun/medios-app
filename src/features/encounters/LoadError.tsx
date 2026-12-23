import { Button, EmptyState } from "@/components/ui";
import { errorText } from "./format";

/** A failed list must not look like an empty one. */
export function LoadError({
  what,
  error,
  onRetry,
  retrying,
}: {
  what: string;
  error: unknown;
  onRetry: () => unknown;
  retrying?: boolean;
}) {
  return (
    <EmptyState
      icon="alert-triangle"
      title={`Could not load ${what}`}
      subtitle={errorText(error)}
      cta={
        <Button
          title="Try again"
          icon="refresh-cw"
          variant="secondary"
          loading={retrying}
          onPress={onRetry}
          testID="load-error-retry"
        />
      }
      testID="load-error"
    />
  );
}
