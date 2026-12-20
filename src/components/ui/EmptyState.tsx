import React from "react";
import { Text, View } from "react-native";

import { makeStyles, useTheme } from "@/theme";
import { spacing, fs } from "@/theme/tokens";
import { Icon, type IconName } from "@/components/Icon";

export function EmptyState({
  icon = "inbox",
  title,
  subtitle,
  cta,
  testID,
}: {
  icon?: IconName;
  title: string;
  subtitle?: string;
  cta?: React.ReactNode;
  testID?: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.empty} testID={testID}>
      <View style={styles.emptyIcon}>
        <Icon name={icon} size={30} color={colors.muted} />
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      {subtitle ? <Text style={styles.emptySub}>{subtitle}</Text> : null}
      {cta ? <View style={{ marginTop: spacing.lg }}>{cta}</View> : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  empty: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: spacing.xxxl,
    paddingHorizontal: spacing.xl,
  },
  emptyIcon: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: colors.surfaceTertiary,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.lg,
  },
  emptyTitle: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700", textAlign: "center" },
  emptySub: { color: colors.muted, fontSize: fs.base, textAlign: "center", marginTop: spacing.xs, lineHeight: 20 },
}));
