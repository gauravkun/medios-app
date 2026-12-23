import { Modal, Text, View } from "react-native";

import { Button } from "@/components/ui";
import { makeStyles } from "@/theme";
import { fs, radius, spacing } from "@/theme/tokens";

/** Yes/no question before something that cannot be undone. A Modal, because Alert does nothing on web. */
export function ConfirmDialog({
  visible,
  title,
  body,
  confirmLabel,
  destructive = true,
  busy,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const styles = useStyles();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={busy ? undefined : onCancel}>
      <View style={styles.backdrop}>
        <View style={styles.dialog} accessibilityViewIsModal testID="confirm-dialog">
          <Text style={styles.title} accessibilityRole="header">
            {title}
          </Text>
          <Text style={styles.body}>{body}</Text>
          <View style={styles.buttons}>
            <Button
              title="Cancel"
              variant="secondary"
              onPress={onCancel}
              disabled={busy}
              style={styles.button}
              testID="confirm-cancel"
            />
            <Button
              title={confirmLabel}
              variant={destructive ? "danger" : "primary"}
              onPress={onConfirm}
              loading={busy}
              style={styles.button}
              testID="confirm-ok"
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((colors) => ({
  backdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.45)", justifyContent: "center", padding: spacing.lg },
  dialog: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
    maxWidth: 560,
    width: "100%",
    alignSelf: "center",
  },
  title: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },
  body: { color: colors.onSurfaceSecondary, fontSize: fs.base, lineHeight: 21 },
  buttons: { flexDirection: "row", gap: spacing.sm },
  button: { flex: 1 },
}));
