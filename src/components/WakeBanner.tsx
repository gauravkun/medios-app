import { useSyncExternalStore } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { isApiSlow, subscribeApiSlow } from "@/lib/api";
import { makeStyles, useTheme } from "@/theme";

// Shown while any API request is taking unusually long (typically the server waking from idle).
export function WakeBanner() {
  const slow = useSyncExternalStore(subscribeApiSlow, isApiSlow, isApiSlow);
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const { colors } = useTheme();
  if (!slow) return null;
  return (
    <View pointerEvents="none" style={[styles.wrap, { top: insets.top + 8 }]}>
      <View style={styles.pill} accessibilityRole="alert" accessibilityLiveRegion="polite">
        <ActivityIndicator color={colors.onSurfaceInverse} size="small" />
        <Text style={styles.text}>Waking up the server… this can take up to a minute after idle.</Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  wrap: { position: "absolute", left: 16, right: 16, alignItems: "center", zIndex: 1000 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    maxWidth: 480,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: colors.surfaceInverse,
  },
  text: { color: colors.onSurfaceInverse, fontSize: 13, fontWeight: "600", flexShrink: 1 },
}));
