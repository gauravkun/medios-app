import { useState } from "react";
import { View, Text, ScrollView, KeyboardAvoidingView, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { makeStyles } from "@/theme";
import { spacing, fs } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { AppHeader, Badge, Button, Card, Chip, Field, Loading } from "@/components/ui";
import { useToast } from "@/components/toast";

const VITALS: { key: string; label: string; units: string[]; two?: boolean }[] = [
  { key: "bp", label: "Blood pressure", units: ["mmHg"], two: true },
  { key: "hr", label: "Heart rate", units: ["bpm"] },
  { key: "rr", label: "Respiratory rate", units: ["/min"] },
  { key: "temp", label: "Temperature", units: ["°C", "°F"] },
  { key: "spo2", label: "SpO₂", units: ["%"] },
  { key: "glucose", label: "Blood glucose", units: ["mg/dL", "mmol/L"] },
  { key: "weight", label: "Weight", units: ["kg", "lb"] },
  { key: "height", label: "Height", units: ["cm", "in"] },
  { key: "gcs", label: "GCS (if applicable)", units: ["score"] },
];
const SOURCES = [
  { key: "measured", label: "Measured" },
  { key: "device", label: "Device" },
  { key: "reported", label: "Reported" },
  { key: "imported", label: "Imported" },
];
const blank = (units: Record<string, string>) =>
  Object.fromEntries(VITALS.map((x) => [x.key, { v: "", v2: "", unit: units[x.key] || x.units[0] }]));

export default function VitalsScreen() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [form, setForm] = useState<Record<string, { v: string; v2: string; unit: string }>>(blank({}));
  const [source, setSource] = useState("measured");
  const [error, setError] = useState<string | null>(null);

  const enc = useQuery({
    queryKey: ["clinical-encounter", id],
    queryFn: () => apiFetch<any>(`/clinical/encounters/${id}`),
  });
  const q = useQuery({
    queryKey: ["clinical-vitals", id],
    queryFn: () => apiFetch<any>(`/clinical/encounters/${id}/vitals`),
  });
  const locked = ["completed", "closed"].includes(enc.data?.encounter?.status);
  const set = (k: string, patch: any) => setForm((f) => ({ ...f, [k]: { ...f[k], ...patch } }));
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["clinical-vitals", id] });
    qc.invalidateQueries({ queryKey: ["clinical-encounter", id] });
  };

  const saveMut = useMutation({
    mutationFn: () => {
      const at = new Date().toISOString();
      const vitals = VITALS.filter((x) => form[x.key].v.trim() !== "" || (x.two && form[x.key].v2.trim() !== "")).map(
        (x) => {
          const f = form[x.key];
          const value = Number(f.v);
          const value_2 = x.two ? Number(f.v2) : undefined;
          if (f.v.trim() === "" || isNaN(value) || (x.two && (f.v2.trim() === "" || isNaN(value_2!))))
            throw new Error(`${x.label}: enter a valid number${x.two ? " for both systolic and diastolic" : ""}`);
          return { name: x.key, value, ...(x.two ? { value_2 } : {}), unit: f.unit, source, captured_at: at };
        },
      );
      if (!vitals.length) throw new Error("Enter at least one measurement");
      return apiFetch(`/clinical/encounters/${id}/vitals`, { method: "POST", body: { vitals } });
    },
    onSuccess: () => {
      setError(null);
      setForm(blank(Object.fromEntries(VITALS.map((x) => [x.key, form[x.key].unit]))));
      refresh();
      toast.show("Vitals saved", "success");
    },
    onError: (e: any) => setError(e.message), // typed values are kept — no data loss
  });
  const retract = useMutation({
    mutationFn: (vid: string) =>
      apiFetch(`/clinical/encounters/${id}/vitals/${vid}/retract`, {
        method: "POST",
        body: { reason: "Entered in error" },
      }),
    onSuccess: refresh,
    onError: (e: any) => toast.show(e.message, "error"),
  });

  const rows = q.data?.vitals || [];
  const label = (k: string) => VITALS.find((x) => x.key === k)?.label || k;
  return (
    <View style={styles.container}>
      <AppHeader
        title="Vital signs"
        subtitle="Original values & units are stored unchanged"
        onBack={() => router.back()}
        testID="vitals-header"
      />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: insets.bottom + 110 }}
        >
          {locked ? (
            <Card>
              <Text style={styles.muted}>
                This encounter is {enc.data?.encounter?.status}. Reopen it from the encounter page to add or correct
                vitals.
              </Text>
            </Card>
          ) : (
            <Card style={{ gap: spacing.md }}>
              <Text style={styles.muted}>
                Fill only what you measured. A blank value is recorded as “not recorded”, never as normal.
              </Text>
              {VITALS.map((x) => (
                <View key={x.key} style={styles.vRow}>
                  <Text style={styles.vLabel}>{x.label}</Text>
                  <View style={styles.vInputs}>
                    <View style={{ flex: 1 }}>
                      <Field
                        value={form[x.key].v}
                        onChangeText={(t) => set(x.key, { v: t })}
                        keyboardType="decimal-pad"
                        placeholder={x.two ? "Systolic" : "Value"}
                        testID={`vital-${x.key}`}
                      />
                    </View>
                    {x.two ? (
                      <View style={{ flex: 1 }}>
                        <Field
                          value={form[x.key].v2}
                          onChangeText={(t) => set(x.key, { v2: t })}
                          keyboardType="decimal-pad"
                          placeholder="Diastolic"
                          testID={`vital-${x.key}-2`}
                        />
                      </View>
                    ) : null}
                  </View>
                  {x.units.length > 1 ? (
                    <View style={styles.wrap}>
                      {x.units.map((u) => (
                        <Chip
                          key={u}
                          label={u}
                          selected={form[x.key].unit === u}
                          onPress={() => set(x.key, { unit: u })}
                          testID={`vital-${x.key}-unit-${u}`}
                        />
                      ))}
                    </View>
                  ) : (
                    <Text style={styles.unit}>{x.units[0]}</Text>
                  )}
                </View>
              ))}
              <Text style={styles.vLabel}>Source</Text>
              <View style={styles.wrap}>
                {SOURCES.map((s) => (
                  <Chip
                    key={s.key}
                    label={s.label}
                    selected={source === s.key}
                    onPress={() => setSource(s.key)}
                    testID={`vital-source-${s.key}`}
                  />
                ))}
              </View>
              {error ? (
                <Text style={styles.err} testID="vitals-error">
                  {error}
                </Text>
              ) : null}
            </Card>
          )}

          <Text style={styles.section}>Recorded</Text>
          {q.isLoading ? (
            <Loading />
          ) : rows.length === 0 ? (
            <Text style={styles.muted}>No vitals recorded yet.</Text>
          ) : (
            rows.map((v: any) => (
              <Card key={v.id} testID={`vital-row-${v.id}`}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.vLabel, v.status !== "active" && styles.strike]}>
                      {label(v.name)}: {v.value}
                      {v.value_2 != null ? `/${v.value_2}` : ""} {v.unit}
                    </Text>
                    <Text style={styles.muted}>
                      {new Date(v.captured_at).toLocaleString()} · {v.source}
                    </Text>
                  </View>
                  {v.status !== "active" ? (
                    <Badge label="Entered in error" tone="danger" />
                  ) : !locked ? (
                    <Button
                      title="Mark error"
                      variant="ghost"
                      onPress={() => retract.mutate(v.id)}
                      style={{ height: 44 }}
                      testID={`vital-retract-${v.id}`}
                    />
                  ) : null}
                </View>
              </Card>
            ))
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      {!locked ? (
        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
          <Button
            title="Save measurements"
            icon="save"
            onPress={() => saveMut.mutate()}
            loading={saveMut.isPending}
            testID="vitals-save"
          />
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  vRow: { gap: spacing.sm, paddingBottom: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.divider },
  vLabel: { color: colors.onSurface, fontSize: fs.base, fontWeight: "700" },
  vInputs: { flexDirection: "row", gap: spacing.sm },
  unit: { color: colors.muted, fontSize: fs.sm, fontWeight: "600" },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  section: { color: colors.muted, fontSize: fs.sm, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.6 },
  muted: { color: colors.muted, fontSize: fs.sm },
  err: { color: colors.error, fontSize: fs.base, fontWeight: "600" },
  strike: { textDecorationLine: "line-through", color: colors.muted },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    backgroundColor: colors.surface,
  },
}));
