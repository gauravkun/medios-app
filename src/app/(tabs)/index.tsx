import { useEffect, useState } from "react";
import { View, Text, ScrollView, RefreshControl, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/features/auth";
import { Icon } from "@/components/Icon";
import { Card, Loading, Avatar } from "@/components/ui";
import { patientDetail, patientName } from "@/features/encounters/format";
import { useRefresh } from "@/features/encounters/hooks";
import { pendingWork, type HubEncounter } from "@/features/encounters/list";
import { LoadError } from "@/features/encounters/LoadError";
import { RemoveEncounterDialog } from "@/features/encounters/RemoveEncounterDialog";
import { EarlierEncounterRow, EncounterRow } from "@/features/encounters/rows";

// Device local time. Before 05:00 still counts as the evening before.
function greeting() {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return "Good morning";
  if (h >= 12 && h < 17) return "Good afternoon";
  return "Good evening";
}

// Checked every minute so it flips on time; React skips the re-render while the text is unchanged.
function useGreeting() {
  const [text, setText] = useState(greeting);
  useEffect(() => {
    const id = setInterval(() => setText(greeting()), 60_000);
    return () => clearInterval(id);
  }, []);
  return text;
}

const QUICK = [
  {
    key: "encounter",
    label: "New Encounter",
    icon: "plus-circle",
    tint: "brandPrimary",
    route: "/(tabs)/new-encounter",
  },
  { key: "patient", label: "New Patient", icon: "user-plus", tint: "info", route: "/patient/new" },
  { key: "patients", label: "Patients", icon: "users", tint: "success", route: "/(tabs)/patients" },
  { key: "documents", label: "Documents", icon: "file-text", tint: "warning", route: "/(tabs)/documents" },
] as const;

function StatCard({ label, value, icon, tone }: any) {
  const styles = useStyles();
  return (
    <View style={styles.statCard}>
      <Icon name={icon} size={18} color={tone} />
      <Text style={styles.statValue}>{value ?? "–"}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

export default function Home() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const hello = useGreeting();

  const [removing, setRemoving] = useState<HubEncounter | null>(null);

  const { data, error, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => apiFetch("/dashboard"),
  });
  const { refreshing, onRefresh } = useRefresh(refetch);

  const stats = data?.stats || {};
  const { unfinished, earlierDrafts } = pendingWork(data ?? {});

  if (isLoading) return <Loading label="Loading your workspace…" />;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={{ paddingTop: insets.top + spacing.md, paddingBottom: spacing.xxxl }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brandPrimary} />}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.greeting}>{hello},</Text>
          <Text style={styles.name} testID="home-doctor-name">
            {user?.name || "Doctor"}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open profile"
          onPress={() => router.push("/(tabs)/profile")}
          style={({ pressed }) => [styles.profile, pressed && { opacity: 0.7 }]}
          testID="home-profile"
        >
          <Avatar name={user?.name} size={46} />
        </Pressable>
      </View>

      {data ? (
        <View style={styles.statsRow}>
          <StatCard label="Seen today" value={stats.patients_today} icon="user-check" tone={colors.info} />
          <StatCard label="Docs done" value={stats.documents_completed} icon="check-circle" tone={colors.success} />
          <StatCard label="Pending" value={stats.documents_pending} icon="clock" tone={colors.warning} />
        </View>
      ) : (
        <LoadError what="your workspace" error={error} onRetry={refetch} retrying={isFetching} />
      )}
      {data && error ? (
        <Text style={styles.stale} accessibilityRole="alert" testID="home-stale">
          Could not refresh. This list may be out of date.
        </Text>
      ) : null}

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Quick actions</Text>
        <View style={styles.grid}>
          {QUICK.map((q) => (
            <Pressable
              key={q.key}
              testID={`quick-${q.key}`}
              onPress={() => router.push(q.route as any)}
              style={({ pressed }) => [styles.quickCard, pressed && { opacity: 0.85 }]}
            >
              <View style={[styles.quickIcon, { backgroundColor: colors[q.tint] + "18" }]}>
                <Icon name={q.icon} size={24} color={colors[q.tint]} />
              </View>
              <Text style={styles.quickLabel}>{q.label}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      {unfinished ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Unfinished encounters</Text>
          {unfinished.items.length === 0 ? (
            <Card>
              <Text style={styles.muted}>None. Encounters you start stay here until you complete them.</Text>
            </Card>
          ) : (
            unfinished.items.map((e) => <EncounterRow key={e.id} encounter={e} showPatient onRemove={setRemoving} />)
          )}
          {unfinished.total > unfinished.items.length ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push("/history")}
              style={({ pressed }) => [styles.seeAll, pressed && { opacity: 0.7 }]}
              testID="unfinished-see-all"
            >
              <Text style={styles.seeAllText}>See all ({unfinished.total})</Text>
              <Icon name="chevron-right" size={18} color={colors.brandPrimary} />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {earlierDrafts.length ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Earlier drafts</Text>
          {earlierDrafts.map((e) => (
            <EarlierEncounterRow key={e.id} encounter={e} />
          ))}
        </View>
      ) : null}

      {data ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Recent patients</Text>
          {(data.recent_patients || []).length === 0 ? (
            <Card>
              <Text style={styles.muted}>No patients yet. Create your first patient to start.</Text>
            </Card>
          ) : (
            data.recent_patients.map((p: any) => (
              <Card key={p.id} onPress={() => router.push(`/patient/${p.id}`)} testID={`recent-patient-${p.id}`}>
                <View style={styles.patientRow}>
                  <Avatar name={patientName(p)} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemTitle}>{patientName(p)}</Text>
                    <Text style={styles.muted}>{patientDetail(p)}</Text>
                  </View>
                  <Icon name="chevron-right" size={20} color={colors.muted} />
                </View>
              </Card>
            ))
          )}
        </View>
      ) : null}
      <RemoveEncounterDialog encounter={removing} onClose={() => setRemoving(null)} />
    </ScrollView>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.lg,
  },
  greeting: { color: colors.muted, fontSize: fs.lg },
  name: { color: colors.onSurface, fontSize: fs.xxxl, fontWeight: "800", letterSpacing: -0.5 },
  profile: { borderRadius: radius.pill }, // so the keyboard focus ring is round, like the icon

  statsRow: { flexDirection: "row", gap: spacing.sm, paddingHorizontal: spacing.lg, marginBottom: spacing.xl },
  statCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.xs,
  },
  statValue: { color: colors.onSurface, fontSize: fs.xxl, fontWeight: "800" },
  statLabel: { color: colors.muted, fontSize: fs.sm },

  section: { paddingHorizontal: spacing.lg, marginBottom: spacing.xl, gap: spacing.sm },
  sectionTitle: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },

  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  quickCard: {
    width: "48%",
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  quickIcon: { width: 48, height: 48, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  quickLabel: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },

  stale: { color: colors.error, fontSize: fs.base, paddingHorizontal: spacing.lg, marginBottom: spacing.lg },
  seeAll: { flexDirection: "row", alignItems: "center", gap: spacing.xs, minHeight: 44 },
  seeAllText: { color: colors.brandPrimary, fontSize: fs.base, fontWeight: "700" },
  patientRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  itemTitle: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "600" },
  muted: { color: colors.muted, fontSize: fs.base, marginTop: 1 },
}));
