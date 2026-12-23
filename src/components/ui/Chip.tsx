import { Pressable, Text } from "react-native";

import { makeStyles, useTheme } from "@/theme";
import { spacing, radius, fs } from "@/theme/tokens";
import { Icon, type IconName } from "@/components/Icon";
import { haptic } from "./haptic";

export function Chip({
  label,
  selected,
  onPress,
  disabled,
  testID,
  icon,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  disabled?: boolean;
  testID?: string;
  icon?: IconName;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable
      testID={testID}
      disabled={disabled}
      onPress={() => {
        haptic("select");
        onPress?.();
      }}
      style={[styles.chip, selected ? styles.chipSelected : null, disabled && { opacity: 0.5 }]}
    >
      {icon ? <Icon name={icon} size={14} color={selected ? colors.onBrandPrimary : colors.onSurfaceTertiary} /> : null}
      <Text style={[styles.chipText, selected ? styles.chipTextSelected : null]}>{label}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceTertiary,
    borderWidth: 1,
    borderColor: colors.border,
    flexShrink: 0,
  },
  chipSelected: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  chipText: { color: colors.onSurfaceTertiary, fontSize: fs.base, fontWeight: "500" },
  chipTextSelected: { color: colors.onBrandPrimary },
}));
