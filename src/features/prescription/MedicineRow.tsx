// One medicine on the prescription.
import { memo } from "react";
import { Text, View } from "react-native";

import { Badge, Button, Card } from "@/components/ui";
import { makeStyles } from "@/theme";
import { fs, spacing } from "@/theme/tokens";
import { IconAction } from "./controls";
import { doseLine, medicineTitle, notEntered, toForm } from "./medicine";
import type { PrescriptionItem } from "./types";

export const MedicineRow = memo(function MedicineRow({
  item,
  locked,
  confirming,
  removing,
  onEdit,
  onAskRemove,
  onRemove,
}: {
  item: PrescriptionItem;
  locked: boolean;
  /** The "remove this medicine?" question is open for this row. */
  confirming: boolean;
  /** A removal is on its way, of this medicine or another: too late to keep it, and too early to ask about the next. */
  removing: boolean;
  onEdit: (item: PrescriptionItem) => void;
  onAskRemove: (itemKey: string | null) => void;
  onRemove: (item: PrescriptionItem) => void;
}) {
  const styles = useStyles();
  const form = toForm(item);
  const title = medicineTitle(form);
  const dose = doseLine(form);
  const missing = notEntered(form);
  return (
    <Card style={styles.card} testID={`medicine-${item.item_key}`}>
      <View style={styles.row}>
        <Text style={styles.title}>{title}</Text>
        {locked ? null : (
          <>
            <IconAction
              icon="edit-2"
              label={`Edit ${title}`}
              onPress={() => onEdit(item)}
              testID={`medicine-${item.item_key}-edit`}
            />
            <IconAction
              icon="trash-2"
              label={`Remove ${title}`}
              onPress={() => onAskRemove(item.item_key)}
              disabled={removing}
              testID={`medicine-${item.item_key}-remove`}
            />
          </>
        )}
      </View>
      {dose ? <Text style={styles.body}>{dose}</Text> : null}
      {form.instructions ? <Text style={styles.body}>{form.instructions}</Text> : null}
      {missing.length ? <Text style={styles.muted}>Not entered: {missing.join(", ")}</Text> : null}
      {item.source === "photo" ? <Badge label="Read from a photo or PDF, checked by doctor" /> : null}
      {confirming && !locked ? (
        <View style={styles.ask}>
          <Text style={styles.body}>Remove this medicine from the prescription?</Text>
          <View style={styles.row}>
            <Button
              title="Keep"
              variant="secondary"
              onPress={() => onAskRemove(null)}
              disabled={removing}
              style={styles.half}
              testID={`medicine-${item.item_key}-keep`}
            />
            <Button
              title="Remove"
              variant="danger"
              onPress={() => onRemove(item)}
              loading={removing}
              style={styles.half}
              testID={`medicine-${item.item_key}-remove-confirm`}
            />
          </View>
        </View>
      ) : null}
    </Card>
  );
});

const useStyles = makeStyles((colors) => ({
  card: { gap: spacing.xs },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  title: { flex: 1, color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },
  body: { color: colors.onSurface, fontSize: fs.base, lineHeight: 20 },
  muted: { color: colors.muted, fontSize: fs.base },
  ask: { gap: spacing.sm, marginTop: spacing.sm },
  half: { flex: 1 },
}));
