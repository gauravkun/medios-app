import { View, Text, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/features/auth";
import { Icon } from "@/components/Icon";
import { AppHeader, Card, Loading, Badge, EmptyState } from "@/components/ui";

function Stat({ icon, label, value }: any) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.stat}>
      <View style={styles.statIcon}>
        <Icon name={icon} size={18} color={colors.brandPrimary} />
      </View>
      <Text style={styles.statValue}>{value ?? "—"}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

export default function AdminDashboard() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const admin = !!(user?.is_admin || user?.role === "admin");

  const { data: overview, isLoading: ovLoading } = useQuery({
    queryKey: ["admin-overview"],
    queryFn: () => apiFetch<any>("/admin/overview"),
    enabled: admin,
  });
  const { data: usersData, isLoading: usersLoading } = useQuery({
    queryKey: ["admin-users"],
    queryFn: () => apiFetch<any>("/admin/users"),
    enabled: admin,
  });

  if (!admin) {
    return (
      <View style={styles.container}>
        <AppHeader title="Admin" onBack={() => router.back()} />
        <EmptyState icon="lock" title="Admin access required" subtitle="This area is restricted to administrators." />
      </View>
    );
  }

  const t = overview?.totals || {};
  const m = overview?.this_month || {};
  const users = usersData?.users || [];

  return (
    <View style={styles.container}>
      <AppHeader title="Admin dashboard" onBack={() => router.back()} />
      {ovLoading || usersLoading ? (
        <Loading label="Loading platform data…" />
      ) : (
        <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 40, gap: spacing.lg }}>
          <Card>
            <Text style={styles.cardTitle}>Platform totals</Text>
            <View style={styles.statGrid}>
              <Stat icon="users" label="Doctors" value={t.users} />
              <Stat icon="user" label="Patients" value={t.patients} />
              <Stat icon="clipboard" label="Encounters" value={t.encounters} />
              <Stat icon="file-text" label="Documents" value={t.documents} />
              <Stat icon="activity" label="ECGs" value={t.ecgs} />
            </View>
          </Card>

          <Card>
            <Text style={styles.cardTitle}>This month ({overview?.period})</Text>
            <View style={styles.statGrid}>
              <Stat icon="file-plus" label="Docs generated" value={m.documents_generated} />
              <Stat icon="activity" label="ECGs analysed" value={m.ecgs_analyzed} />
              <Stat icon="user-check" label="Active doctors" value={m.active_doctors} />
            </View>
          </Card>

          <Card>
            <Text style={styles.cardTitle}>Users ({users.length})</Text>
            {users.length === 0 ? (
              <Text style={styles.muted}>No users yet.</Text>
            ) : (
              users.map((u: any) => (
                <View key={u.user_id} style={styles.userRow} testID={`admin-user-${u.user_id}`}>
                  <View style={{ flex: 1 }}>
                    <View style={styles.userHead}>
                      <Text style={styles.userName} numberOfLines={1}>
                        {u.name || "Unnamed"}
                      </Text>
                      {u.role === "admin" ? <Badge label="Admin" tone="info" /> : null}
                      {!u.onboarded ? <Badge label="New" tone="warning" /> : null}
                    </View>
                    <Text style={styles.userEmail} numberOfLines={1}>
                      {u.email}
                    </Text>
                    <Text style={styles.userMeta}>
                      {u.patients} patients · {u.encounters} enc · {u.documents_this_month} docs/mo ·{" "}
                      {u.ecgs_this_month} ECG/mo
                    </Text>
                  </View>
                </View>
              ))
            )}
          </Card>
        </ScrollView>
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surface },
  cardTitle: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700", marginBottom: spacing.md },
  statGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  stat: {
    width: "30%",
    flexGrow: 1,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: 2,
  },
  statIcon: { marginBottom: spacing.xs },
  statValue: { color: colors.onSurface, fontSize: fs.xxl, fontWeight: "800" },
  statLabel: { color: colors.muted, fontSize: fs.sm },
  userRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  userHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  userName: { color: colors.onSurface, fontSize: fs.base, fontWeight: "700", flexShrink: 1 },
  userEmail: { color: colors.onSurfaceSecondary, fontSize: fs.sm, marginTop: 1 },
  userMeta: { color: colors.muted, fontSize: fs.sm, marginTop: 2 },
  muted: { color: colors.muted, fontSize: fs.base },
}));
