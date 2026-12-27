import { Text, View } from "react-native";

import { makeStyles, useTheme } from "@/theme";
import { spacing, radius, fs } from "@/theme/tokens";

export function Badge({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "neutral" | "success" | "warning" | "info" | "danger";
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const map: Record<NonNullable<typeof tone>, { bg: string; fg: string }> = {
    neutral: { bg: colors.brandTertiary, fg: colors.onBrandTertiary },
    success: { bg: colors.successSoft, fg: colors.success },
    warning: { bg: colors.warningSoft, fg: colors.warning },
    info: { bg: colors.brandSecondary, fg: colors.info },
    danger: { bg: colors.errorSoft, fg: colors.error },
  };
  const c = map[tone];
  return (
    <View style={[styles.badge, { backgroundColor: c.bg }]}>
      <Text style={[styles.badgeText, { color: c.fg }]}>{label}</Text>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  badge: { paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: radius.sm, alignSelf: "flex-start" },
  badgeText: { fontSize: fs.sm, fontWeight: "600" },
}));
