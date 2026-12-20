import { useState } from "react";
import { View, Text, ScrollView, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch, type ApiBody } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { AppHeader, Avatar, Button, Chip, Field } from "@/components/ui";
import { useToast } from "@/components/toast";

export default function NewEncounter() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();

  const [search, setSearch] = useState("");
  const [patient, setPatient] = useState<any>(null);
  const [encType, setEncType] = useState("OPD");
  const [dept, setDept] = useState("General Medicine");

  const { data: patients } = useQuery({
    queryKey: ["patients", search],
    queryFn: () => apiFetch(`/patients${search ? `?search=${encodeURIComponent(search)}` : ""}`),
  });
  const { data: meta } = useQuery({ queryKey: ["meta"], queryFn: () => apiFetch("/meta") });

  const mut = useMutation({
    mutationFn: () =>
      apiFetch("/encounters", {
        method: "POST",
        body: { patient_id: patient.id, department: dept, encounter_type: encType } satisfies ApiBody<"EncounterBody">,
      }),
    onSuccess: (e: any) => {
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      setPatient(null);
      router.push(`/encounter/${e.id}`);
    },
    onError: () => toast.show("Couldn't start encounter.", "error"),
  });

  return (
    <View style={styles.container}>
      <AppHeader title="New Encounter" subtitle="Start in under 2 minutes" testID="new-encounter-header" />
      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 120, gap: spacing.xl }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={{ gap: spacing.md }}>
          <Text style={styles.label}>1. Select patient</Text>
          <View style={styles.searchBox}>
            <Icon name="search" size={18} color={colors.muted} />
            <Field
              placeholder="Search patients"
              value={search}
              onChangeText={setSearch}
              style={styles.searchInput}
              testID="enc-patient-search"
            />
          </View>
          <View style={{ gap: spacing.sm }}>
            {(patients || []).slice(0, 6).map((p: any) => {
              const sel = patient?.id === p.id;
              return (
                <Pressable
                  key={p.id}
                  testID={`enc-patient-${p.id}`}
                  onPress={() => setPatient(p)}
                  style={[styles.patientRow, sel && styles.patientRowSel]}
                >
                  <Avatar name={`${p.first_name} ${p.last_name || ""}`} size={40} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.pName}>
                      {p.first_name} {p.last_name || ""}
                    </Text>
                    <Text style={styles.meta}>
                      {p.age ? `${p.age}y` : ""} {p.sex || ""} · {p.mrn}
                    </Text>
                  </View>
                  {sel ? <Icon name="check-circle" size={22} color={colors.brandPrimary} /> : null}
                </Pressable>
              );
            })}
            <Pressable style={styles.addPatient} onPress={() => router.push("/patient/new")} testID="enc-new-patient">
              <Icon name="user-plus" size={18} color={colors.brandPrimary} />
              <Text style={styles.addPatientText}>Add new patient</Text>
            </Pressable>
          </View>
        </View>

        <View style={{ gap: spacing.md }}>
          <Text style={styles.label}>2. Encounter type</Text>
          <View style={styles.chips}>
            {(meta?.encounter_types || []).map((t: string) => (
              <Chip key={t} label={t} selected={encType === t} onPress={() => setEncType(t)} testID={`enc-type-${t}`} />
            ))}
          </View>
        </View>

        <View style={{ gap: spacing.md }}>
          <Text style={styles.label}>3. Department</Text>
          <View style={styles.chips}>
            {(meta?.departments || []).slice(0, 12).map((d: string) => (
              <Chip key={d} label={d} selected={dept === d} onPress={() => setDept(d)} testID={`enc-dept-${d}`} />
            ))}
          </View>
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Button
          title={patient ? `Start encounter for ${patient.first_name}` : "Select a patient to continue"}
          icon="arrow-right"
          disabled={!patient}
          loading={mut.isPending}
          onPress={() => mut.mutate()}
          testID="enc-start"
        />
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surface },
  label: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.surfaceTertiary,
    borderRadius: radius.md,
    paddingLeft: spacing.md,
  },
  searchInput: { flex: 1, backgroundColor: "transparent", borderWidth: 0, paddingHorizontal: 0 },
  patientRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  patientRowSel: { borderColor: colors.brandPrimary, backgroundColor: colors.brandSecondary },
  pName: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "600" },
  meta: { color: colors.muted, fontSize: fs.base, marginTop: 1 },
  addPatient: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.md },
  addPatientText: { color: colors.brandPrimary, fontSize: fs.lg, fontWeight: "600" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    backgroundColor: colors.surface,
  },
}));
