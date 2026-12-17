// Shared helpers for the Structured History workflow (Part 3).
import React from "react";
import { View, Text, Pressable, ActivityIndicator } from "react-native";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { Icon } from "@/components/Icon";

export type RespState = "positive" | "negative" | "unknown" | "not_assessed" | "not_applicable" | "unable_to_obtain";

// Labels are explicit so "unknown" / "not assessed" are never read as "no".
export const STATES: { key: RespState; label: string; short: string }[] = [
  { key: "positive", label: "Yes / present", short: "Yes" },
  { key: "negative", label: "No / absent", short: "No" },
  { key: "unknown", label: "Unknown", short: "Unknown" },
  { key: "not_assessed", label: "Not assessed", short: "Not asked" },
  { key: "not_applicable", label: "Not applicable", short: "N/A" },
  { key: "unable_to_obtain", label: "Unable to obtain", short: "Unable" },
];
export const stateLabel = (s?: string) => STATES.find((x) => x.key === s)?.label || "No response";

export const SETTINGS = ["OPD", "ER", "Ward", "ICU", "Telemedicine", "Home visit"];

export const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  in_progress: "In progress",
  completed: "Completed",
  closed: "Closed",
};
export const statusTone = (s: string): any =>
  s === "completed" ? "success" : s === "closed" ? "neutral" : s === "in_progress" ? "info" : "warning";

export function uuid() {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export type SaveState = "idle" | "saving" | "saved" | "error";

export function SaveStatus({ state, onRetry }: { state: SaveState; onRetry?: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  if (state === "idle") return null;
  if (state === "saving")
    return (
      <View style={styles.row} testID="save-status-saving">
        <ActivityIndicator size="small" color={colors.muted} />
        <Text style={styles.muted}>Saving…</Text>
      </View>
    );
  if (state === "saved")
    return (
      <View style={styles.row} testID="save-status-saved">
        <Icon name="check-circle" size={14} color={colors.success} />
        <Text style={[styles.muted, { color: colors.success }]}>Saved</Text>
      </View>
    );
  return (
    <Pressable style={styles.row} onPress={onRetry} testID="save-status-error">
      <Icon name="alert-circle" size={14} color={colors.error} />
      <Text style={[styles.muted, { color: colors.error }]}>Not saved — tap to retry</Text>
    </Pressable>
  );
}

export function ProgressBar({ value, total }: { value: number; total: number }) {
  const styles = useStyles();
  const pct = total ? Math.round((value / total) * 100) : 0;
  return (
    <View style={styles.track} accessibilityLabel={`${value} of ${total} answered`}>
      <View style={[styles.fill, { width: `${pct}%` }]} />
    </View>
  );
}

export function PrototypeNote({ text }: { text?: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.note}>
      <Icon name="info" size={14} color={colors.warning} />
      <Text style={styles.noteText}>
        {text ||
          "Prototype templates — not clinically validated. Review by a qualified clinician is required before production use."}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  row: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 24 },
  muted: { color: colors.muted, fontSize: fs.sm, fontWeight: "600" },
  track: { height: 6, borderRadius: radius.pill, backgroundColor: colors.surfaceTertiary, overflow: "hidden" },
  fill: { height: 6, borderRadius: radius.pill, backgroundColor: colors.brandPrimary },
  note: {
    flexDirection: "row",
    gap: spacing.sm,
    alignItems: "flex-start",
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceTertiary,
  },
  noteText: { flex: 1, color: colors.onSurfaceTertiary, fontSize: fs.sm, lineHeight: 18 },
}));
