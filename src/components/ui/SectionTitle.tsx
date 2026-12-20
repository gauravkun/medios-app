import React from "react";
import { Text, View } from "react-native";

import { makeStyles } from "@/theme";
import { spacing, fs } from "@/theme/tokens";

export function SectionTitle({ title, action }: { title: string; action?: React.ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.sectionRow}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {action}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  sectionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.md,
  },
  sectionTitle: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },
}));
