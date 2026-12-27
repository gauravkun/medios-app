import { Text, TextInput, TextInputProps, View } from "react-native";

import { makeStyles, useTheme } from "@/theme";
import { spacing, radius, fs } from "@/theme/tokens";

export function Field({ label, style, ...props }: TextInputProps & { label?: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={{ gap: spacing.xs }}>
      {label ? <Text style={styles.fieldLabel}>{label}</Text> : null}
      <TextInput placeholderTextColor={colors.muted} style={[styles.input, style]} {...props} />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  fieldLabel: { color: colors.onSurfaceSecondary, fontSize: fs.base, fontWeight: "600" },
  input: {
    backgroundColor: colors.surfaceTertiary,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    fontSize: fs.lg,
    color: colors.onSurface,
    minHeight: 50,
  },
}));
