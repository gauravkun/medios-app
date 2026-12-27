import { View, Text } from "react-native";
import { useTheme } from "@/theme";
import { radius } from "@/theme/tokens";

export type RangeFlagT = { status: "info" | "normal" | "borderline" | "low" | "high" | "critical"; text: string };

const MARK: Record<string, string> = { info: "ℹ", normal: "✓", borderline: "•", low: "↓", high: "↑", critical: "‼" };

/** Coloured reference-range flag for an entered value or a calculation. Text wraps on narrow phones. */
export function RangeFlag({ flag, testID }: { flag?: RangeFlagT; testID?: string }) {
  const { colors } = useTheme();
  if (!flag) return null;
  const tone: Record<string, string> = {
    info: colors.info,
    normal: colors.success,
    borderline: colors.warning,
    low: colors.warning,
    high: colors.error,
    critical: colors.error,
  };
  const c = tone[flag.status];
  return (
    <View
      testID={testID}
      accessibilityLabel={`${flag.status}: ${flag.text}`}
      style={{
        flexShrink: 1,
        maxWidth: "100%",
        alignSelf: "flex-start",
        borderLeftWidth: 3,
        borderLeftColor: c,
        backgroundColor: colors.surfaceTertiary,
        borderRadius: radius.sm,
        paddingHorizontal: 8,
        paddingVertical: 4,
      }}
    >
      <Text style={{ color: c, fontSize: 12, fontWeight: "700", flexShrink: 1 }}>
        {MARK[flag.status]} {flag.text}
      </Text>
    </View>
  );
}

export function RefHint({ text }: { text?: string }) {
  const { colors } = useTheme();
  if (!text) return null;
  return <Text style={{ fontSize: 12, color: colors.muted }}>{text}</Text>;
}
