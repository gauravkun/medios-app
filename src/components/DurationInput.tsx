// Duration answer: slider for quick entry + exact number field + unit chips.
// Value shape (stored as-is): { amount: number, unit: "minutes" | "hours" | "days" | "weeks" | "months" | "years" }
import { useEffect, useRef, useState } from "react";
import { View, Text } from "react-native";
import Slider from "@react-native-community/slider";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs } from "@/theme/tokens";
import { Chip, Field } from "@/components/ui";
import { useToast } from "@/components/toast";

export type Duration = { amount: number; unit: string };
const UNITS: { key: string; max: number }[] = [
  { key: "minutes", max: 60 },
  { key: "hours", max: 72 },
  { key: "days", max: 60 },
  { key: "weeks", max: 52 },
  { key: "months", max: 24 },
  { key: "years", max: 50 },
];

export function DurationInput({
  value,
  onCommit,
  disabled,
  testID,
}: {
  value?: Duration | null;
  onCommit: (v: Duration | null) => void;
  disabled?: boolean;
  testID?: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { show } = useToast();
  const [unit, setUnit] = useState(value?.unit || "days");
  const [amount, setAmount] = useState<number>(value?.amount ?? 0);
  const [text, setText] = useState(value?.amount != null ? String(value.amount) : "");
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync editable draft from server data
    setUnit(value?.unit || "days");
    setAmount(value?.amount ?? 0);
    setText(value?.amount != null ? String(value.amount) : "");
  }, [value?.amount, value?.unit]);

  const max = UNITS.find((u) => u.key === unit)?.max || 60;
  const commit = (a: number, u: string) => {
    if (!(a > 0) || a > 1000) {
      setErr("Enter a number greater than 0 (max 1000)");
      return false;
    }
    setErr(null);
    if (a !== value?.amount || u !== value?.unit) onCommit({ amount: a, unit: u });
    return true;
  };
  const commitTyped = () => {
    if (text.trim() === "") return true;
    return commit(Number(text), unit);
  };
  // On a phone the field can go away (next section, back) without losing focus first.
  const leave = useRef(() => {});
  useEffect(() => {
    leave.current = () => {
      if (commitTyped()) return;
      show(`The duration “${text.trim()}” is not saved. Enter a number only, and choose the unit.`, "error");
    };
  });
  useEffect(() => () => leave.current(), []);
  const label = amount > 0 ? `${amount} ${amount === 1 ? unit.slice(0, -1) : unit}` : "Not set";

  return (
    <View style={{ gap: spacing.sm }} testID={testID}>
      <View style={styles.row}>
        <Text style={styles.value} testID={testID ? `${testID}-label` : undefined}>
          {label}
        </Text>
        <View style={{ width: 110 }}>
          <Field
            value={text}
            editable={!disabled}
            keyboardType="decimal-pad"
            placeholder="Exact"
            onChangeText={(t) => {
              setText(t);
              const n = Number(t);
              if (t.trim() !== "" && !isNaN(n)) setAmount(n);
            }}
            onBlur={commitTyped}
            testID={testID ? `${testID}-amount` : undefined}
          />
        </View>
      </View>
      <Slider
        minimumValue={0}
        maximumValue={max}
        step={1}
        value={Math.min(amount, max)}
        disabled={disabled}
        minimumTrackTintColor={colors.brandPrimary}
        maximumTrackTintColor={colors.border}
        thumbTintColor={colors.brandPrimary}
        onValueChange={(v) => {
          setAmount(v);
          setText(String(v));
        }}
        onSlidingComplete={(v) => v > 0 && commit(v, unit)}
        style={{ height: 44 }}
        testID={testID ? `${testID}-slider` : undefined}
      />
      <View style={styles.wrap}>
        {UNITS.map((u) => (
          <Chip
            key={u.key}
            label={u.key}
            selected={unit === u.key}
            testID={testID ? `${testID}-unit-${u.key}` : undefined}
            onPress={() => {
              if (disabled) return;
              setUnit(u.key);
              if (amount > 0) commit(amount, u.key);
            }}
          />
        ))}
      </View>
      <Text style={styles.hint}>
        Slide for a quick value or type the exact number. Values above the slider range can be typed.
      </Text>
      {err ? <Text style={styles.err}>{err}</Text> : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.md },
  value: { flex: 1, color: colors.onSurface, fontSize: fs.xl, fontWeight: "800" },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  hint: { color: colors.muted, fontSize: fs.sm },
  err: { color: colors.error, fontSize: fs.sm, fontWeight: "600" },
}));
