// Documents of one encounter: AI drafts made here, and the prescription document the API makes on completion.
import { useCallback } from "react";
import { RefreshControl, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { FlashList, type ListRenderItem } from "@shopify/flash-list";
import { useMutation, useQuery, useQueryClient, type RefetchOptions } from "@tanstack/react-query";

import { AppHeader, Button, Card, EmptyState, Loading } from "@/components/ui";
import { useToast } from "@/components/toast";
import { makeDocument, prescriptionNote, type DocumentItem } from "@/features/encounters/documents";
import { errorText, patientName } from "@/features/encounters/format";
import { useRefresh } from "@/features/encounters/hooks";
import { LoadError } from "@/features/encounters/LoadError";
import { DocumentRow, RowGap } from "@/features/encounters/rows";
import { backOrHub } from "@/features/history/back";
import { isLockedStatus, LockNotice } from "@/features/history/lock";
import { apiFetch } from "@/lib/api";
import { makeStyles } from "@/theme";
import { fs, spacing } from "@/theme/tokens";

type DocType = "full_history" | "discharge_summary";

export default function EncounterDocuments() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const { show } = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();

  const hub = useQuery({
    queryKey: ["clinical-encounter", id],
    queryFn: () => apiFetch<any>(`/clinical/encounters/${id}`),
  });
  const docs = useQuery({
    queryKey: ["documents", "encounter", id],
    queryFn: () => apiFetch<{ documents: DocumentItem[] }>(`/clinical/encounters/${id}/documents`),
  });
  const { refetch: refetchHub } = hub;
  const { refetch: refetchDocs } = docs;
  // In this order: opening the encounter makes the API finish a prescription document that failed earlier.
  const refetch = useCallback(
    async (options?: RefetchOptions) => {
      await refetchHub(options);
      await refetchDocs(options);
    },
    [refetchHub, refetchDocs],
  );
  const { refreshing, onRefresh } = useRefresh(refetch);

  const generate = useMutation({
    mutationFn: (doc_type: DocType) => makeDocument(`/clinical/encounters/${id}/documents`, { doc_type }),
    onSuccess: () => show("Draft ready. Review it before you use it.", "success"),
    onError: (e) => show(errorText(e), "error"),
    // Also after an error: a request that timed out here may still have made the document.
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["clinical-encounter", id] });
      for (const key of ["documents", "patient", "dashboard"]) qc.invalidateQueries({ queryKey: [key] });
    },
  });
  const making = generate.isPending ? generate.variables : null;

  const renderItem = useCallback<ListRenderItem<DocumentItem>>(({ item }) => <DocumentRow document={item} />, []);

  const header = (subtitle?: string) => (
    <AppHeader
      title="Documents"
      subtitle={subtitle}
      onBack={() => backOrHub(router, id)}
      testID="encounter-documents-header"
    />
  );

  if (!hub.data || !docs.data) {
    const failed = !hub.isLoading && !docs.isLoading;
    return (
      <View style={styles.container}>
        {header()}
        {failed ? (
          <LoadError
            what="the documents"
            error={hub.error ?? docs.error}
            onRetry={refetch}
            retrying={hub.isFetching || docs.isFetching}
          />
        ) : (
          <Loading label="Loading documents…" />
        )}
      </View>
    );
  }

  const status: string = hub.data.encounter.status;
  const locked = isLockedStatus(status);
  const documents = docs.data.documents;
  const afterLockPending = !!hub.data.after_lock_pending;
  // What is shown is from an earlier read, so a missing document does not mean that there is none.
  const outdated = hub.isError || docs.isError || hub.isPaused || docs.isPaused;
  const note = prescriptionNote(documents, { locked, addendumOpen: !!hub.data.open_addendum, afterLockPending });

  return (
    <View style={styles.container}>
      {header(patientName(hub.data.patient))}
      <FlashList
        data={documents}
        keyExtractor={(d) => d.id}
        renderItem={renderItem}
        ItemSeparatorComponent={RowGap}
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + spacing.xxxl }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        ListHeaderComponent={
          <View style={styles.top}>
            {locked ? (
              <LockNotice status={status} encounterId={id} />
            ) : (
              <Card style={styles.make}>
                <Text style={styles.title}>Make a draft</Text>
                <Text style={styles.text}>
                  AI writes the draft from what is recorded in this encounter. Review and correct it before you use it.
                </Text>
                <Button
                  title="Generate full history"
                  icon="book-open"
                  variant="secondary"
                  onPress={() => generate.mutate("full_history")}
                  loading={making === "full_history"}
                  disabled={!!making}
                  testID="generate-full-history"
                />
                <Button
                  title="Generate discharge summary"
                  icon="log-out"
                  variant="secondary"
                  onPress={() => generate.mutate("discharge_summary")}
                  loading={making === "discharge_summary"}
                  disabled={!!making}
                  testID="generate-discharge-summary"
                />
                {making ? (
                  <Text style={styles.text} accessibilityLiveRegion="polite" testID="generate-progress">
                    Writing the {making === "full_history" ? "full history" : "discharge summary"}. This can take a few
                    minutes.
                  </Text>
                ) : generate.isError ? (
                  <Text style={styles.error} accessibilityRole="alert" testID="generate-error">
                    {errorText(generate.error)}
                  </Text>
                ) : null}
              </Card>
            )}
            {outdated ? (
              <>
                <Text style={styles.error} accessibilityRole="alert" testID="documents-outdated">
                  Could not refresh. This list may be out of date.
                </Text>
                <Button
                  title="Try again"
                  icon="refresh-cw"
                  variant="secondary"
                  onPress={onRefresh}
                  loading={refreshing}
                  testID="documents-retry"
                />
              </>
            ) : note ? (
              <Text style={styles.text} testID="prescription-document-note">
                {note}
              </Text>
            ) : null}
            {locked && afterLockPending && !outdated ? (
              // The web has no pull-to-refresh.
              <Button
                title="Check again"
                icon="refresh-cw"
                variant="secondary"
                onPress={onRefresh}
                loading={refreshing}
                testID="check-again"
              />
            ) : null}
          </View>
        }
        ListEmptyComponent={
          outdated ? null : <EmptyState icon="file-text" title="No documents yet" testID="encounter-documents-empty" />
        }
      />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  top: { gap: spacing.md, marginBottom: spacing.md },
  make: { gap: spacing.md },
  title: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },
  text: { color: colors.onSurfaceTertiary, fontSize: fs.base, lineHeight: 20 },
  error: { color: colors.error, fontSize: fs.base, fontWeight: "600" },
}));
