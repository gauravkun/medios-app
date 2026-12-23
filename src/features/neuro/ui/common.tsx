import React, { useEffect } from "react";
import { Pressable, Text, View, type PressableStateCallbackType, type StyleProp, type ViewStyle } from "react-native";
import { useRouter } from "expo-router";

import { makeStyles, useTheme } from "@/theme";
import { fs, radius, spacing } from "@/theme/tokens";
import { Icon } from "@/components/Icon";
import { Button, EmptyState } from "@/components/ui";
import { useToast } from "@/components/toast";
import { formatDateTime } from "@/features/encounters/format";
import { SaveStatus } from "@/features/history";
import { isLockedStatus, LockNotice } from "@/features/history/lock";
import { isUnsaved, type CaseState } from "../caseStore";
import { flushNeuroCase, keepMyCase, loadSavedCase } from "../caseSync";

// react-native-web adds `focused` to the Pressable state; native leaves it undefined.
type PressState = PressableStateCallbackType & { focused?: boolean };

/** Pressable with a visible keyboard focus ring (WCAG 2.4.7) and press feedback. */
export function Tappable({
  style,
  children,
  ...props
}: Omit<React.ComponentProps<typeof Pressable>, "style" | "children"> & {
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const styles = useStyles();
  return (
    <Pressable
      {...props}
      style={(s) => {
        const st = s as PressState;
        return [style, st.pressed && { opacity: 0.8 }, st.focused && styles.focus];
      }}
    >
      {children}
    </Pressable>
  );
}

export { backOrHub } from "@/features/history/back";

/** Shown wherever findings can be added to a case. */
export function PrivacyNote() {
  const styles = useStyles();
  return (
    <Text style={styles.privacy}>
      Your findings and the engine results are saved with this encounter. Do not type the patient&apos;s name, phone
      number or other identifiers.
    </Text>
  );
}

export function LoadFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <EmptyState
      icon="alert-triangle"
      title="Could not load the neurology case"
      subtitle={message}
      cta={<Button title="Try again" onPress={onRetry} />}
      testID="neuro-load-failed"
    />
  );
}

/** How the case stands with the encounter's record: saving, changed elsewhere, or locked. */
export function CaseStatus({ c, status }: { c: CaseState; status?: string }) {
  const styles = useStyles();
  const { show } = useToast(); // stable, unlike the object around it
  const unsaved = isUnsaved(c);
  const { encounterId, error } = c;
  useEffect(() => {
    if (error) show(error, "error");
  }, [error, show]);
  const loadSaved = (
    <Button
      title="Load the saved version"
      variant="secondary"
      onPress={() => loadSavedCase(encounterId)}
      testID="neuro-load-saved"
    />
  );

  if (c.locked) {
    return (
      <View style={styles.status}>
        <LockNotice status={isLockedStatus(status) ? status : undefined} encounterId={encounterId} />
        {unsaved ? (
          <>
            <Notice tone="error">
              Your last changes were not saved, because the encounter was locked first. They are still shown here but
              are not part of the record. If an addendum is started, you can save them with it.
            </Notice>
            {loadSaved}
          </>
        ) : null}
      </View>
    );
  }
  if (c.conflict) {
    const { created_at, examiner_name, case_text } = c.conflict;
    const saved = [created_at && formatDateTime(created_at), examiner_name].filter(Boolean).join(", ");
    return (
      <View style={styles.status} testID="neuro-conflict" accessibilityRole="alert">
        <Notice tone="error">
          This case was changed elsewhere. Your version below is not saved. Choose which one to keep.
        </Notice>
        <Text style={styles.savedLabel}>Saved version{saved ? ` (${saved})` : ""}</Text>
        <Text style={styles.savedText} selectable>
          {case_text || "No case text"}
        </Text>
        <Button title="Keep mine" onPress={() => keepMyCase(encounterId)} testID="neuro-keep-mine" />
        {loadSaved}
      </View>
    );
  }
  if (c.refused) {
    return (
      <View style={styles.status} testID="neuro-refused" accessibilityRole="alert">
        <Notice tone="error">
          Your version below is not saved, because the encounter was locked first. It is not part of the record.
        </Notice>
        <Button title="Save it with this addendum" onPress={() => keepMyCase(encounterId)} testID="neuro-keep-mine" />
        {loadSaved}
      </View>
    );
  }
  return (
    <View>
      <SaveStatus
        state={unsaved ? (error ? "error" : "saving") : c.record ? "saved" : "idle"}
        onRetry={() => void flushNeuroCase(encounterId).catch(() => {})} // a new failure shows its own toast
      />
      {unsaved && error ? <Text style={styles.saveError}>{error}</Text> : null}
    </View>
  );
}

export function Disclaimer({ compact }: { compact?: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={[styles.disclaimer, compact && { paddingVertical: spacing.xs }]} accessibilityRole="text">
      <Icon name="info" size={16} color={colors.onBrandSecondary} />
      <Text style={styles.disclaimerText}>Decision support, not a diagnosis. Confirm with examination and tests.</Text>
    </View>
  );
}

export function Notice({
  tone = "warning",
  children,
}: {
  tone?: "warning" | "error" | "info";
  children: React.ReactNode;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const color = { warning: colors.warning, error: colors.error, info: colors.info }[tone];
  return (
    <View style={[styles.notice, { borderLeftColor: color }]}>
      <Icon name={tone === "info" ? "info" : "alert-triangle"} size={16} color={color} />
      <Text style={styles.noticeText}>{children}</Text>
    </View>
  );
}

export function ProbBar({ label, prob, top }: { label: string; prob: number; top?: boolean }) {
  const styles = useStyles();
  const pct = Math.round(prob * 100);
  return (
    <View
      style={styles.barRow}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`${label}: ${pct} percent`}
      accessibilityValue={{ min: 0, max: 100, now: pct }}
    >
      <Text style={[styles.barLabel, top && styles.barLabelTop]} numberOfLines={2}>
        {label}
      </Text>
      <View style={styles.barTrack}>
        <View style={[styles.barFill, { width: `${Math.max(1, pct)}%` }, !top && styles.barFillMuted]} />
      </View>
      <Text style={[styles.barPct, top && styles.barLabelTop]}>{pct}%</Text>
    </View>
  );
}

export function Tag({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "neutral" | "positive" | "negative" | "ask";
}) {
  const styles = useStyles();
  return (
    <View style={[styles.tag, styles[`tag_${tone}`]]}>
      <Text style={[styles.tagText, styles[`tagText_${tone}`]]}>{label}</Text>
    </View>
  );
}

export function ResultCard({
  title,
  subtitle,
  evidence,
  children,
  testID,
}: {
  title: string;
  subtitle?: string;
  /** Route param for the "How good is this?" drawer. */
  evidence?: string;
  children: React.ReactNode;
  testID?: string;
}) {
  const styles = useStyles();
  const router = useRouter();
  const { colors } = useTheme();
  return (
    <View style={styles.card} testID={testID}>
      <View style={styles.cardHead}>
        <View style={{ flex: 1 }}>
          <Text style={styles.cardTitle} accessibilityRole="header">
            {title}
          </Text>
          {subtitle ? <Text style={styles.cardSub}>{subtitle}</Text> : null}
        </View>
        {evidence ? (
          <Tappable
            onPress={() => router.push({ pathname: "/neuro/evidence/[engine]", params: { engine: evidence } })}
            accessibilityRole="button"
            accessibilityLabel={`How good is this? Evidence for ${title}`}
            style={styles.evidenceBtn}
          >
            <Icon name="bar-chart-2" size={14} color={colors.info} />
            <Text style={styles.evidenceText}>How good is this?</Text>
          </Tappable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  focus: { outlineWidth: 2, outlineStyle: "solid", outlineColor: colors.info, outlineOffset: 2 },

  disclaimer: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.brandSecondary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  privacy: { color: colors.muted, fontSize: fs.sm, lineHeight: 19 },

  status: { gap: spacing.sm },
  savedLabel: { color: colors.onSurfaceSecondary, fontSize: fs.sm, fontWeight: "700" },
  savedText: { color: colors.onSurface, fontSize: fs.base, lineHeight: 22 },
  saveError: { color: colors.error, fontSize: fs.sm },
  disclaimerText: { flex: 1, color: colors.onBrandSecondary, fontSize: fs.sm, fontWeight: "600" },

  notice: {
    flexDirection: "row",
    gap: spacing.sm,
    alignItems: "flex-start",
    borderLeftWidth: 3,
    backgroundColor: colors.surfaceTertiary,
    borderRadius: radius.sm,
    padding: spacing.sm,
  },
  noticeText: { flex: 1, color: colors.onSurface, fontSize: fs.sm, lineHeight: 19 },

  barRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: 3 },
  barLabel: { width: 150, color: colors.onSurfaceSecondary, fontSize: fs.sm },
  barLabelTop: { color: colors.onSurface, fontWeight: "700" },
  barTrack: { flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.surfaceTertiary, overflow: "hidden" },
  barFill: { height: 8, borderRadius: 4, backgroundColor: colors.brandPrimary },
  barFillMuted: { backgroundColor: colors.muted },
  barPct: { width: 40, textAlign: "right", color: colors.onSurfaceSecondary, fontSize: fs.sm },

  tag: { paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: radius.sm, borderWidth: 1 },
  tag_neutral: { backgroundColor: colors.surfaceTertiary, borderColor: colors.border },
  tag_positive: { backgroundColor: colors.brandSecondary, borderColor: colors.brandTertiary },
  tag_negative: { backgroundColor: colors.surfaceTertiary, borderColor: colors.borderStrong, borderStyle: "dashed" },
  tag_ask: { backgroundColor: colors.surface, borderColor: colors.warning },
  tagText: { fontSize: fs.sm, fontWeight: "500" },
  tagText_neutral: { color: colors.onSurfaceTertiary },
  tagText_positive: { color: colors.onBrandSecondary },
  tagText_negative: { color: colors.onSurfaceSecondary },
  tagText_ask: { color: colors.onSurface },

  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  cardHead: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  cardTitle: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },
  cardSub: { color: colors.muted, fontSize: fs.sm, marginTop: 2 },
  evidenceBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 44,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
  },
  evidenceText: { color: colors.info, fontSize: fs.sm, fontWeight: "600" },
}));
