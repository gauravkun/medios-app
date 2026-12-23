// All unfinished encounters of the signed-in doctor, newest first.
import { useCallback, useState } from "react";
import { RefreshControl, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { FlashList, type ListRenderItem } from "@shopify/flash-list";

import { AppHeader, EmptyState, Loading } from "@/components/ui";
import { useEncounters, useRefresh } from "@/features/encounters/hooks";
import type { HubEncounter } from "@/features/encounters/list";
import { LoadError } from "@/features/encounters/LoadError";
import { RemoveEncounterDialog } from "@/features/encounters/RemoveEncounterDialog";
import { EncounterRow, RowGap } from "@/features/encounters/rows";
import { backOrHub } from "@/features/history/back";
import { makeStyles } from "@/theme";
import { spacing } from "@/theme/tokens";

export default function UnfinishedEncounters() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [removing, setRemoving] = useState<HubEncounter | null>(null);
  const q = useEncounters("status=pending");
  const { refreshing, onRefresh } = useRefresh(q.refetch);

  const renderItem = useCallback<ListRenderItem<HubEncounter>>(
    ({ item }) => <EncounterRow encounter={item} showPatient onRemove={setRemoving} />,
    [],
  );
  const loadMore = () => {
    if (q.hasNextPage && !q.isFetching && !q.isFetchNextPageError) q.fetchNextPage();
  };

  return (
    <View style={styles.container}>
      <AppHeader
        title="Unfinished encounters"
        subtitle={q.data ? `${q.data.total} in total` : undefined}
        onBack={() => backOrHub(router)}
        testID="unfinished-header"
      />
      {q.isLoading ? (
        <Loading label="Loading encounters…" />
      ) : !q.data ? (
        <LoadError what="your encounters" error={q.error} onRetry={q.refetch} retrying={q.isFetching} />
      ) : (
        <FlashList
          data={q.data.encounters}
          keyExtractor={(e) => e.id}
          renderItem={renderItem}
          ItemSeparatorComponent={RowGap}
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + spacing.xxxl }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          onEndReached={loadMore}
          onEndReachedThreshold={0.5}
          ListEmptyComponent={
            <EmptyState
              icon="check-circle"
              title="No unfinished encounters"
              subtitle="Encounters you start stay here until you complete them."
              testID="unfinished-empty"
            />
          }
          ListFooterComponent={
            q.isFetchingNextPage ? (
              <Loading />
            ) : q.isFetchNextPageError ? (
              <LoadError what="more encounters" error={q.error} onRetry={q.fetchNextPage} />
            ) : null
          }
        />
      )}
      <RemoveEncounterDialog encounter={removing} onClose={() => setRemoving(null)} />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
}));
