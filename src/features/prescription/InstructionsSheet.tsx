// Choose general instructions from condition sets, edit their wording and add own lines.
import { memo, useCallback, useRef, useState } from "react";
import { Text, View } from "react-native";
import { FlashList } from "@shopify/flash-list";

import { Badge, Button, Chip, Field, Loading } from "@/components/ui";
import { errorText } from "@/features/encounters/format";
import { makeStyles } from "@/theme";
import { fs, spacing } from "@/theme/tokens";
import { useInstructionBundles, type usePrescriptionWrites } from "./api";
import { IconAction, Tick } from "./controls";
import {
  LINE_MAX_LENGTH,
  linesProblem,
  sameInstructions,
  hasLine,
  toEditLines,
  toggleBundleItem,
  toInstructionBody,
  type EditLine,
} from "./instructions";
import { Sheet, SheetError, useStillOpen } from "./Sheet";
import type { InstructionBundle, Prescription } from "./types";

type Row =
  | { type: "option"; key: string; bundle: InstructionBundle; item: { id: string; text: string }; checked: boolean }
  | { type: "heading"; key: string; text: string }
  | { type: "line"; key: string; line: EditLine };

const OptionRow = memo(function OptionRow({
  row,
  disabled,
  onToggle,
}: {
  row: Extract<Row, { type: "option" }>;
  disabled: boolean;
  onToggle: (bundle: InstructionBundle, item: { id: string; text: string }) => void;
}) {
  return (
    <Tick
      label={row.item.text}
      checked={row.checked}
      onPress={() => onToggle(row.bundle, row.item)}
      disabled={disabled}
      testID={`option-${row.bundle.key}-${row.item.id}`}
    />
  );
});

const LineRow = memo(function LineRow({
  line,
  disabled,
  onChange,
  onRemove,
}: {
  line: EditLine;
  disabled: boolean;
  onChange: (key: string, text: string) => void;
  onRemove: (key: string) => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.line}>
      <View style={styles.lineField}>
        <Field
          value={line.text}
          onChangeText={(text) => onChange(line.key, text)}
          editable={!disabled}
          accessibilityLabel="Instruction"
          placeholder="Write an instruction"
          maxLength={LINE_MAX_LENGTH}
          multiline
          testID={`line-${line.key}`}
        />
      </View>
      <IconAction
        icon="x"
        label={`Remove instruction: ${line.text || "empty"}`}
        onPress={() => onRemove(line.key)}
        disabled={disabled}
        testID={`line-${line.key}-remove`}
      />
    </View>
  );
});

export function InstructionsSheet({
  prescription,
  savePlan,
  onClose,
}: {
  prescription: Prescription;
  savePlan: ReturnType<typeof usePrescriptionWrites>["savePlan"];
  onClose: () => void;
}) {
  const styles = useStyles();
  const bundles = useInstructionBundles();
  const [initial] = useState(() => toEditLines(prescription.general_instructions));
  const [lines, setLines] = useState(initial);
  const [bundleKey, setBundleKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ownLines = useRef(0);
  const busy = savePlan.isPending;
  const stillOpen = useStillOpen();

  const toggle = useCallback(
    (bundle: InstructionBundle, item: { id: string; text: string }) =>
      setLines((now) => toggleBundleItem(now, bundle, item)),
    [],
  );
  const changeLine = useCallback(
    (key: string, text: string) => setLines((now) => now.map((l) => (l.key === key ? { ...l, text } : l))),
    [],
  );
  const removeLine = useCallback((key: string) => setLines((now) => now.filter((l) => l.key !== key)), []);
  const addOwnLine = () => {
    const key = `own-${ownLines.current++}`;
    setLines((now) => [...now, { key, text: "" }]);
  };
  const renderRow = useCallback(
    ({ item: row }: { item: Row }) => {
      if (row.type === "option") return <OptionRow row={row} disabled={busy} onToggle={toggle} />;
      if (row.type === "line")
        return <LineRow line={row.line} disabled={busy} onChange={changeLine} onRemove={removeLine} />;
      return <Text style={styles.heading}>{row.text}</Text>;
    },
    [toggle, changeLine, removeLine, styles, busy],
  );

  const bundle = bundles.data?.bundles.find((b) => b.key === bundleKey);
  const rows: Row[] = [
    ...(bundle?.items ?? []).map((item) => ({
      type: "option" as const,
      key: `option-${item.id}`,
      bundle: bundle!,
      item,
      checked: hasLine(lines, item.id),
    })),
    { type: "heading", key: "heading", text: `On this prescription (${lines.length})` },
    ...lines.map((line) => ({ type: "line" as const, key: line.key, line })),
  ];

  const save = async () => {
    const problem = linesProblem(lines);
    setError(problem);
    if (problem) return;
    try {
      await savePlan.mutateAsync({
        no_medicines: prescription.no_medicines,
        general_instructions: toInstructionBody(lines),
      });
      if (stillOpen.current) onClose();
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <Sheet
      title="General instructions"
      unsaved={sameInstructions(lines, initial) ? null : "Your changes to the instructions are not saved."}
      busy={busy}
      onClose={onClose}
      testID="instructions-sheet"
      footer={
        <>
          <SheetError message={error} />
          <Button title="Save instructions" icon="check" onPress={save} loading={busy} testID="instructions-save" />
        </>
      }
    >
      <FlashList
        data={rows}
        keyExtractor={rowKey}
        getItemType={rowType}
        renderItem={renderRow}
        ItemSeparatorComponent={Gap}
        // A recycled row would keep the text cursor, so typing could land in another line.
        maxItemsInRecyclePool={0}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.label}>Choose by condition</Text>
            {bundles.isError ? (
              <View style={styles.header}>
                <Text style={styles.error}>{errorText(bundles.error)}</Text>
                <Button title="Try again" variant="secondary" onPress={() => bundles.refetch()} />
              </View>
            ) : !bundles.data ? (
              <Loading label="Loading instruction sets" />
            ) : bundles.data.bundles.length ? (
              <View style={styles.wrap}>
                {bundles.data.bundles.map((b) => (
                  <Chip
                    key={b.key}
                    label={b.title}
                    selected={b.key === bundleKey}
                    onPress={() => setBundleKey(b.key === bundleKey ? null : b.key)}
                    testID={`bundle-${b.key}`}
                  />
                ))}
              </View>
            ) : (
              <Text style={styles.muted}>No instruction sets are available. Add your own lines below.</Text>
            )}
            {bundle?.review_status === "draft" ? (
              <Badge label="Draft wording, review before use" tone="warning" />
            ) : null}
          </View>
        }
        ListFooterComponent={
          <Button
            title="Add your own line"
            icon="plus"
            variant="secondary"
            onPress={addOwnLine}
            disabled={busy}
            style={styles.addLine}
            testID="instructions-add-line"
          />
        }
      />
    </Sheet>
  );
}

const rowKey = (row: Row) => row.key;
const rowType = (row: Row) => row.type;
const Gap = () => <View style={{ height: spacing.sm }} />;

const useStyles = makeStyles((colors) => ({
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  header: { gap: spacing.md, marginBottom: spacing.md },
  label: { color: colors.onSurfaceSecondary, fontSize: fs.base, fontWeight: "600" },
  heading: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700", marginTop: spacing.sm },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  line: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  lineField: { flex: 1 },
  addLine: { marginTop: spacing.md },
  muted: { color: colors.muted, fontSize: fs.base },
  error: { color: colors.error, fontSize: fs.base },
}));
