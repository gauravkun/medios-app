// Full-screen editor over the prescription screen. Closing it with unsaved input asks first, and it cannot be closed
// while it is saving: "Discard" would not take back a request that is already on its way.
import React, { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Modal, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppHeader, Button } from "@/components/ui";
import { onBrowserBack } from "@/lib/browser-back";
import { makeStyles } from "@/theme";
import { fs, spacing } from "@/theme/tokens";
import { IconAction } from "./controls";

/** False once the sheet is gone: a reply that comes after that must not close whichever sheet is open by then. */
export function useStillOpen() {
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  return open;
}

/** In a browser, Back does what Close does while a sheet is open, as Android's back button does on a phone. */
function useBrowserBack(close: () => void, losesText: boolean) {
  const latest = useRef({ close, losesText });
  useEffect(() => {
    latest.current = { close, losesText };
  });
  useEffect(
    () =>
      onBrowserBack(
        () => latest.current.close(),
        () => latest.current.losesText,
      ),
    [],
  );
}

export function Sheet({
  title,
  unsaved,
  busy,
  onClose,
  footer,
  children,
  testID,
}: {
  title: string;
  /** What would be lost by closing now; null when nothing would. */
  unsaved: string | null;
  /** A save is running. */
  busy?: boolean;
  onClose: () => void;
  footer?: React.ReactNode;
  children: React.ReactNode;
  testID?: string;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [asking, setAsking] = useState(false);
  const close = () => {
    if (busy) return;
    if (unsaved) setAsking(true);
    else onClose();
  };
  useBrowserBack(close, !!unsaved);
  return (
    <Modal visible animationType="slide" onRequestClose={close} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView style={styles.container} behavior="padding" testID={testID}>
        <AppHeader
          title={title}
          right={<IconAction icon="x" label="Close" onPress={close} disabled={busy} testID="sheet-close" />}
        />
        <View style={styles.body}>{children}</View>
        {asking && unsaved && !busy ? (
          <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]} role="alert">
            <Text style={styles.ask}>{unsaved}</Text>
            <View style={styles.row}>
              <Button
                title="Keep editing"
                variant="secondary"
                onPress={() => setAsking(false)}
                style={styles.half}
                testID="sheet-keep"
              />
              <Button title="Discard" variant="danger" onPress={onClose} style={styles.half} testID="sheet-discard" />
            </View>
          </View>
        ) : footer ? (
          <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>{footer}</View>
        ) : null}
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Errors inside a sheet are shown in place: a toast would be hidden behind it. */
export function SheetError({ message }: { message: string | null | undefined }) {
  const styles = useStyles();
  return message ? (
    <Text style={styles.error} role="alert" testID="sheet-error">
      {message}
    </Text>
  ) : null;
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  body: { flex: 1 },
  footer: {
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    backgroundColor: colors.surface,
  },
  row: { flexDirection: "row", gap: spacing.sm },
  half: { flex: 1 },
  ask: { color: colors.onSurface, fontSize: fs.base, fontWeight: "600" },
  error: { color: colors.error, fontSize: fs.base, lineHeight: 20 },
}));
