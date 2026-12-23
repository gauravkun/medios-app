// Small controls the shared UI kit has no accessible version of: a checkbox row and a labelled icon button.
import { Pressable, Text } from "react-native";

import { Icon, type IconName } from "@/components/Icon";
import { makeStyles, useTheme } from "@/theme";
import { fs, spacing } from "@/theme/tokens";

export function Tick({
  label,
  checked,
  onPress,
  disabled,
  testID,
}: {
  label: string;
  checked: boolean;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[styles.tick, disabled && styles.disabled]}
      role="checkbox"
      aria-checked={checked}
      aria-disabled={!!disabled}
      aria-label={label}
      testID={testID}
    >
      <Icon
        name={checked ? "check-square" : "square"}
        size={22}
        color={checked ? colors.brandPrimary : colors.onSurfaceTertiary}
      />
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );
}

export function IconAction({
  icon,
  label,
  onPress,
  disabled,
  testID,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[styles.icon, disabled && styles.disabled]}
      role="button"
      aria-disabled={!!disabled}
      aria-label={label}
      testID={testID}
    >
      <Icon name={icon} size={20} color={colors.onSurfaceSecondary} />
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  tick: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44, paddingVertical: spacing.xs },
  icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  disabled: { opacity: 0.5 },
  label: { flexShrink: 1, color: colors.onSurface, fontSize: fs.base, lineHeight: 20 },
}));
