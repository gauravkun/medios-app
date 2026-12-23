// The editable fields of one medicine, used by the medicine form and by the review of a read prescription.
import { Text, View } from "react-native";

import { Chip, Field } from "@/components/ui";
import { makeStyles } from "@/theme";
import { fs, spacing } from "@/theme/tokens";
import {
  addPhrase,
  FREQUENCIES,
  HOW_TO_PHRASES,
  INSTRUCTIONS_MAX,
  SHORT_MAX,
  TIMES,
  toggleTime,
  type MedicineForm,
} from "./medicine";
import { Tick } from "./controls";

export function MedicineFields({
  form,
  onChange,
  notRead,
  disabled,
  testID,
}: {
  form: MedicineForm;
  onChange: (form: MedicineForm) => void;
  /** Set when reviewing a read prescription: empty fields say "Not read" instead of giving an example. */
  notRead?: string[];
  /** Read-only while the medicine is being saved: a change made now would be lost. */
  disabled?: boolean;
  testID: string;
}) {
  const styles = useStyles();
  const set = (patch: Partial<MedicineForm>) => onChange({ ...form, ...patch });
  const hint = (field: string, example: string) => {
    if (!notRead) return example;
    return notRead.includes(field) ? "Not read" : "Not entered";
  };
  return (
    <View style={styles.fields}>
      <Field
        label="Medicine name (generic)"
        accessibilityLabel="Medicine name, required"
        value={form.generic_name}
        onChangeText={(generic_name) => set({ generic_name })}
        editable={!disabled}
        placeholder={hint("name", "Required, e.g. Paracetamol")}
        maxLength={SHORT_MAX}
        autoCorrect={false}
        testID={`${testID}-name`}
      />
      <Field
        label="Strength"
        accessibilityLabel="Strength"
        value={form.strength}
        onChangeText={(strength) => set({ strength })}
        editable={!disabled}
        placeholder={hint("strength", "e.g. 500 mg")}
        autoCorrect={false}
        maxLength={SHORT_MAX}
        testID={`${testID}-strength`}
      />
      <Field
        label="Frequency"
        accessibilityLabel="Frequency"
        value={form.frequency}
        onChangeText={(frequency) => set({ frequency })}
        editable={!disabled}
        placeholder={hint("frequency", "e.g. BD, or every 8 hours")}
        autoCorrect={false}
        maxLength={SHORT_MAX}
        testID={`${testID}-frequency`}
      />
      {notRead ? null : (
        <View style={styles.wrap}>
          {FREQUENCIES.map((f) => (
            <Chip
              key={f}
              label={f}
              selected={form.frequency.trim().toUpperCase() === f}
              onPress={() => set({ frequency: f })}
              disabled={disabled}
              testID={`${testID}-frequency-${f}`}
            />
          ))}
        </View>
      )}
      <Field
        label="Duration"
        accessibilityLabel="Duration"
        value={form.duration}
        onChangeText={(duration) => set({ duration })}
        editable={!disabled}
        placeholder={hint("duration", "e.g. 5 days")}
        maxLength={SHORT_MAX}
        testID={`${testID}-duration`}
      />
      <Text style={styles.label}>{notRead ? "Time of day (not read, tick if known)" : "Time of day"}</Text>
      <View style={styles.wrap}>
        {TIMES.map((t) => (
          <Tick
            key={t.key}
            label={t.label}
            checked={form.time_of_day.includes(t.key)}
            onPress={() => set({ time_of_day: toggleTime(form.time_of_day, t.key) })}
            disabled={disabled}
            testID={`${testID}-time-${t.key}`}
          />
        ))}
      </View>
      <Field
        label="How to take it"
        accessibilityLabel="How to take it"
        value={form.instructions}
        onChangeText={(instructions) => set({ instructions })}
        editable={!disabled}
        placeholder={hint("route", "e.g. after food")}
        maxLength={INSTRUCTIONS_MAX}
        multiline
        style={styles.multiline}
        testID={`${testID}-instructions`}
      />
      {notRead ? null : (
        <View style={styles.wrap}>
          {HOW_TO_PHRASES.map((p) => (
            <Chip
              key={p}
              label={p}
              onPress={() => set({ instructions: addPhrase(form.instructions, p) })}
              disabled={disabled}
              testID={`${testID}-phrase-${p}`}
            />
          ))}
        </View>
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  fields: { gap: spacing.md },
  label: { color: colors.onSurfaceSecondary, fontSize: fs.base, fontWeight: "600" },
  wrap: { flexDirection: "row", flexWrap: "wrap", columnGap: spacing.lg, rowGap: spacing.sm },
  multiline: { minHeight: 72, textAlignVertical: "top" },
}));
