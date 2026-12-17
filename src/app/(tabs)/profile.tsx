import { View, Text, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/features/auth";
import { Icon } from "@/components/Icon";
import { AppHeader, Avatar, Button, Card, Badge } from "@/components/ui";

function Row({ icon, label, value }: any) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.infoRow}>
      <Icon name={icon} size={18} color={colors.muted} />
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue} numberOfLines={1}>
        {value || "—"}
      </Text>
    </View>
  );
}

export default function Profile() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { user, signOut } = useAuth();
  const router = useRouter();
  const isAdmin = !!(user?.is_admin || user?.role === "admin");

  const { data: sub } = useQuery({ queryKey: ["subscription"], queryFn: () => apiFetch("/subscription") });
  const { data: usage } = useQuery({ queryKey: ["usage"], queryFn: () => apiFetch("/usage") });

  const prof = user?.profile || {};
  const aiUsed = usage?.usage?.ai_generation || 0;
  const unlimited = usage?.unlimited ?? true;
  const aiLimit = usage?.ai_limit;

  return (
    <View style={styles.container}>
      <AppHeader title="Profile" testID="profile-header" />
      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 40, gap: spacing.lg }}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.hero}>
          <Avatar name={user?.name} size={64} />
          <Text style={styles.name}>{user?.name}</Text>
          <Text style={styles.email}>{user?.email}</Text>
          <Badge label={`${sub?.current_plan || user?.plan || "FREE"} plan`} tone="info" />
        </View>

        <Card>
          <Text style={styles.cardTitle}>Doctor details</Text>
          <Row icon="award" label="Specialty" value={prof.specialization} />
          <Row icon="hash" label="Reg no." value={prof.registration_number} />
          <Row icon="home" label="Clinic" value={prof.clinic} />
          <Row icon="edit-3" label="Style" value={prof.documentation_style} />
        </Card>

        <Card>
          <Text style={styles.cardTitle}>AI usage this month</Text>
          <View style={styles.usageRow}>
            <Text style={styles.usageValue}>
              {aiUsed}
              {unlimited ? "" : ` / ${aiLimit}`}
            </Text>
            <Text style={styles.usageLabel}>
              {unlimited ? "AI documents generated · Unlimited" : "AI documents generated"}
            </Text>
          </View>
          {!unlimited ? (
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${Math.min(100, (aiUsed / aiLimit) * 100)}%` }]} />
            </View>
          ) : null}
        </Card>

        <Card>
          <Text style={styles.cardTitle}>Plans</Text>
          {(sub?.plans || []).map((p: any) => (
            <View key={p.id} style={styles.planRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.planName}>
                  {p.name} · {p.price}
                </Text>
                <Text style={styles.planFeatures}>{p.features.join(" · ")}</Text>
              </View>
              {sub?.current_plan === p.id ? <Badge label="Current" tone="success" /> : null}
            </View>
          ))}
        </Card>

        {isAdmin ? (
          <Button title="Admin dashboard" icon="shield" onPress={() => router.push("/admin")} testID="open-admin" />
        ) : null}
        <Button
          title="Clinical knowledge base"
          icon="book-open"
          variant="secondary"
          onPress={() => router.push("/knowledge")}
          testID="open-knowledge"
        />
        <Button
          title="Treatment guidelines (ICMR + hospital)"
          icon="clipboard"
          variant="secondary"
          onPress={() => router.push("/guidelines")}
          testID="open-guidelines"
        />

        <Button title="Sign out" icon="log-out" variant="secondary" onPress={signOut} testID="sign-out" />
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  hero: { alignItems: "center", gap: spacing.sm, paddingVertical: spacing.lg },
  name: { color: colors.onSurface, fontSize: fs.xxl, fontWeight: "800" },
  email: { color: colors.muted, fontSize: fs.base },
  cardTitle: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700", marginBottom: spacing.sm },
  infoRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.sm },
  infoLabel: { color: colors.muted, fontSize: fs.base, width: 80 },
  infoValue: { color: colors.onSurface, fontSize: fs.base, fontWeight: "600", flex: 1, textAlign: "right" },
  usageRow: { gap: 2, marginBottom: spacing.md },
  usageValue: { color: colors.onSurface, fontSize: fs.xxl, fontWeight: "800" },
  usageLabel: { color: colors.muted, fontSize: fs.base },
  progressTrack: { height: 8, borderRadius: 4, backgroundColor: colors.surfaceTertiary, overflow: "hidden" },
  progressFill: { height: 8, borderRadius: 4, backgroundColor: colors.brandPrimary },
  planRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  planName: { color: colors.onSurface, fontSize: fs.base, fontWeight: "700" },
  planFeatures: { color: colors.muted, fontSize: fs.sm, marginTop: 2 },
}));
