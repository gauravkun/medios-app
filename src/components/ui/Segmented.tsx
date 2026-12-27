import { Pressable, Text, View } from "react-native";

import { makeStyles } from "@/theme";
import { radius, fs } from "@/theme/tokens";
import { haptic } from "./haptic";

export function Segmented({
  options,
  value,
  onChange,
  testID,
}: {
  options: string[];
  value: string;
  onChange: (v: string) => void;
  testID?: string;
}) {
  const styles = useStyles();
  return (
    <View style={styles.segment} testID={testID}>
      {options.map((o) => {
        const active = o === value;
        return (
          <Pressable
            key={o}
            testID={`segment-${o}`}
            onPress={() => {
              haptic("select");
              onChange(o);
            }}
            style={[styles.segmentItem, active && styles.segmentItemActive]}
          >
            <Text style={[styles.segmentText, active && styles.segmentTextActive]} numberOfLines={1}>
              {o}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  segment: {
    flexDirection: "row",
    backgroundColor: colors.surfaceTertiary,
    borderRadius: radius.md,
    padding: 3,
  },
  segmentItem: { flex: 1, height: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.sm },
  segmentItemActive: {
    backgroundColor: colors.surfaceRaised,
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  segmentText: { color: colors.muted, fontSize: fs.base, fontWeight: "500" },
  segmentTextActive: { color: colors.onSurface, fontWeight: "700" },
}));
