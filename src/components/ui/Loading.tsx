import { ActivityIndicator, Text, View } from "react-native";

import { makeStyles, useTheme } from "@/theme";
import { spacing, fs } from "@/theme/tokens";

export function Loading({ label }: { label?: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={colors.brandPrimary} size="large" />
      {label ? <Text style={styles.loadingText}>{label}</Text> : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  loading: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.md, padding: spacing.xl },
  loadingText: { color: colors.muted, fontSize: fs.base },
}));
