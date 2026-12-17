import { useState } from "react";
import { View, Text, ScrollView, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { makeStyles } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { AppHeader, Badge, Button, Card, Field, Loading, Segmented } from "@/components/ui";
import { useToast } from "@/components/toast";
import { KStatus, NotActiveNote } from "@/features/knowledge";

export default function GuidelineSyndrome() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { key } = useLocalSearchParams<{ key: string }>();
  const [view, setView] = useState("In use");
  const [open, setOpen] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const q = useQuery({ queryKey: ["gl-syn", key], queryFn: () => apiFetch<any>(`/clinical/guidelines/${key}`) });
  const act = useMutation({
    mutationFn: ({ path, body }: any) => apiFetch<any>(path, { method: "POST", body }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["gl-syn", key] });
      qc.invalidateQueries({ queryKey: ["gl"] });
      toast.show("Saved", "success");
    },
    onError: (e: any) => toast.show(e.message, "error"),
  });
  if (q.isLoading || !q.data)
    return (
      <View style={styles.c}>
        <AppHeader title="Guideline" onBack={() => router.back()} />
        <Loading />
      </View>
    );
  const d = q.data;
  const L = d.chief_label || "ICMR";
  const rec = view === L ? d.chief : view === "Hospital" ? d.hospital : d.effective;
  const options = ["In use", L, ...(d.hospital ? ["Hospital"] : [])];
  return (
    <View style={styles.c}>
      <AppHeader
        title={d.title}
        subtitle={
          d.effective_scope === "hospital"
            ? "Hospital version in use"
            : d.effective_scope === "icmr"
              ? `${L} in use`
              : "No approved logic yet"
        }
        onBack={() => router.back()}
        testID="gl-syn-header"
      />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: insets.bottom + 40 }}
      >
        <Text style={styles.note}>{d.decision_support_note}</Text>
        {d.hospital_outdated ? (
          <Text style={styles.note} testID="gl-outdated">
            A newer {L} version has been approved since your hospital version — re-run the comparison.
          </Text>
        ) : null}
        <Segmented options={options} value={view} onChange={setView} testID="gl-view" />
        {!rec ? (
          <Card>
            <Text style={styles.body}>
              {view === "In use"
                ? `Nothing approved yet. A reviewer must approve the ${L} logic map first.`
                : "Not available."}
            </Text>
          </Card>
        ) : (
          <>
            <Card style={{ gap: 6 }}>
              {rec.scope !== "org" ? <Text style={styles.muted}>Chief guideline: {d.chief_source}</Text> : null}
              <View style={styles.wrap}>
                <Text style={styles.h2}>
                  {rec.scope === "org" ? "Hospital" : L} v{rec.version}
                </Text>
                <KStatus status={rec.status} />
                {rec.created_by_kind === "ai_extracted" ? (
                  <Badge label="AI-extracted, quotes verified" tone="info" />
                ) : null}
              </View>
              <NotActiveNote status={rec.status} />
              <Text style={styles.muted}>
                {rec.document_title}
                {rec.pages_used ? ` · pages ${rec.pages_used.join(", ")}` : ""}
                {rec.dropped_unverified ? ` · ${rec.dropped_unverified} unverifiable items removed` : ""}
              </Text>
              {rec.approved_at ? (
                <Text style={styles.muted}>
                  Approved by {rec.approved_by_name || rec.approved_by} ·{" "}
                  {new Date(rec.approved_at).toLocaleDateString()}
                </Text>
              ) : null}
            </Card>
            {Object.entries(d.field_labels).map(([f, label]: any) =>
              (rec.fields?.[f] || []).length ? (
                <Card key={f} style={{ gap: spacing.sm }} testID={`gl-field-${f}`}>
                  <Text style={styles.h2}>{label}</Text>
                  {rec.fields[f].map((it: any, i: number) => {
                    const id = `${f}-${i}`;
                    return (
                      <Pressable
                        key={id}
                        onPress={() => setOpen(open === id ? null : id)}
                        style={styles.item}
                        testID={`gl-item-${id}`}
                      >
                        <Text style={styles.body}>{it.text}</Text>
                        <View style={styles.wrap}>
                          <Text style={styles.cite}>p.{it.page}</Text>
                          {it.origin === "hospital" ? (
                            <Badge label="Hospital change" tone="warning" />
                          ) : rec.scope === "org" ? (
                            <Badge label={L} tone="neutral" />
                          ) : null}
                        </View>
                        {open === id ? (
                          <Text style={styles.quote}>
                            “{it.quote}”{it.replaces_icmr ? `\nReplaces ${L}: ${it.replaces_icmr}` : ""}
                          </Text>
                        ) : null}
                      </Pressable>
                    );
                  })}
                </Card>
              ) : null,
            )}
          </>
        )}
        {d.chief?.status === "awaiting_review" && view === L ? (
          <Card style={{ gap: spacing.sm }} testID="gl-chief-review">
            <Text style={styles.h2}>Review {L} logic (check each item against its page)</Text>
            <Button
              title={`Approve ${L} logic`}
              icon="check"
              onPress={() =>
                act.mutate({ path: `/clinical/guidelines/logic/${d.chief.id}/approve`, body: { comment: reason } })
              }
              testID="gl-chief-approve"
            />
            <Field label="Rejection reason" value={reason} onChangeText={setReason} testID="gl-chief-reason" />
            <Button
              title="Reject"
              variant="secondary"
              disabled={reason.trim().length < 3}
              onPress={() =>
                act.mutate({ path: `/clinical/guidelines/logic/${d.chief.id}/reject`, body: { comment: reason } })
              }
              testID="gl-chief-reject"
            />
          </Card>
        ) : null}
        {d.differences?.length ? (
          <Card style={{ gap: spacing.sm }} testID="gl-diff-sets">
            <Text style={styles.h2}>Hospital vs {L} comparisons</Text>
            {d.differences.map((x: any) => (
              <Pressable
                key={x.id}
                onPress={() => router.push({ pathname: "/guidelines/diff/[id]", params: { id: x.id } })}
                testID={`gl-diffset-${x.id}`}
              >
                <Text style={styles.link}>
                  {x.document_title} · {x.items.length} differences · {x.status.replace("_", " ")}
                </Text>
              </Pressable>
            ))}
          </Card>
        ) : null}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  c: { flex: 1, backgroundColor: colors.surfaceSecondary },
  h2: { color: colors.onSurface, fontSize: fs.base, fontWeight: "700" },
  body: { color: colors.onSurface, fontSize: fs.base, lineHeight: 21 },
  note: { color: colors.warning, fontSize: fs.sm, fontWeight: "700" },
  muted: { color: colors.muted, fontSize: fs.sm },
  cite: { color: colors.info, fontSize: fs.sm, fontWeight: "800" },
  quote: { color: colors.onSurfaceSecondary, fontSize: fs.sm, fontStyle: "italic", lineHeight: 19 },
  link: { color: colors.info, fontSize: fs.base, fontWeight: "600", paddingVertical: 6 },
  item: {
    gap: 4,
    padding: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceTertiary,
    minHeight: 44,
  },
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
}));
