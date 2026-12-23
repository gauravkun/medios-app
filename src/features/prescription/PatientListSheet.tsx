// Pick medicines from the patient's long-term list.
import { memo, useCallback, useState } from "react";
import { Text, View } from "react-native";
import { FlashList } from "@shopify/flash-list";

import { useToast } from "@/components/toast";
import { Badge, Button, Card, EmptyState } from "@/components/ui";
import { errorText, formatDate } from "@/features/encounters/format";
import { makeStyles } from "@/theme";
import { fs, spacing } from "@/theme/tokens";
import { usePrescription, usePrescriptionWrites } from "./api";
import { Tick } from "./controls";
import { ADD_MAX, choiceIssue, doseLine, medicineTitle, notEntered, toBody, toForm } from "./medicine";
import { Sheet, SheetError, useStillOpen } from "./Sheet";
import type { PatientMedicine } from "./types";

const PatientMedicineRow = memo(function PatientMedicineRow({
  medicine,
  checked,
  issue,
  disabled,
  onToggle,
}: {
  medicine: PatientMedicine;
  checked: boolean;
  issue: string | null;
  disabled: boolean;
  onToggle: (id: string) => void;
}) {
  const styles = useStyles();
  const form = toForm(medicine);
  const dose = doseLine(form);
  const missing = notEntered(form);
  return (
    <Card style={styles.card}>
      <Tick
        label={medicineTitle(form) || "Name not recorded"}
        checked={checked}
        onPress={() => onToggle(medicine.id)}
        disabled={disabled || medicine.on_prescription || !form.generic_name}
        testID={`patient-medicine-${medicine.id}`}
      />
      {dose ? <Text style={styles.body}>{dose}</Text> : null}
      {form.instructions ? <Text style={styles.body}>{form.instructions}</Text> : null}
      {missing.length ? <Text style={styles.muted}>Not recorded: {missing.join(", ")}</Text> : null}
      {medicine.brand_name && medicine.generic_name ? (
        <Text style={styles.muted}>Brand: {medicine.brand_name}</Text>
      ) : null}
      {medicine.created_at ? (
        <Text style={styles.muted}>On the list since {formatDate(medicine.created_at)}</Text>
      ) : null}
      {medicine.on_prescription ? <Badge label="On this prescription" tone="success" /> : null}
      {issue && !medicine.on_prescription ? <Text style={styles.warning}>{issue}</Text> : null}
    </Card>
  );
});

export function PatientListSheet({ encounterId, onClose }: { encounterId: string; onClose: () => void }) {
  const styles = useStyles();
  const toast = useToast();
  const { data } = usePrescription(encounterId);
  const { add } = usePrescriptionWrites(encounterId);
  const busy = add.isPending;
  const stillOpen = useStillOpen();
  const [ticked, setTicked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const toggle = useCallback(
    (id: string) => setTicked((now) => (now.includes(id) ? now.filter((t) => t !== id) : [...now, id])),
    [],
  );

  const choices = (data?.patient_medicines ?? []).map((medicine) => ({
    key: medicine.id,
    // Ticked, and then found to be on the prescription already: its box is disabled, so it must not stay ticked.
    checked: ticked.includes(medicine.id) && !medicine.on_prescription,
    form: toForm(medicine),
    medicine,
  }));
  const onPrescription = (data?.items ?? []).map(toForm);
  const rows = choices.map((c) => ({ ...c, issue: choiceIssue(c, choices, onPrescription) }));
  const chosen = rows.filter((r) => r.checked);
  const renderRow = useCallback(
    ({ item }: { item: (typeof rows)[number] }) => (
      <PatientMedicineRow
        medicine={item.medicine}
        checked={item.checked}
        issue={item.issue?.text ?? null}
        disabled={busy}
        onToggle={toggle}
      />
    ),
    [toggle, busy],
  );

  const save = async () => {
    if (chosen.some((r) => r.issue?.blocks)) return setError("Untick the medicines marked as a repeat.");
    if (chosen.length > ADD_MAX) return setError(`Add at most ${ADD_MAX} medicines at a time.`);
    setError(null);
    try {
      await add.mutateAsync(chosen.map((r) => toBody(r.form, { source: "patient_list", source_medication_id: r.key })));
      if (stillOpen.current) onClose();
      toast.show(chosen.length === 1 ? "Medicine added" : `${chosen.length} medicines added`, "success");
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <Sheet
      title="Patient's medicines"
      unsaved={chosen.length ? "The ticked medicines are not on the prescription yet." : null}
      busy={busy}
      onClose={onClose}
      testID="patient-list-sheet"
      footer={
        <>
          <SheetError message={error} />
          <Button
            title={chosen.length ? `Add to prescription (${chosen.length})` : "Tick medicines to add"}
            icon="check"
            onPress={save}
            disabled={!chosen.length}
            loading={busy}
            testID="patient-list-add"
          />
        </>
      }
    >
      <FlashList
        data={rows}
        keyExtractor={rowKey}
        renderItem={renderRow}
        ItemSeparatorComponent={Gap}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <Text style={styles.note}>
            Medicines from earlier visits. Check that each one is still taken, and at this dose. You can edit it after
            adding.
          </Text>
        }
        ListEmptyComponent={
          <EmptyState
            icon="list"
            title="No medicines on the long-term list"
            subtitle="This does not mean the patient takes none. Ask, and add them by hand."
          />
        }
      />
    </Sheet>
  );
}

const rowKey = (row: { key: string }) => row.key;
const Gap = () => <View style={{ height: spacing.md }} />;

const useStyles = makeStyles((colors) => ({
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  note: { color: colors.onSurfaceSecondary, fontSize: fs.base, lineHeight: 20, marginBottom: spacing.md },
  card: { gap: spacing.xs },
  body: { color: colors.onSurface, fontSize: fs.base, lineHeight: 20 },
  muted: { color: colors.muted, fontSize: fs.base },
  warning: { color: colors.warning, fontSize: fs.base, fontWeight: "600", lineHeight: 20 },
}));
