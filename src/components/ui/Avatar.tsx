import { Text, View } from "react-native";

import { makeStyles } from "@/theme";
import { fs } from "@/theme/tokens";

export function Avatar({ name, uri, size = 44 }: { name?: string; uri?: string; size?: number }) {
  const styles = useStyles();
  const initials = (name || "?")
    .split(" ")
    .map((s) => s[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2 }]}>
      <Text style={styles.avatarText}>{initials}</Text>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  avatar: { backgroundColor: colors.brandPrimary, alignItems: "center", justifyContent: "center" },
  avatarText: { color: colors.onBrandPrimary, fontWeight: "700", fontSize: fs.base },
}));
