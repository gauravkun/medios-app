import { useState } from "react";
import { View, Text, ScrollView, RefreshControl, Modal } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { AppHeader, Badge, Button, Card, Field, Loading } from "@/components/ui";
import { useToast } from "@/components/toast";
import { ProgressBar, STATUS_LABEL, statusTone } from "@/features/history";

// Encounter hub: entry point to every Part 3 section plus the existing cardio/ECG tools.
function Row({ icon, title, sub, testID, right, onPress }: any) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Card testID={testID} onPress={onPress}>
      <View style={styles.row}>
        <View style={styles.rowIcon}>
          <Icon name={icon} size={18} color={colors.brandPrimary} />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={styles.rowTitle}>{title}</Text>
          {sub ? <Text style={styles.muted}>{sub}</Text> : null}
          {right}
        </View>
        {onPress ? <Icon name="chevron-right" size={18} color={colors.muted} /> : null}
      </View>
    </Card>
  );
}

export default function HistoryHub() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const toast = useToast();
  const cardio = useMutation({
    mutationFn: () => apiFetch<any>(`/clinical/encounters/${id}/cardio-link`, { method: "POST" }),
    onSuccess: (r) => router.push(`/cardio/${r.encounter_id}`),
    onError: (e: any) => toast.show(e.message, "error"),
  });
  const [reopenOpen, setReopenOpen] = useState(false);
  const [reason, setReason] = useState("");
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["clinical-encounter", id] });
    qc.invalidateQueries({ queryKey: ["clinical-encounters"] });
  };
  const patch = useMutation({
    mutationFn: (body: any) => apiFetch(`/clinical/encounters/${id}`, { method: "PATCH", body }),
    onSuccess: refresh,
    onError: (e: any) => toast.show(e.message, "error"),
  });
  const reopen = useMutation({
    mutationFn: () =>
      apiFetch(`/clinical/encounters/${id}/reopen`, { method: "POST", body: { reason: reason.trim() } }),
    onSuccess: () => {
      setReopenOpen(false);
      setReason("");
      refresh();
      toast.show("Encounter reopened (audited)", "success");
    },
    onError: (e: any) => toast.show(e.message, "error"),
  });
  const q = useQuery({
    queryKey: ["clinical-encounter", id],
    queryFn: () => apiFetch<any>(`/clinical/encounters/${id}`),
  });

  if (q.isLoading || !q.data) {
    return (
      <View style={styles.container}>
        <AppHeader title="Encounter" onBack={() => router.back()} />
        {q.isError ? <Text style={styles.err}>{(q.error as any)?.message}</Text> : <Loading />}
      </View>
    );
  }
  const { encounter: e, patient: p, checklists, counts } = q.data;
  const locked = e.status === "completed" || e.status === "closed";
  const reqLeft = checklists.reduce(
    (a: number, c: any) => a + (c.progress.required_total - c.progress.required_answered),
    0,
  );
  const name = p ? `${p.first_name} ${p.last_name || ""}`.trim() : "";
  // The neurology case is kept per encounter; its screens take the encounter from the route.
  const openNeuro = (pathname: "/neuro/case" | "/neuro/exam") => router.push({ pathname, params: { encounter: id } });

  return (
    <View style={styles.container}>
      <AppHeader
        title={name || "Encounter"}
        subtitle={`${e.setting} · ${(e.encounter_at || "").slice(0, 16).replace("T", " ")}`}
        onBack={() => router.back()}
        right={<Badge label={STATUS_LABEL[e.status]} tone={statusTone(e.status)} />}
        testID="history-hub-header"
      />
      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: insets.bottom + 120 }}
        refreshControl={
          <RefreshControl
            refreshing={q.isRefetching}
            onRefresh={() => qc.invalidateQueries({ queryKey: ["clinical-encounter", id] })}
          />
        }
      >
        <View style={styles.noteBox}>
          <Text style={styles.noteText}>
            Completing history collection is not a clinical assessment — no diagnosis is generated.
          </Text>
        </View>
        {e.context ? (
          <Card>
            <Text style={styles.muted}>Context</Text>
            <Text style={styles.body}>{e.context}</Text>
          </Card>
        ) : null}

        <Text style={styles.section}>Presenting complaints</Text>
        {checklists.map((c: any) => (
          <Row
            key={c.complaint_id}
            icon="list"
            title={c.complaint}
            sub={`${c.progress.answered}/${c.progress.total} answered · required ${c.progress.required_answered}/${c.progress.required_total} · template v${c.template_version}`}
            right={<ProgressBar value={c.progress.answered} total={c.progress.total} />}
            onPress={() => router.push(`/history/${id}/checklist?template=${encodeURIComponent(c.template_id)}`)}
            testID={`hub-checklist-${c.template_id}`}
          />
        ))}
        {e.complaints
          .filter((c: any) => c.free_text)
          .map((c: any) => (
            <Card key={c.id} testID={`hub-free-${c.id}`}>
              <Text style={styles.rowTitle}>{c.label}</Text>
              <Text style={styles.muted}>Free-text complaint — kept as written, no structured template.</Text>
            </Card>
          ))}

        <Text style={styles.section}>Cardiovascular & ECG</Text>
        {p ? (
          <>
            <Row
              icon="heart"
              title="Cardiovascular workup & ECG analyser"
              sub="Your existing cardio forms, ECG upload, review and lead map"
              onPress={() => cardio.mutate()}
              testID="hub-cardio"
            />
            <Row
              icon="trending-up"
              title="Serial ECG timeline"
              sub="Compare this patient's confirmed ECGs over time"
              onPress={() => router.push(`/ecg/timeline/${p.id}`)}
              testID="hub-ecg-timeline"
            />
          </>
        ) : (
          <Text style={styles.muted}>Link a patient to use the cardiovascular tools.</Text>
        )}

        <Text style={styles.section}>Neurology</Text>
        <Row
          icon="crosshair"
          title="Neurological workup & localisation engine"
          sub="Lesion level and sub-site, eight diagnostic logics and next tests — decision support, not a diagnosis"
          onPress={() => openNeuro("/neuro/case")}
          testID="hub-neuro-case"
        />
        <Row
          icon="check-square"
          title="CNS examination checklist"
          sub="Step-by-step scheme; abnormal findings go into this encounter's neurology case"
          onPress={() => openNeuro("/neuro/exam")}
          testID="hub-neuro-exam"
        />
        <Row
          icon="book"
          title="Neurology knowledge base"
          sub="Harrison 21e, chapters 422 to 457 — tables, search and quick revision"
          onPress={() => router.push("/neuro/kb")}
          testID="hub-neuro-kb"
        />

        <Text style={styles.section}>Encounter data</Text>
        <Row
          icon="activity"
          title="Vital signs"
          sub={
            q.data.counts.vitals
              ? `${q.data.counts.vitals} measurement(s) recorded`
              : "None recorded — missing values are never assumed normal"
          }
          onPress={() => router.push(`/history/${id}/vitals`)}
          testID="hub-vitals"
        />
        <Row
          icon="heart"
          title="Pulse & blood pressure examination"
          sub="Live PP, MAP, inter-arm, orthostatic & paradoxus + editable note"
          onPress={() => router.push(`/history/${id}/pulse-bp`)}
          testID="hub-pulse-bp"
        />
        <Row
          icon="book-open"
          title="Background history"
          sub={
            q.data.counts.history_entries
              ? `${q.data.counts.history_entries} entr${q.data.counts.history_entries === 1 ? "y" : "ies"} recorded`
              : "PMH, meds, allergies, family, social, pregnancy…"
          }
          onPress={() => router.push(`/history/${id}/background`)}
          testID="hub-background"
        />
        <Row
          icon="search"
          title="Examination findings"
          sub={counts.exam_findings ? `${counts.exam_findings} finding(s)` : "None recorded"}
          onPress={() => router.push(`/history/${id}/exam`)}
          testID="hub-exam"
        />
        <Row
          icon="file-text"
          title="History summary"
          sub={counts.summaries ? `${counts.summaries} version(s)` : "Not generated yet"}
          onPress={() => router.push(`/history/${id}/summary`)}
          testID="hub-summary"
        />
        <Row
          icon="clipboard"
          title="Treatment guidelines"
          sub="ICMR / hospital guideline for this presentation — doctor decides"
          onPress={() =>
            router.push({
              pathname: "/guidelines",
              params: { presentation: e.complaints.find((c: any) => c.presentation_key)?.presentation_key || "" },
            })
          }
          testID="hub-guidelines"
        />
        <Text style={styles.muted}>
          History: {(e.history_status || "").replace("_", " ")}
          {reqLeft > 0 && !locked ? ` · ${reqLeft} required question(s) unanswered` : ""}
        </Text>
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        {locked ? (
          <Button
            title="Reopen encounter"
            icon="unlock"
            variant="secondary"
            onPress={() => setReopenOpen(true)}
            testID="hub-reopen"
          />
        ) : e.history_status !== "completed" ? (
          <Button
            title={reqLeft ? `Mark history complete (${reqLeft} required open)` : "Mark history collection complete"}
            icon="check"
            onPress={() => patch.mutate({ history_status: "completed" })}
            loading={patch.isPending}
            testID="hub-history-complete"
          />
        ) : (
          <Button
            title="Complete encounter"
            icon="check-circle"
            onPress={() => patch.mutate({ status: "completed" })}
            loading={patch.isPending}
            testID="hub-complete"
          />
        )}
      </View>
      <Modal visible={reopenOpen} transparent animationType="fade" onRequestClose={() => setReopenOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.modal}>
            <Text style={styles.rowTitle}>Reopen encounter</Text>
            <Text style={styles.muted}>A reason is required and is recorded in the audit log.</Text>
            <Field
              value={reason}
              onChangeText={setReason}
              placeholder="Reason (min 5 characters)"
              maxLength={500}
              testID="reopen-reason"
            />
            <View style={{ flexDirection: "row", gap: spacing.sm }}>
              <Button title="Cancel" variant="ghost" onPress={() => setReopenOpen(false)} style={{ flex: 1 }} />
              <Button
                title="Reopen"
                onPress={() => reopen.mutate()}
                disabled={reason.trim().length < 5}
                loading={reopen.isPending}
                style={{ flex: 1 }}
                testID="reopen-confirm"
              />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  err: { color: colors.error, padding: spacing.lg },
  section: {
    color: colors.muted,
    fontSize: fs.sm,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginTop: spacing.sm,
  },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    backgroundColor: colors.brandSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  rowTitle: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },
  body: { color: colors.onSurface, fontSize: fs.base, marginTop: 2 },
  muted: { color: colors.muted, fontSize: fs.sm },
  noteBox: { padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.brandSecondary },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    backgroundColor: colors.surface,
  },
  backdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.45)", justifyContent: "center", padding: spacing.lg },
  modal: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
    maxWidth: 560,
    width: "100%",
    alignSelf: "center",
  },
  noteText: { color: colors.onBrandSecondary, fontSize: fs.sm, lineHeight: 18 },
}));
