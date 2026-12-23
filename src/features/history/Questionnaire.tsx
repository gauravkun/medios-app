// Dynamic clinical questionnaire renderer driven by a question schema.
import React from "react";
import { Text, View } from "react-native";
import Slider from "@react-native-community/slider";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { Chip, Field, Segmented } from "@/components/ui";

export type SchemaField = {
  id: string;
  label: string;
  type: string;
  options?: string[];
  min?: number;
  max?: number;
  priority?: string;
  conditional?: { field: string; value?: string; in?: string[] };
};
export type Schema = { sections: { name: string; fields: SchemaField[] }[] };

const DURATION_UNITS = ["minutes", "hours", "days", "weeks", "months", "years"];

export function SchemaForm({
  schema,
  value,
  onChange,
}: {
  schema: Schema;
  value: Record<string, any>;
  onChange: (v: Record<string, any>) => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();

  const set = (id: string, v: any) => onChange({ ...value, [id]: v });

  const renderField = (f: SchemaField) => {
    if (f.conditional) {
      const c: any = f.conditional;
      const parent = value[c.field];
      const wanted: string[] = c.in ? c.in : [c.value];
      const ok = Array.isArray(parent) ? parent.some((x) => wanted.includes(x)) : wanted.includes(parent);
      if (!ok) return null;
    }
    const v = value[f.id];

    if (f.type === "yes_no_unknown") {
      return (
        <View key={f.id} style={styles.field}>
          <Text style={styles.label}>{f.label}</Text>
          <Segmented
            options={["Yes", "No", "Unknown"]}
            value={v || ""}
            onChange={(nv) => set(f.id, nv)}
            testID={`q-${f.id}`}
          />
        </View>
      );
    }

    if (f.type === "single_select") {
      return (
        <View key={f.id} style={styles.field}>
          <Text style={styles.label}>{f.label}</Text>
          <View style={styles.chipWrap}>
            {(f.options || []).map((o) => (
              <Chip
                key={o}
                label={o}
                selected={v === o}
                testID={`q-${f.id}-${o}`}
                onPress={() => set(f.id, v === o ? null : o)}
              />
            ))}
          </View>
        </View>
      );
    }
    if (f.type === "multi_select") {
      const arr: string[] = Array.isArray(v) ? v : [];
      return (
        <View key={f.id} style={styles.field}>
          <Text style={styles.label}>{f.label}</Text>
          <View style={styles.chipWrap}>
            {(f.options || []).map((o) => {
              const sel = arr.includes(o);
              return (
                <Chip
                  key={o}
                  label={o}
                  selected={sel}
                  testID={`q-${f.id}-${o}`}
                  onPress={() => set(f.id, sel ? arr.filter((x) => x !== o) : [...arr, o])}
                />
              );
            })}
          </View>
        </View>
      );
    }
    if (f.type === "yes_no") {
      return (
        <View key={f.id} style={styles.field}>
          <Text style={styles.label}>{f.label}</Text>
          <Segmented options={["Yes", "No"]} value={v || ""} onChange={(nv) => set(f.id, nv)} testID={`q-${f.id}`} />
        </View>
      );
    }
    if (f.type === "scale") {
      const min = f.min ?? 0;
      const max = f.max ?? 10;
      const cur = typeof v === "number" ? v : min;
      return (
        <View key={f.id} style={styles.field}>
          <View style={styles.scaleHeader}>
            <Text style={styles.label}>{f.label}</Text>
            <View style={styles.scaleBadge}>
              <Text style={styles.scaleBadgeText}>{typeof v === "number" ? `${v}/${max}` : "Not answered"}</Text>
            </View>
          </View>
          <Slider
            style={{ width: "100%", height: 40 }}
            minimumValue={min}
            maximumValue={max}
            step={1}
            value={cur}
            minimumTrackTintColor={colors.brandPrimary}
            maximumTrackTintColor={colors.border}
            thumbTintColor={colors.brandPrimary}
            onValueChange={(nv) => set(f.id, Math.round(nv))}
            testID={`q-${f.id}`}
          />
        </View>
      );
    }
    if (f.type === "duration") {
      const dv = v && typeof v === "object" ? v : { value: "", unit: "days" };
      return (
        <View key={f.id} style={styles.field}>
          <Text style={styles.label}>{f.label}</Text>
          <View style={{ flexDirection: "row", gap: spacing.sm, alignItems: "center" }}>
            <View style={{ width: 90 }}>
              <Field
                keyboardType="number-pad"
                placeholder="0"
                value={String(dv.value ?? "")}
                onChangeText={(t) => set(f.id, { ...dv, value: t.replace(/[^0-9]/g, "") })}
                testID={`q-${f.id}-value`}
              />
            </View>
            <View style={[styles.chipWrap, { flex: 1 }]}>
              {DURATION_UNITS.map((u) => (
                <Chip
                  key={u}
                  label={u}
                  selected={dv.unit === u}
                  onPress={() => set(f.id, { ...dv, unit: u })}
                  testID={`q-${f.id}-unit-${u}`}
                />
              ))}
            </View>
          </View>
        </View>
      );
    }
    if (f.type === "number") {
      return (
        <View key={f.id} style={styles.field}>
          <Field
            label={f.label}
            keyboardType="numeric"
            value={v != null ? String(v) : ""}
            onChangeText={(t) => set(f.id, t)}
            placeholder="Enter value"
            testID={`q-${f.id}`}
          />
        </View>
      );
    }
    // text / date / default
    return (
      <View key={f.id} style={styles.field}>
        <Field
          label={f.label}
          value={v != null ? String(v) : ""}
          onChangeText={(t) => set(f.id, t)}
          placeholder="Type or leave blank"
          multiline={f.type === "text"}
          testID={`q-${f.id}`}
        />
      </View>
    );
  };

  return (
    <View style={{ gap: spacing.lg }}>
      {schema.sections.map((sec) => (
        <View key={sec.name} style={styles.section}>
          <Text style={styles.sectionName}>{sec.name}</Text>
          {sec.fields.map(renderField)}
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  section: { gap: spacing.md },
  sectionName: {
    color: colors.brandPrimary,
    fontSize: fs.sm,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  field: { gap: spacing.sm },
  label: { color: colors.onSurfaceSecondary, fontSize: fs.base, fontWeight: "600" },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  scaleHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  scaleBadge: {
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  scaleBadgeText: { color: colors.onBrandPrimary, fontWeight: "700", fontSize: fs.base },
}));
