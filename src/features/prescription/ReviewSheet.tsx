// Review of the medicines read from a photo or PDF. Nothing is added until the doctor has ticked it.
import { memo, useCallback, useMemo, useState } from "react";
import { Platform, Text, View } from "react-native";
import * as WebBrowser from "expo-web-browser";
import { FlashList } from "@shopify/flash-list";

import { useToast } from "@/components/toast";
import { Button, Card, EmptyState, Loading } from "@/components/ui";
import { errorText } from "@/features/encounters/format";
import { fileLink } from "@/lib/api";
import { makeStyles } from "@/theme";
import { fs, spacing } from "@/theme/tokens";
import { usePrescription, usePrescriptionWrites, type useReadPrescription } from "./api";
import { Tick } from "./controls";
import { ADD_MAX, choiceIssue, readWarnings, toBody, toDraft, toForm, type Draft } from "./medicine";
import { MedicineFields } from "./MedicineFields";
import { Sheet, SheetError, useStillOpen } from "./Sheet";

const DraftRow = memo(function DraftRow({
  draft,
  issue,
  disabled,
  onChange,
}: {
  draft: Draft;
  issue: string | null;
  disabled: boolean;
  onChange: (key: string, patch: Partial<Draft>) => void;
}) {
  const styles = useStyles();
  return (
    <Card style={styles.card} testID={`draft-${draft.key}`}>
      {draft.brand ? <Text style={styles.muted}>Brand read: {draft.brand}</Text> : null}
      {draft.notRead.length ? (
        <Text style={styles.warning} testID={`draft-${draft.key}-not-read`}>
          Not read: {draft.notRead.join(", ")}
        </Text>
      ) : null}
      <MedicineFields
        form={draft.form}
        onChange={(form) => onChange(draft.key, { form })}
        notRead={draft.notRead}
        disabled={disabled}
        testID={`draft-${draft.key}`}
      />
      {issue ? <Text style={styles.warning}>{issue}</Text> : null}
      <Tick
        label="I checked this against the original. Add it."
        checked={draft.checked}
        onPress={() => onChange(draft.key, { checked: !draft.checked })}
        disabled={disabled}
        testID={`draft-${draft.key}-check`}
      />
    </Card>
  );
});

export function ReviewSheet({
  encounterId,
  read,
  onClose,
}: {
  encounterId: string;
  read: ReturnType<typeof useReadPrescription>;
  onClose: () => void;
}) {
  const styles = useStyles();
  const toast = useToast();
  const { data: prescription } = usePrescription(encounterId);
  const { add } = usePrescriptionWrites(encounterId);
  const busy = add.isPending;
  const stillOpen = useStillOpen();
  const [error, setError] = useState<string | null>(null);

  const asRead = useMemo(() => (read.data?.medications ?? []).map(toDraft), [read.data]);
  const [edited, setEdited] = useState<Draft[] | null>(null);
  const drafts = edited ?? asRead;
  const change = useCallback(
    (key: string, patch: Partial<Draft>) =>
      setEdited((now) => (now ?? asRead).map((d) => (d.key === key ? { ...d, ...patch } : d))),
    [asRead],
  );

  const onPrescription = (prescription?.items ?? []).map(toForm);
  const rows = drafts.map((draft) => ({ draft, issue: choiceIssue(draft, drafts, onPrescription) }));
  const checked = drafts.filter((d) => d.checked);
  const renderRow = useCallback(
    ({ item }: { item: (typeof rows)[number] }) => (
      <DraftRow draft={item.draft} issue={item.issue?.text ?? null} disabled={busy} onChange={change} />
    ),
    [change, busy],
  );

  const save = async () => {
    if (rows.some((r) => r.draft.checked && r.issue?.blocks))
      return setError("Correct the ticked medicines that have a warning, or untick them.");
    if (checked.length > ADD_MAX) return setError(`Add at most ${ADD_MAX} medicines at a time.`);
    setError(null);
    try {
      await add.mutateAsync(checked.map((d) => toBody(d.form, { source: "photo" })));
      toast.show(checked.length === 1 ? "Medicine added" : `${checked.length} medicines added`, "success");
      // Medicines that were not ticked stay here, so none is dropped without the doctor deciding.
      if (!stillOpen.current) return;
      if (checked.length === drafts.length) onClose();
      else setEdited((now) => (now ?? asRead).filter((d) => !checked.some((c) => c.key === d.key)));
    } catch (e) {
      setError(errorText(e));
    }
  };

  const openOriginal = async () => {
    // On web, open the tab before awaiting the link so popup blockers still see the user's click.
    const tab = Platform.OS === "web" ? window.open("", "_blank") : null;
    if (tab) tab.opener = null;
    try {
      const url = await fileLink(read.data!.attachmentId);
      if (tab) tab.location.href = url;
      else await WebBrowser.openBrowserAsync(url);
    } catch (e) {
      tab?.close();
      setError(errorText(e));
    }
  };

  if (!read.data) {
    return (
      <Sheet title="Read prescription" unsaved={null} onClose={onClose} testID="review-sheet">
        {read.isError ? (
          <View style={styles.failed}>
            <SheetError message={errorText(read.error)} />
            <Button
              title="Try again"
              icon="refresh-cw"
              onPress={() => read.mutate(read.variables)}
              testID="read-retry"
            />
          </View>
        ) : (
          <Loading label="Uploading and reading. This can take a minute." />
        )}
      </Sheet>
    );
  }

  return (
    <Sheet
      title="Check medicines"
      unsaved={drafts.length ? `Not on the prescription yet: ${drafts.length} read from the original.` : null}
      busy={busy}
      onClose={onClose}
      testID="review-sheet"
      footer={
        <>
          <SheetError message={error} />
          {drafts.length ? (
            <Button
              title={checked.length ? `Add checked medicines (${checked.length})` : "Tick the medicines you checked"}
              icon="check"
              onPress={save}
              disabled={!checked.length}
              loading={busy}
              testID="review-add"
            />
          ) : (
            <Button title="Close" variant="secondary" onPress={onClose} testID="review-close" />
          )}
        </>
      }
    >
      <FlashList
        data={rows}
        keyExtractor={rowKey}
        renderItem={renderRow}
        ItemSeparatorComponent={Gap}
        // A recycled row would keep the text cursor, so typing could land in another medicine.
        maxItemsInRecyclePool={0}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.ai} role="alert">
              Read by AI. Check every medicine against the original.
            </Text>
            {readWarnings(read.data).map((w) => (
              <Text key={w} style={styles.error} role="alert" testID="review-missed">
                {w}
              </Text>
            ))}
            <Button
              title="Open the original"
              icon="external-link"
              variant="secondary"
              onPress={openOriginal}
              testID="review-original"
            />
          </View>
        }
        ListEmptyComponent={
          <EmptyState
            icon="file-minus"
            title="No medicines were read"
            subtitle="The original may still list some. Check it and add them by hand, or try a clearer photo."
            testID="review-empty"
          />
        }
      />
    </Sheet>
  );
}

const rowKey = (row: { draft: Draft }) => row.draft.key;
const Gap = () => <View style={{ height: spacing.md }} />;

const useStyles = makeStyles((colors) => ({
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  header: { gap: spacing.md, marginBottom: spacing.md },
  failed: { flex: 1, justifyContent: "center", gap: spacing.lg, padding: spacing.xl },
  card: { gap: spacing.md },
  ai: { color: colors.warning, fontSize: fs.base, fontWeight: "700", lineHeight: 20 },
  warning: { color: colors.warning, fontSize: fs.base, fontWeight: "600", lineHeight: 20 },
  error: { color: colors.error, fontSize: fs.base, fontWeight: "600", lineHeight: 20 },
  muted: { color: colors.muted, fontSize: fs.base },
}));
