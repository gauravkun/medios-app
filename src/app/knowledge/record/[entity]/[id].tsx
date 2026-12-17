import { useState } from "react";
import { View, Text, ScrollView, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { makeStyles } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { AppHeader, Button, Card, Field, Loading } from "@/components/ui";
import { useToast } from "@/components/toast";
import { ENTITY_LABEL, KStatus, LABEL_FIELD, NotActiveNote, useKMeta } from "@/features/knowledge";

const HIDE = new Set([
  "id",
  "key",
  "version",
  "status",
  "created_at",
  "created_by",
  "created_by_kind",
  "updated_at",
  "updated_by",
  "review_history",
  "previous_version_id",
  "change_summary",
  "approved_by",
  "approved_by_name",
  "approved_at",
  "approved_by_kind",
  "superseded_by",
  "rejection_reason",
  "evidence",
  "reviews",
  "relationships",
  "documents",
  "seed_id",
  "conflict",
  "conflict_note",
  "verification_note",
  "name",
  "title",
]);
const nice = (k: string) => k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

const ACTION_MSG: Record<string, string> = {
  "submit-review": "Submitted for review",
  approve: "Approved",
  reject: "Rejected",
  process: "Extraction started",
  archive: "Archived",
};

export default function KRecord() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { entity, id } = useLocalSearchParams<{ entity: string; id: string }>();
  const meta = useKMeta();
  const [reason, setReason] = useState("");
  const [edit, setEdit] = useState<string | null>(null);
  const [showVersions, setShowVersions] = useState(false);
  const q = useQuery({
    queryKey: ["k-rec", entity, id],
    queryFn: () => apiFetch<any>(`/clinical/knowledge/${entity}/${id}`),
  });
  const vers = useQuery({
    enabled: showVersions,
    queryKey: ["k-vers", entity, id],
    queryFn: () => apiFetch<any>(`/clinical/knowledge/${entity}/${id}/versions`),
  });
  const act = useMutation({
    mutationFn: ({ action, body }: any) =>
      apiFetch<any>(`/clinical/knowledge/${entity}/${id}/${action}`, { method: "POST", body }),
    onSuccess: (_d, v: any) => {
      qc.invalidateQueries({ queryKey: ["k-rec", entity, id] });
      qc.invalidateQueries({ queryKey: ["k-list"] });
      setReason("");
      toast.show(ACTION_MSG[v.action] || "Done", "success");
    },
    onError: (e: any) => toast.show(e.message, "error"),
  });
  const save = useMutation({
    mutationFn: (body: any) => apiFetch<any>(`/clinical/knowledge/${entity}/${id}`, { method: "PATCH", body }),
    onSuccess: (d: any) => {
      setEdit(null);
      qc.invalidateQueries({ queryKey: ["k-list"] });
      if (d.id !== id) {
        toast.show(`New draft version v${d.version} created`, "success");
        router.replace({ pathname: "/knowledge/record/[entity]/[id]", params: { entity, id: d.id } });
      } else {
        qc.invalidateQueries({ queryKey: ["k-rec", entity, id] });
        toast.show("Draft updated", "success");
      }
    },
    onError: (e: any) => toast.show(e.message, "error"),
  });
  if (q.isLoading || !q.data)
    return (
      <View style={styles.c}>
        <AppHeader title="Record" onBack={() => router.back()} />
        {q.isError ? <Text style={styles.err}>{(q.error as any).message}</Text> : <Loading />}
      </View>
    );
  const r = q.data;
  const can = meta.data?.can_review;
  const label = r[LABEL_FIELD[entity]] || r.name || r.title || r.key;
  const descKey =
    entity === "sources"
      ? "verification_note"
      : entity === "contraindications"
        ? "statement"
        : entity === "red-flags"
          ? "required_action"
          : entity === "rules"
            ? "output"
            : entity === "pathways"
              ? "clinical_scenario"
              : entity === "investigations"
                ? "purpose"
                : "description";

  return (
    <View style={styles.c}>
      <AppHeader
        title={ENTITY_LABEL[entity]}
        subtitle={`v${r.version} · ${r.key}`}
        onBack={() => router.back()}
        testID="k-rec-header"
      />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: insets.bottom + 40 }}
      >
        <Card style={{ gap: spacing.sm }}>
          <Text style={styles.h}>{label}</Text>
          <View style={styles.wrap}>
            <KStatus status={r.status} testID="k-rec-status" />
            {r.created_by_kind === "ai_compiled" ? (
              <Text style={styles.ai}>AI-compiled — needs clinician verification</Text>
            ) : null}
          </View>
          <NotActiveNote status={r.status} />
          {r.approved_at ? (
            <Text style={styles.muted}>
              Approved by {r.approved_by_name || r.approved_by} · {new Date(r.approved_at).toLocaleString()}
            </Text>
          ) : null}
          {r.rejection_reason ? <Text style={styles.err}>Rejected: {r.rejection_reason}</Text> : null}
          {r.verification_note && entity !== "sources" ? <Text style={styles.muted}>{r.verification_note}</Text> : null}
        </Card>

        <Card style={{ gap: spacing.sm }} testID="k-rec-fields">
          {Object.entries(r)
            .filter(([k, v]) => !HIDE.has(k) && v !== null && v !== "" && !(Array.isArray(v) && !v.length))
            .map(([k, v]: any) => (
              <View key={k} style={{ gap: 2 }}>
                <Text style={styles.label}>{nice(k)}</Text>
                {Array.isArray(v) ? (
                  v.map((x: any, i: number) => (
                    <Text key={i} style={styles.body}>
                      • {typeof x === "object" ? Object.values(x).join(" — ") : String(x)}
                    </Text>
                  ))
                ) : (
                  <Text style={styles.body}>{typeof v === "object" ? JSON.stringify(v) : String(v)}</Text>
                )}
              </View>
            ))}
        </Card>

        {r.conflict ? (
          <Card style={[{ gap: 4 }, styles.conflictCard]} testID="k-rec-conflict">
            <Text style={styles.h2}>Sources disagree — not merged</Text>
            {r.conflict_note ? <Text style={styles.body}>{r.conflict_note}</Text> : null}
          </Card>
        ) : null}

        {(r.evidence || []).length ? (
          <Card style={{ gap: spacing.sm }} testID="k-rec-evidence">
            <Text style={styles.h2}>Evidence ({r.evidence.length})</Text>
            {r.evidence.map((e: any, i: number) => (
              <View key={i} style={styles.cite}>
                <Text style={styles.body}>
                  <Text style={styles.bold}>{e.source_title}</Text> ({e.jurisdiction}, {e.published_date}, source v
                  {e.source_version})
                </Text>
                {e.locator ? <Text style={styles.muted}>Section: {e.locator}</Text> : null}
                {e.statement ? <Text style={styles.body}>“{e.statement}”</Text> : null}
              </View>
            ))}
          </Card>
        ) : null}

        {r.relationships?.length ? (
          <Card style={{ gap: 4 }} testID="k-rec-relationships">
            <Text style={styles.h2}>Linked manifestations ({r.relationships.length})</Text>
            {r.relationships.map((x: any) => (
              <Text key={x.id} style={styles.body}>
                • {x.manifestation?.name || x.manifestation_key}{" "}
                <Text style={styles.muted}>
                  ({x.relation_type.replace(/_/g, " ")}
                  {x.status !== "approved" ? ` · ${x.status.replace("_", " ")}` : ""})
                </Text>
              </Text>
            ))}
          </Card>
        ) : null}

        {r.documents?.length ? (
          <Card style={{ gap: 4 }}>
            <Text style={styles.h2}>Documents from this source</Text>
            {r.documents.map((d: any) => (
              <Pressable
                key={d.id}
                onPress={() => router.push({ pathname: "/knowledge/document/[id]", params: { id: d.id } })}
              >
                <Text style={styles.link}>
                  {d.title} · {d.status}
                </Text>
              </Pressable>
            ))}
          </Card>
        ) : null}

        {can ? (
          <Card style={{ gap: spacing.sm }} testID="k-rec-actions">
            <Text style={styles.h2}>Review</Text>
            {["draft", "rejected"].includes(r.status) ? (
              <Button
                title="Submit for review"
                icon="send"
                onPress={() => act.mutate({ action: "submit-review", body: {} })}
                testID="k-submit"
              />
            ) : null}
            {r.status === "awaiting_review" ? (
              <>
                <Button
                  title="Approve"
                  icon="check"
                  onPress={() => act.mutate({ action: "approve", body: { comment: reason } })}
                  loading={act.isPending}
                  testID="k-approve"
                />
                <Field
                  label="Comment / rejection reason"
                  value={reason}
                  onChangeText={setReason}
                  multiline
                  testID="k-reason"
                />
                <Button
                  title="Reject"
                  icon="x"
                  variant="secondary"
                  disabled={reason.trim().length < 3}
                  onPress={() => act.mutate({ action: "reject", body: { reason } })}
                  testID="k-reject"
                />
              </>
            ) : null}
            {r.status !== "archived" && r.status !== "superseded" ? (
              edit === null ? (
                <Button
                  title={
                    r.status === "approved" || r.status === "awaiting_review"
                      ? "Edit (creates new version)"
                      : "Edit draft"
                  }
                  icon="edit-2"
                  variant="ghost"
                  onPress={() => setEdit(String(r[descKey] || ""))}
                  testID="k-edit"
                />
              ) : (
                <>
                  <Field
                    label={nice(descKey)}
                    value={edit}
                    onChangeText={setEdit}
                    multiline
                    style={{ minHeight: 100, textAlignVertical: "top" }}
                    testID="k-edit-field"
                  />
                  <Button
                    title="Save"
                    onPress={() => save.mutate({ [descKey]: edit })}
                    loading={save.isPending}
                    testID="k-edit-save"
                  />
                </>
              )
            ) : null}
          </Card>
        ) : null}

        <Button
          title={showVersions ? "Hide versions" : "View previous versions"}
          icon="clock"
          variant="secondary"
          onPress={() => setShowVersions(!showVersions)}
          testID="k-versions"
        />
        {showVersions && vers.data ? (
          <Card style={{ gap: spacing.sm }} testID="k-versions-list">
            {vers.data.items.map((v: any) => (
              <Pressable
                key={v.id}
                onPress={() =>
                  router.push({ pathname: "/knowledge/record/[entity]/[id]", params: { entity, id: v.id } })
                }
              >
                <View style={styles.wrap}>
                  <Text style={styles.bold}>v{v.version}</Text>
                  <KStatus status={v.status} />
                </View>
                {(v.change_summary || []).map((ch: any) => (
                  <Text key={ch.field} style={styles.muted}>
                    changed {nice(ch.field)}
                  </Text>
                ))}
              </Pressable>
            ))}
          </Card>
        ) : null}

        {(r.review_history || []).length ? (
          <Card style={{ gap: 4 }}>
            <Text style={styles.h2}>History</Text>
            {r.review_history.map((h: any, i: number) => (
              <Text key={i} style={styles.muted}>
                {new Date(h.at).toLocaleString()} · {h.action.replace(/_/g, " ")} · {h.by_name || h.by}
                {h.comment ? ` — ${h.comment}` : ""}
              </Text>
            ))}
          </Card>
        ) : null}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  c: { flex: 1, backgroundColor: colors.surfaceSecondary },
  h: { color: colors.onSurface, fontSize: fs.xl, fontWeight: "800" },
  h2: { color: colors.onSurface, fontSize: fs.base, fontWeight: "700" },
  label: { color: colors.muted, fontSize: fs.sm, fontWeight: "700" },
  body: { color: colors.onSurface, fontSize: fs.base, lineHeight: 21 },
  bold: { fontWeight: "800", color: colors.onSurface },
  muted: { color: colors.muted, fontSize: fs.sm },
  ai: { color: colors.info, fontSize: fs.sm, fontWeight: "700" },
  err: { color: colors.error, fontSize: fs.sm, fontWeight: "600", padding: spacing.lg },
  link: { color: colors.info, fontSize: fs.base, fontWeight: "600", paddingVertical: 6 },
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  cite: { gap: 2, padding: spacing.sm, borderRadius: radius.sm, backgroundColor: colors.surfaceTertiary },
  conflictCard: { borderWidth: 1, borderColor: colors.warning },
}));
