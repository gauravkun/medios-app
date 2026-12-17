import { useState } from "react";
import { View, Text, ScrollView, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { AppHeader, Avatar, Badge, Button, Card, EmptyState, Loading, Segmented } from "@/components/ui";
import { STATUS_LABEL, statusTone } from "@/features/history";

const TABS = ["Overview", "Encounters", "Meds", "Documents"];

export default function PatientProfile() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [tab, setTab] = useState("Overview");

  const { data, isLoading } = useQuery({ queryKey: ["patient", id], queryFn: () => apiFetch(`/patients/${id}`) });

  const { data: structured } = useQuery({
    queryKey: ["clinical-encounters", id],
    queryFn: () => apiFetch<any>(`/clinical/encounters?patient_id=${id}&limit=50`),
  });

  if (isLoading || !data) {
    return (
      <View style={styles.container}>
        <AppHeader title="Patient" onBack={() => router.back()} />
        <Loading />
      </View>
    );
  }

  const p = data.patient;
  const fullName = `${p.first_name} ${p.last_name || ""}`.trim();

  return (
    <View style={styles.container}>
      <AppHeader
        title={fullName}
        subtitle={`${p.mrn} · ${p.patient_number}`}
        onBack={() => router.back()}
        testID="patient-header"
      />

      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 120, gap: spacing.lg }}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.hero}>
          <Avatar name={fullName} size={56} />
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>{fullName}</Text>
            <Text style={styles.meta}>
              {p.age ? `${p.age} yrs` : "Age N/A"} · {p.sex || "—"} · {p.blood_group || "Blood N/A"}
            </Text>
          </View>
        </View>

        {data.ischemia_alert ? (
          <Pressable
            style={styles.ischemia}
            onPress={() => router.push(`/ecg/${data.ischemia_alert.ecg_id}`)}
            testID="ischemia-alert"
          >
            <Icon name="alert-octagon" size={20} color={colors.onBrandPrimary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.ischemiaTitle}>Active ST elevation — follow-up needed</Text>
              <Text style={styles.ischemiaBody}>
                Confirmed ECG shows ST elevation in {(data.ischemia_alert.leads || []).join(", ")}
                {data.ischemia_alert.territory ? ` (${data.ischemia_alert.territory})` : ""}. Tap to review.
              </Text>
            </View>
            <Icon name="chevron-right" size={18} color={colors.onBrandPrimary} />
          </Pressable>
        ) : null}

        <Segmented options={TABS} value={tab} onChange={setTab} testID="patient-tabs" />

        {tab === "Overview" && (
          <View style={{ gap: spacing.md }}>
            <Card>
              <Text style={styles.cardTitle}>Demographics</Text>
              <InfoRow label="Phone" value={p.phone} />
              <InfoRow label="Blood group" value={p.blood_group} />
              <InfoRow label="MRN" value={p.mrn} />
            </Card>
            <Card>
              <Text style={styles.cardTitle}>Allergies & alerts</Text>
              {p.allergies && p.allergies.length ? (
                <View style={styles.chipWrap}>
                  {p.allergies.map((a: string) => (
                    <View key={a} style={styles.allergyChip}>
                      <Icon name="alert-triangle" size={13} color={colors.error} />
                      <Text style={styles.allergyText}>{a}</Text>
                    </View>
                  ))}
                </View>
              ) : (
                <Text style={styles.muted}>No allergies documented</Text>
              )}
            </Card>
          </View>
        )}

        {tab === "Encounters" && (
          <View style={{ gap: spacing.sm }}>
            <Text style={styles.groupLabel}>Structured histories</Text>
            {(structured?.items || []).length === 0 ? (
              <Text style={styles.muted}>None yet — tap “New encounter” to start one.</Text>
            ) : (
              structured.items.map((e: any) => (
                <Card key={e.id} onPress={() => router.push(`/history/${e.id}`)} testID={`patient-hist-${e.id}`}>
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.itemTitle}>{e.presenting_complaint || "No complaint"}</Text>
                      <Text style={styles.muted}>
                        {(e.encounter_at || "").slice(0, 10)} · {e.setting}
                      </Text>
                    </View>
                    <Badge label={STATUS_LABEL[e.status]} tone={statusTone(e.status)} />
                  </View>
                </Card>
              ))
            )}
            {data.encounters.length ? <Text style={styles.groupLabel}>Earlier encounters</Text> : null}
            {data.encounters.length === 0
              ? null
              : data.encounters.map((e: any) => (
                  <Card key={e.id} onPress={() => router.push(`/encounter/${e.id}`)} testID={`patient-enc-${e.id}`}>
                    <View style={styles.rowBetween}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.itemTitle}>
                          {e.encounter_type} · {e.department}
                        </Text>
                        <Text style={styles.muted}>
                          {(e.encounter_date || "").slice(0, 10)} · {e.complaints?.length || 0} complaint(s)
                        </Text>
                      </View>
                      <Badge
                        label={e.status === "draft" ? "Draft" : "Complete"}
                        tone={e.status === "draft" ? "warning" : "success"}
                      />
                    </View>
                  </Card>
                ))}
          </View>
        )}

        {tab === "Meds" && (
          <View style={{ gap: spacing.sm }}>
            {data.medications.length === 0 ? (
              <EmptyState
                icon="package"
                title="No medications"
                subtitle="Upload a prescription in an encounter to extract meds."
              />
            ) : (
              data.medications.map((m: any) => (
                <Card key={m.id}>
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.itemTitle}>
                        {m.generic_name || m.brand_name} {m.strength || ""}
                      </Text>
                      <Text style={styles.muted}>
                        {[m.route, m.frequency, m.duration].filter(Boolean).join(" · ") || "—"}
                      </Text>
                    </View>
                    {m.source === "AI_OCR" ? <Badge label="OCR" tone="info" /> : null}
                  </View>
                </Card>
              ))
            )}
          </View>
        )}

        {tab === "Documents" && (
          <View style={{ gap: spacing.sm }}>
            {data.documents.length === 0 ? (
              <EmptyState icon="file-text" title="No documents" subtitle="Generate notes from an encounter." />
            ) : (
              data.documents.map((d: any) => (
                <Card key={d.id} onPress={() => router.push(`/document/${d.id}`)} testID={`patient-doc-${d.id}`}>
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.itemTitle}>{d.title}</Text>
                      <Text style={styles.muted}>{(d.created_at || "").slice(0, 10)}</Text>
                    </View>
                    {d.ai_generated ? <Badge label="AI" tone="info" /> : null}
                  </View>
                </Card>
              ))
            )}
          </View>
        )}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Button
          title="New encounter"
          icon="plus"
          onPress={() => router.push(`/history/new?patientId=${id}`)}
          testID="patient-new-encounter"
        />
      </View>
    </View>
  );
}

function InfoRow({ label, value }: { label: string; value?: string }) {
  const styles = useStyles();
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value || "—"}</Text>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  hero: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  ischemia: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.error,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  ischemiaTitle: { color: colors.onBrandPrimary, fontSize: fs.base, fontWeight: "800" },
  ischemiaBody: { color: colors.onBrandPrimary, fontSize: fs.sm, marginTop: 2, opacity: 0.95 },
  name: { color: colors.onSurface, fontSize: fs.xxl, fontWeight: "800" },
  meta: { color: colors.muted, fontSize: fs.base, marginTop: 2 },
  cardTitle: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700", marginBottom: spacing.sm },
  infoRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: spacing.xs },
  infoLabel: { color: colors.muted, fontSize: fs.base },
  infoValue: { color: colors.onSurface, fontSize: fs.base, fontWeight: "600" },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  allergyChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#FEE2E2",
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  allergyText: { color: colors.error, fontSize: fs.base, fontWeight: "600" },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.md },
  itemTitle: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "600" },
  muted: { color: colors.muted, fontSize: fs.base, marginTop: 1 },
  groupLabel: {
    color: colors.muted,
    fontSize: fs.sm,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginTop: spacing.sm,
  },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    backgroundColor: colors.surface,
  },
}));
