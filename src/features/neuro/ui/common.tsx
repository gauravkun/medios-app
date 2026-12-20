import React from "react";
import { Pressable, Text, View, type PressableStateCallbackType, type StyleProp, type ViewStyle } from "react-native";
import { useRouter } from "expo-router";

import { makeStyles, useTheme } from "@/theme";
import { fs, radius, spacing } from "@/theme/tokens";
import { Icon, type IconName } from "@/components/Icon";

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

export function NavCard({
  icon,
  title,
  subtitle,
  onPress,
  testID,
}: {
  icon: IconName;
  title: string;
  subtitle?: string;
  onPress: () => void;
  testID?: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Tappable
      onPress={onPress}
      style={styles.navCard}
      accessibilityRole="button"
      accessibilityLabel={title}
      testID={testID}
    >
      <View style={styles.navIcon}>
        <Icon name={icon} size={20} color={colors.brandPrimary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.navTitle}>{title}</Text>
        {subtitle ? <Text style={styles.navSub}>{subtitle}</Text> : null}
      </View>
      <Icon name="chevron-right" size={18} color={colors.muted} />
    </Tappable>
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

  navCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    minHeight: 64,
  },
  navIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.brandSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  navTitle: { color: colors.onSurface, fontSize: fs.base, fontWeight: "700" },
  navSub: { color: colors.muted, fontSize: fs.sm, marginTop: 2 },
}));
