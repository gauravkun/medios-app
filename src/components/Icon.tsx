// Feather icon wrapper. Font is loaded in app/_layout.tsx via expo-font.
import type React from "react";
import type { ColorValue } from "react-native";
import Feather from "@react-native-vector-icons/feather";
import { useTheme } from "@/theme";

export type IconName = React.ComponentProps<typeof Feather>["name"];

type Props = {
  name: IconName;
  size?: number;
  color?: ColorValue;
};

export function Icon({ name, size = 22, color }: Props) {
  const { colors } = useTheme();
  return <Feather name={name} size={size} color={color || colors.onSurface} />;
}

export default Icon;
