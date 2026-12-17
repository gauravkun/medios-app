import { View, Text, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { makeStyles } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { AppHeader, Badge, Button, Card, Loading } from "@/components/ui";
import { useToast } from "@/components/toast";

export default function DiffReview() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery({
    queryKey: ["gl-diff", id],
    queryFn: () => apiFetch<any>(`/clinical/guidelines/differences/${id}`),
  });
  const org = useQuery({ queryKey: ["org"], queryFn: () => apiFetch<any>("/clinical/orgs/me") });
  const decide = useMutation({
    mutationFn: (b: any) => apiFetch<any>(`/clinical/guidelines/differences/${id}/decide`, { method: "POST", body: b }),
    onSuccess: (d) => qc.setQueryData(["gl-diff", id], (o: any) => ({ ...o, ...d })),
    onError: (e: any) => toast.show(e.message, "error"),
  });
  const apply = useMutation({
    mutationFn: () => apiFetch<any>(`/clinical/guidelines/differences/${id}/apply`, { method: "POST", body: {} }),
    onSuccess: (r: any) => {
      qc.invalidateQueries({ queryKey: ["gl-diff", id] });
      qc.invalidateQueries({ queryKey: ["gl"] });
      qc.invalidateQueries({ queryKey: ["gl-syn"] });
      toast.show(
        r.accepted
          ? `Hospital logic updated (${r.accepted} accepted)`
          : "No changes — the chief guideline logic stays in use",
        "success",
      );
    },
    onError: (e: any) => toast.show(e.message, "error"),
  });
  if (q.isLoading || !q.data)
    return (
      <View style={styles.c}>
        <AppHeader title="Differences" onBack={() => router.back()} />
        <Loading />
      </View>
    );
  const d = q.data;
  const L = d.chief_label || "ICMR";
  const admin = org.data?.is_org_admin && d.status === "open";
  const pending = d.items.filter((i: any) => i.decision === "pending").length;
  return (
    <View style={styles.c}>
      <AppHeader
        title={d.title}
        subtitle={`${d.document_title} vs ${L} v${d.chief_version}`}
        onBack={() => router.back()}
        testID="gl-diff-header"
      />
      <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: insets.bottom + 40 }}>
        <Text style={styles.body}>
          The AI found these differences in your hospital guideline (pages {d.pages_used.join(", ")}). Nothing changes
          until you accept a difference and apply. {L} itself is never modified.
        </Text>
        {d.chief_status !== "approved" ? (
          <Text style={styles.warn}>Compared against {L} logic that is not yet approved.</Text>
        ) : null}
        {d.items.length === 0 ? (
          <Card>
            <Text style={styles.body}>No differences found — your hospital follows {L} for this syndrome.</Text>
          </Card>
        ) : null}
        {d.items.map((it: any, n: number) => (
          <Card key={it.id} style={{ gap: spacing.sm }} testID={`gl-diff-item-${n}`}>
            <View style={styles.wrap}>
              <Text style={styles.h2}>
                {n + 1}. {d.field_labels[it.field]}
              </Text>
              <Badge label={it.type === "replace" ? `Changes ${L} item` : "Adds item"} tone="info" />
              {it.decision !== "pending" ? (
                <Badge
                  label={it.decision === "accepted" ? "Accepted" : "Rejected"}
                  tone={it.decision === "accepted" ? "success" : "neutral"}
                />
              ) : null}
            </View>
            {it.icmr_text ? (
              <View style={styles.box}>
                <Text style={styles.label}>
                  {L} (p.{it.icmr_page})
                </Text>
                <Text style={styles.body}>{it.icmr_text}</Text>
              </View>
            ) : null}
            <View style={[styles.box, styles.hosp]}>
              <Text style={styles.label}>Hospital (p.{it.page})</Text>
              <Text style={styles.body}>{it.hospital_text}</Text>
              <Text style={styles.quote}>“{it.quote}”</Text>
            </View>
            {admin ? (
              <View style={styles.row}>
                <Button
                  title="Accept"
                  icon="check"
                  style={{ flex: 1 }}
                  variant={it.decision === "accepted" ? "primary" : "secondary"}
                  onPress={() =>
                    decide.mutate({ item_id: it.id, decision: it.decision === "accepted" ? "pending" : "accepted" })
                  }
                  testID={`gl-accept-${n}`}
                />
                <Button
                  title="Reject"
                  icon="x"
                  style={{ flex: 1 }}
                  variant={it.decision === "rejected" ? "primary" : "secondary"}
                  onPress={() =>
                    decide.mutate({ item_id: it.id, decision: it.decision === "rejected" ? "pending" : "rejected" })
                  }
                  testID={`gl-reject-${n}`}
                />
              </View>
            ) : null}
          </Card>
        ))}
        {admin && d.items.length ? (
          <Button
            title={
              d.chief_status !== "approved" && d.items.some((i: any) => i.decision === "accepted")
                ? `Approve the ${L} logic first to apply`
                : pending
                  ? `Decide ${pending} more to apply`
                  : "Apply my decisions to hospital logic"
            }
            icon="save"
            disabled={
              !!pending || (d.chief_status !== "approved" && d.items.some((i: any) => i.decision === "accepted"))
            }
            loading={apply.isPending}
            onPress={() => apply.mutate()}
            testID="gl-apply"
          />
        ) : null}
        {d.status !== "open" ? (
          <Text style={styles.muted} testID="gl-diff-closed">
            Status: {d.status.replace("_", " ")}
          </Text>
        ) : null}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  c: { flex: 1, backgroundColor: colors.surfaceSecondary },
  h2: { color: colors.onSurface, fontSize: fs.base, fontWeight: "700" },
  body: { color: colors.onSurface, fontSize: fs.sm, lineHeight: 20 },
  label: { color: colors.muted, fontSize: fs.sm, fontWeight: "800" },
  quote: { color: colors.onSurfaceSecondary, fontSize: fs.sm, fontStyle: "italic" },
  warn: { color: colors.warning, fontSize: fs.sm, fontWeight: "700" },
  muted: { color: colors.muted, fontSize: fs.sm },
  box: { gap: 4, padding: spacing.sm, borderRadius: radius.sm, backgroundColor: colors.surfaceTertiary },
  hosp: { borderLeftWidth: 3, borderLeftColor: colors.warning },
  row: { flexDirection: "row", gap: spacing.sm },
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
}));
