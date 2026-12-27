import { ActivityIndicator, Pressable, StyleProp, Text, View, ViewStyle } from "react-native";

import { makeStyles, useTheme } from "@/theme";
import { spacing, radius, fs } from "@/theme/tokens";
import { Icon, type IconName } from "@/components/Icon";
import { haptic } from "./haptic";

export function Button({
  title,
  onPress,
  variant = "primary",
  loading,
  disabled,
  icon,
  testID,
  style,
}: {
  title: string;
  onPress?: () => void;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  loading?: boolean;
  disabled?: boolean;
  icon?: IconName;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const bg =
    variant === "primary"
      ? colors.brandPrimary
      : variant === "danger"
        ? colors.errorSolid
        : variant === "secondary"
          ? colors.brandSecondary
          : "transparent";
  const fg =
    variant === "primary"
      ? colors.onBrandPrimary
      : variant === "danger"
        ? colors.onErrorSolid
        : variant === "secondary"
          ? colors.onBrandSecondary
          : colors.brandPrimary;
  return (
    <Pressable
      testID={testID}
      disabled={disabled || loading}
      onPress={() => {
        haptic("light");
        onPress?.();
      }}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: bg },
        variant === "ghost" && { borderWidth: 0 },
        (disabled || loading) && { opacity: 0.5 },
        pressed && { opacity: 0.85 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={styles.btnInner}>
          {icon ? <Icon name={icon} size={18} color={fg} /> : null}
          <Text style={[styles.btnText, { color: fg }]}>{title}</Text>
        </View>
      )}
    </Pressable>
  );
}

export function IconButton({
  name,
  onPress,
  color,
  testID,
  size = 20,
}: {
  name: IconName;
  onPress?: () => void;
  color?: string;
  testID?: string;
  size?: number;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable testID={testID} onPress={onPress} style={styles.iconBtn} hitSlop={8}>
      <Icon name={name} size={size} color={color || colors.onSurfaceSecondary} />
    </Pressable>
  );
}

const useStyles = makeStyles(() => ({
  btn: {
    height: 52,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
  },
  btnInner: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  btnText: { fontSize: fs.lg, fontWeight: "600" },
  iconBtn: { padding: 6, borderRadius: radius.sm },
}));
