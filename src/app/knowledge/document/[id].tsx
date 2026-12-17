import { useState } from "react";
import { View, Text, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { makeStyles } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { AppHeader, Button, Card, Chip, Field, Loading } from "@/components/ui";
import { useToast } from "@/components/toast";
import { KStatus, NotActiveNote, useKMeta } from "@/features/knowledge";

const ACTION_MSG: Record<string, string> = {
  "submit-review": "Submitted for review",
  approve: "Approved",
  reject: "Rejected",
  process: "Extraction started",
  archive: "Archived",
};

export default function KDocument() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const meta = useKMeta();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [page, setPage] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const d = useQuery({
    queryKey: ["k-doc", id],
    queryFn: () => apiFetch<any>(`/clinical/knowledge/documents/${id}`),
    refetchInterval: (q: any) => (q.state.data?.processing_status === "processing" ? 2000 : false),
  });
  const ch = useQuery({
    enabled: !!d.data && d.data.processing_status !== "processing",
    queryKey: ["k-chunks", id, page, d.data?.processing_status],
    queryFn: () => apiFetch<any>(`/clinical/knowledge/documents/${id}/chunks?limit=100${page ? `&page=${page}` : ""}`),
  });
  const act = useMutation({
    mutationFn: ({ action, body }: any) =>
      apiFetch<any>(`/clinical/knowledge/documents/${id}/${action}`, { method: "POST", body }),
    onSuccess: (_r, v: any) => {
      qc.invalidateQueries({ queryKey: ["k-doc", id] });
      qc.invalidateQueries({ queryKey: ["k-docs"] });
      setReason("");
      toast.show(ACTION_MSG[v.action] || "Done", "success");
    },
    onError: (e: any) => toast.show(e.message, "error"),
  });
  if (d.isError)
    return (
      <View style={styles.c}>
        <AppHeader title="Document" onBack={() => router.back()} />
        <Text style={[styles.err, { padding: spacing.lg }]} testID="k-doc-load-error">
          {(d.error as any).message}
        </Text>
      </View>
    );
  if (d.isLoading || !d.data)
    return (
      <View style={styles.c}>
        <AppHeader title="Document" onBack={() => router.back()} />
        <Loading />
      </View>
    );
  const doc = d.data;
  const ex = doc.extraction;
  const can = meta.data?.can_review;
  const canProcess =
    ["failed", "uploaded"].includes(doc.processing_status) ||
    (doc.processing_status === "extracted" && doc.status === "draft");
  const canSubmit = doc.processing_status === "extracted" && ["draft", "rejected"].includes(doc.status);
  const pages = ex ? Array.from({ length: ex.page_count }, (_, i) => i + 1) : [];
  return (
    <View style={styles.c}>
      <AppHeader title="Document" subtitle={doc.filename} onBack={() => router.back()} testID="k-doc-header" />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: insets.bottom + 40 }}
      >
        <Card style={{ gap: spacing.sm }}>
          <Text style={styles.h}>{doc.title}</Text>
          <View style={styles.wrap}>
            <KStatus status={doc.status} testID="k-doc-status" />
            <Text style={styles.muted} testID="k-doc-processing">
              Processing: {doc.processing_status}
            </Text>
          </View>
          <NotActiveNote status={doc.status} />
          <Text style={styles.muted}>
            Source: {doc.source?.title} ({doc.source?.jurisdiction}, {doc.source?.published_date}) · source v
            {doc.source?.version} · {doc.source?.status}
          </Text>
          {doc.extraction_error ? (
            <Text style={styles.err} testID="k-doc-error">
              Extraction failed: {doc.extraction_error}
            </Text>
          ) : null}
          {ex ? (
            <Text style={styles.body} testID="k-doc-stats">
              {ex.page_count} pages · {ex.chunk_count} chunks ({ex.table_chunks} tables)
              {ex.ocr_pages?.length ? ` · AI text recognition on pages ${ex.ocr_pages.join(", ")}` : ""}
              {ex.ocr_failed_pages?.length ? ` · unreadable pages ${ex.ocr_failed_pages.join(", ")}` : ""}
              {ex.phi_suspected_chunks
                ? ` · ${ex.phi_suspected_chunks} chunks flagged for possible patient data (excluded from index)`
                : ""}
            </Text>
          ) : null}
          {doc.index ? (
            <Text style={styles.muted}>
              Indexed: {doc.index.keyword_indexed} keyword · {doc.index.embedded} meaning-based (
              {doc.index.embedding_model || "none"})
            </Text>
          ) : null}
        </Card>

        {can && (canProcess || canSubmit || doc.status === "awaiting_review") ? (
          <Card style={{ gap: spacing.sm }} testID="k-doc-actions">
            {canProcess ? (
              <Button
                title="Re-run extraction"
                icon="refresh-cw"
                variant="secondary"
                onPress={() => act.mutate({ action: "process", body: undefined })}
                testID="k-doc-process"
              />
            ) : null}
            {canSubmit ? (
              <Button
                title="Submit for review"
                icon="send"
                onPress={() => act.mutate({ action: "submit-review", body: {} })}
                testID="k-doc-submit"
              />
            ) : null}
            {doc.status === "awaiting_review" ? (
              <>
                <Button
                  title="Approve & index"
                  icon="check"
                  loading={act.isPending}
                  onPress={() => act.mutate({ action: "approve", body: { comment: reason } })}
                  testID="k-doc-approve"
                />
                <Field
                  label="Comment / rejection reason"
                  value={reason}
                  onChangeText={setReason}
                  multiline
                  testID="k-doc-reason"
                />
                <Button
                  title="Reject"
                  icon="x"
                  variant="secondary"
                  disabled={reason.trim().length < 3}
                  onPress={() => act.mutate({ action: "reject", body: { reason } })}
                  testID="k-doc-reject"
                />
              </>
            ) : null}
          </Card>
        ) : null}

        {pages.length ? (
          <View style={styles.wrap}>
            <Chip label="All pages" selected={page === null} onPress={() => setPage(null)} testID="k-page-all" />
            {pages.slice(0, 40).map((p) => (
              <Chip key={p} label={`p${p}`} selected={page === p} onPress={() => setPage(p)} testID={`k-page-${p}`} />
            ))}
          </View>
        ) : null}
        {ch.isLoading && d.data.processing_status !== "processing" ? <Loading /> : null}
        {d.data.processing_status === "processing" ? (
          <Text style={styles.muted} testID="k-doc-processing-note">
            Extracting text… this page refreshes automatically.
          </Text>
        ) : null}
        {ch.data ? <Text style={styles.muted}>{ch.data.total} extracted passages</Text> : null}
        {(ch.data?.items || []).map((c: any) => (
          <Card key={c.id} style={{ gap: 4 }} testID={`k-chunk-${c.chunk_index}`}>
            <Text style={styles.cite}>
              Page {c.page_start}
              {c.section_heading ? ` · ${c.section_heading}` : ""} · {c.kind}
              {c.ocr ? " · AI text recognition" : ""}
              {c.phi_suspected ? " · ⚠ possible patient data" : ""}
            </Text>
            <Text style={[styles.body, c.kind === "table" && styles.table]}>{c.text}</Text>
          </Card>
        ))}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  c: { flex: 1, backgroundColor: colors.surfaceSecondary },
  h: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "800" },
  body: { color: colors.onSurface, fontSize: fs.sm, lineHeight: 20 },
  table: {
    fontFamily: "monospace",
    backgroundColor: colors.surfaceTertiary,
    padding: spacing.sm,
    borderRadius: radius.sm,
  },
  muted: { color: colors.muted, fontSize: fs.sm },
  cite: { color: colors.info, fontSize: fs.sm, fontWeight: "700" },
  err: { color: colors.error, fontSize: fs.sm, fontWeight: "700" },
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
}));
