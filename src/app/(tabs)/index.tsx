import { View, Text, ScrollView, RefreshControl, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/features/auth";
import { Icon } from "@/components/Icon";
import { Card, Loading, Avatar, Badge } from "@/components/ui";

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

const QUICK = [
  { key: "encounter", label: "New Encounter", icon: "plus-circle", tint: "#0A192F", route: "/(tabs)/new-encounter" },
  { key: "patient", label: "New Patient", icon: "user-plus", tint: "#0284C7", route: "/patient/new" },
  { key: "patients", label: "Patients", icon: "users", tint: "#059669", route: "/(tabs)/patients" },
  { key: "documents", label: "Documents", icon: "file-text", tint: "#D97706", route: "/(tabs)/documents" },
] as const;

function StatCard({ label, value, icon, tone }: any) {
  const styles = useStyles();
  return (
    <View style={styles.statCard}>
      <Icon name={icon} size={18} color={tone} />
      <Text style={styles.statValue}>{value ?? 0}</Text>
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

  const { data, isLoading, refetch, isRefetching } = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => apiFetch("/dashboard"),
  });

  const stats = data?.stats || {};

  if (isLoading) return <Loading label="Loading your workspace…" />;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={{ paddingTop: insets.top + spacing.md, paddingBottom: spacing.xxxl }}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.brandPrimary} />}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.greeting}>{greeting()},</Text>
          <Text style={styles.name} testID="home-doctor-name">
            {user?.name || "Doctor"}
          </Text>
        </View>
        <Avatar name={user?.name} size={46} />
      </View>

      <View style={styles.statsRow}>
        <StatCard label="Seen today" value={stats.patients_today} icon="user-check" tone={colors.info} />
        <StatCard label="Docs done" value={stats.documents_completed} icon="check-circle" tone={colors.success} />
        <StatCard label="Pending" value={stats.documents_pending} icon="clock" tone={colors.warning} />
      </View>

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
              <View style={[styles.quickIcon, { backgroundColor: q.tint + "18" }]}>
                <Icon name={q.icon} size={24} color={q.tint} />
              </View>
              <Text style={styles.quickLabel}>{q.label}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Pending documentation</Text>
        {(data?.pending_documentation || []).length === 0 ? (
          <Card>
            <Text style={styles.muted}>All caught up. No drafts pending.</Text>
          </Card>
        ) : (
          data.pending_documentation.map((e: any) => (
            <Card
              key={e.id}
              onPress={() => router.push(`/encounter/${e.id}`)}
              style={{ marginBottom: spacing.sm }}
              testID={`pending-${e.id}`}
            >
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemTitle}>
                    {e.encounter_type} · {e.department}
                  </Text>
                  <Text style={styles.muted}>{e.complaints?.length || 0} complaint(s) documented</Text>
                </View>
                <Badge label="Draft" tone="warning" />
              </View>
            </Card>
          ))
        )}
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Recent patients</Text>
        {(data?.recent_patients || []).length === 0 ? (
          <Card>
            <Text style={styles.muted}>No patients yet. Create your first patient to start.</Text>
          </Card>
        ) : (
          data.recent_patients.map((p: any) => (
            <Card
              key={p.id}
              onPress={() => router.push(`/patient/${p.id}`)}
              style={{ marginBottom: spacing.sm }}
              testID={`recent-patient-${p.id}`}
            >
              <View style={styles.patientRow}>
                <Avatar name={`${p.first_name} ${p.last_name || ""}`} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemTitle}>
                    {p.first_name} {p.last_name || ""}
                  </Text>
                  <Text style={styles.muted}>
                    {p.age ? `${p.age}y` : ""} {p.sex || ""} · {p.mrn}
                  </Text>
                </View>
                <Icon name="chevron-right" size={20} color={colors.muted} />
              </View>
            </Card>
          ))
        )}
      </View>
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

  section: { paddingHorizontal: spacing.lg, marginBottom: spacing.xl, gap: spacing.md },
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

  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.md },
  patientRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  itemTitle: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "600" },
  muted: { color: colors.muted, fontSize: fs.base, marginTop: 1 },
}));
