// Add or edit one medicine by hand.
import { useState } from "react";
import { ScrollView, Text } from "react-native";
import { useQueryClient } from "@tanstack/react-query";

import { useToast } from "@/components/toast";
import { Button } from "@/components/ui";
import { errorText } from "@/features/encounters/format";
import { makeStyles } from "@/theme";
import { fs, spacing } from "@/theme/tokens";
import { isStale, prescriptionKey, usePrescription, usePrescriptionWrites } from "./api";
import {
  duplicateText,
  EMPTY_FORM,
  explainConflict,
  findDuplicate,
  toBody,
  toForm,
  validateMedicine,
} from "./medicine";
import { MedicineFields } from "./MedicineFields";
import { Sheet, SheetError, useStillOpen } from "./Sheet";
import type { Prescription, PrescriptionItem } from "./types";

export function MedicineSheet({
  encounterId,
  item,
  onClose,
}: {
  encounterId: string;
  /** The medicine to edit; null adds a new one. */
  item: PrescriptionItem | null;
  onClose: () => void;
}) {
  const styles = useStyles();
  const toast = useToast();
  const qc = useQueryClient();
  const { data } = usePrescription(encounterId);
  const { add, edit } = usePrescriptionWrites(encounterId);
  const busy = add.isPending || edit.isPending;
  const stillOpen = useStillOpen();
  // What saving replaces. A conflict can move it to a newer revision, or to null when the item was removed.
  const [target, setTarget] = useState(item);
  const [initial] = useState(() => (item ? toForm(item) : EMPTY_FORM));
  const [form, setForm] = useState(initial);
  const [error, setError] = useState<string | null>(null);

  const others = (data?.items ?? []).filter((i) => i.item_key !== target?.item_key).map(toForm);
  const duplicate = findDuplicate(form, others);

  const save = async () => {
    const problem = validateMedicine(form);
    setError(problem);
    if (problem) return;
    try {
      if (target) await edit.mutateAsync({ item: target, form });
      else await add.mutateAsync([toBody(form, item ?? { source: "manual" })]);
      if (stillOpen.current) onClose();
      toast.show(target ? "Medicine updated" : "Medicine added", "success");
    } catch (e) {
      const message = errorText(e);
      setError(message);
      // The failed write has already reloaded the prescription.
      const latest = qc.getQueryData<Prescription>(prescriptionKey(encounterId));
      if (!target || !latest || !isStale(e)) return;
      const conflict = explainConflict(target, latest, message);
      setTarget(conflict.item);
      setError(conflict.message);
    }
  };

  return (
    <Sheet
      title={item ? "Edit medicine" : "Add medicine"}
      unsaved={JSON.stringify(form) === JSON.stringify(initial) ? null : "What you entered is not saved."}
      busy={busy}
      onClose={onClose}
      testID="medicine-sheet"
      footer={
        <>
          <SheetError message={error} />
          <Button
            title={target ? "Save changes" : "Add to prescription"}
            icon="check"
            onPress={save}
            loading={busy}
            testID="medicine-save"
          />
        </>
      }
    >
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <MedicineFields form={form} onChange={setForm} disabled={busy} testID="medicine" />
        {duplicate ? (
          <Text style={styles.warning} testID="medicine-duplicate">
            {duplicateText(duplicate)}
          </Text>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

const useStyles = makeStyles((colors) => ({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  warning: { color: colors.warning, fontSize: fs.base, fontWeight: "600", lineHeight: 20 },
}));
