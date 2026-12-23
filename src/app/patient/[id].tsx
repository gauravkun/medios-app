import { memo, useCallback, useMemo, useState } from "react";
import { View, Text, Pressable, RefreshControl } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { FlashList, type ListRenderItem } from "@shopify/flash-list";
import { useQuery, type RefetchOptions } from "@tanstack/react-query";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { Icon, type IconName } from "@/components/Icon";
import { AppHeader, Avatar, Badge, Button, Card, EmptyState, Loading, Segmented } from "@/components/ui";
import type { DocumentItem } from "@/features/encounters/documents";
import { formatDate, medicineDetail, patientName, type Medicine } from "@/features/encounters/format";
import { useEncounters, useRefresh } from "@/features/encounters/hooks";
import { encounterRows, type PatientRow } from "@/features/encounters/list";
import { LoadError } from "@/features/encounters/LoadError";
import { backOrHub } from "@/features/history/back";
import { DocumentRow, EarlierEncounterRow, EncounterRow, RowGap } from "@/features/encounters/rows";

const TABS = ["Overview", "Encounters", "Meds", "Documents"];

const EMPTY: Record<string, { icon: IconName; title: string; subtitle: string }> = {
  Encounters: { icon: "clipboard", title: "No encounters yet", subtitle: "Tap New encounter to start one." },
  Meds: {
    icon: "package",
    title: "No medicines recorded",
    subtitle: "Medicines join this list when an encounter is completed.",
  },
  Documents: {
    icon: "file-text",
    title: "No documents yet",
    subtitle: "Open an encounter and choose Documents to make one.",
  },
};

const MedicineRow = memo(function MedicineRow({ medicine: m }: { medicine: Medicine }) {
  const styles = useStyles();
  return (
    <Card>
      <View style={styles.rowBetween}>
        <View style={{ flex: 1 }}>
          <Text style={styles.itemTitle}>
            {[m.generic_name || m.brand_name || "Name not recorded", m.strength].filter(Boolean).join(" ")}
          </Text>
          <Text style={styles.muted}>{medicineDetail(m)}</Text>
          {m.instructions ? <Text style={styles.instructions}>{m.instructions}</Text> : null}
          {/* Two doses of one medicine can be listed together; the date shows which came later. */}
          <Text style={styles.muted}>Added {formatDate(m.created_at)}</Text>
        </View>
        {m.source === "AI_OCR" ? <Badge label="OCR" tone="info" /> : null}
      </View>
    </Card>
  );
});

function PatientListRow({ row }: { row: PatientRow }) {
  if (row.kind === "hub") return <EncounterRow encounter={row.encounter} />;
  if (row.kind === "earlier") return <EarlierEncounterRow encounter={row.encounter} />;
  if (row.kind === "medicine") return <MedicineRow medicine={row.medicine} />;
  return <DocumentRow document={row.document} />;
}

export default function PatientProfile() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [tab, setTab] = useState("Overview");

  const patient = useQuery({ queryKey: ["patient", id], queryFn: () => apiFetch(`/patients/${id}`) });
  const hub = useEncounters(`patient_id=${id}`);
  const { data } = patient;

  const { refetch: refetchPatient } = patient;
  const { refetch: refetchHub } = hub;
  const refetch = useCallback(
    (options?: RefetchOptions) => Promise.all([refetchPatient(options), refetchHub(options)]),
    [refetchPatient, refetchHub],
  );
  const { refreshing, onRefresh } = useRefresh(refetch);

  const rows = useMemo<PatientRow[]>(() => {
    if (!data) return [];
    if (tab === "Encounters")
      return encounterRows(
        { encounters: hub.data?.encounters ?? [], ended: !hub.isLoading && !hub.hasNextPage },
        data.encounters,
      );
    if (tab === "Meds")
      return data.medications.map((medicine: Medicine) => ({ kind: "medicine", id: medicine.id, medicine }));
    if (tab === "Documents")
      return data.documents.map((document: DocumentItem) => ({ kind: "document", id: document.id, document }));
    return [];
  }, [tab, data, hub.data, hub.isLoading, hub.hasNextPage]);

  const renderItem = useCallback<ListRenderItem<PatientRow>>(({ item }) => <PatientListRow row={item} />, []);

  if (!data) {
    return (
      <View style={styles.container}>
        <AppHeader title="Patient" onBack={() => backOrHub(router)} />
        {patient.isLoading ? (
          <Loading />
        ) : (
          <LoadError what="this patient" error={patient.error} onRetry={refetchPatient} retrying={patient.isFetching} />
        )}
      </View>
    );
  }

  const p = data.patient;
  const fullName = patientName(p);
  const hubFailed = tab === "Encounters" && hub.isError;
  const hubLoading = tab === "Encounters" && (hub.isLoading || hub.isFetchingNextPage);
  const empty = EMPTY[tab];
  const loadMore = () => {
    if (tab === "Encounters" && hub.hasNextPage && !hub.isFetching && !hub.isError) hub.fetchNextPage();
  };

  return (
    <View style={styles.container}>
      <AppHeader
        title={fullName}
        subtitle={`${p.mrn} · ${p.patient_number}`}
        onBack={() => backOrHub(router)}
        testID="patient-header"
      />

      <FlashList
        data={rows}
        keyExtractor={(r) => r.id}
        getItemType={(r) => r.kind}
        renderItem={renderItem}
        ItemSeparatorComponent={RowGap}
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xxxl }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        onEndReached={loadMore}
        onEndReachedThreshold={0.5}
        ListEmptyComponent={
          empty && !hubFailed && !hubLoading ? <EmptyState {...empty} testID={`patient-empty-${tab}`} /> : null
        }
        ListFooterComponent={
          hubFailed ? (
            <LoadError
              what={hub.isFetchNextPageError ? "more encounters" : "the encounters"}
              error={hub.error}
              // Refetching reloads only the pages already on screen, which would leave the rest unlisted.
              onRetry={hub.isFetchNextPageError ? hub.fetchNextPage : refetchHub}
              retrying={hub.isFetching}
            />
          ) : hubLoading ? (
            <Loading />
          ) : null
        }
        ListHeaderComponent={
          <View style={styles.top}>
            <View style={styles.hero}>
              <Avatar name={fullName} size={56} />
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{fullName}</Text>
                <Text style={styles.meta}>
                  {p.age != null ? `${p.age} yrs` : "Age N/A"} · {p.sex || "—"} · {p.blood_group || "Blood N/A"}
                </Text>
              </View>
            </View>

            {data.ischemia_alert ? (
              <Pressable
                style={styles.ischemia}
                accessibilityRole="button"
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

            {tab === "Overview" ? (
              <>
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
              </>
            ) : null}
          </View>
        }
      />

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
  top: { gap: spacing.lg, marginBottom: spacing.md },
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
  instructions: { color: colors.onSurface, fontSize: fs.base, marginTop: 2 },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    backgroundColor: colors.surface,
  },
}));
