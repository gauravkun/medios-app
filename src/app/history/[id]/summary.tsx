import { useState } from "react";
import { View, Text, ScrollView, KeyboardAvoidingView, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { AI_TIMEOUT_MS, apiFetch } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { AppHeader, Badge, Button, Card, Field, Loading } from "@/components/ui";
import { AskBeforeLeaving } from "@/components/AskBeforeLeaving";
import { useToast } from "@/components/toast";
import { formatDateTime } from "@/features/encounters/format";
import { LoadError } from "@/features/encounters/LoadError";
import { stateLabel, UnsavedNotice } from "@/features/history";
import { neuroSupportLines } from "@/features/history/addenda";
import { backOrHub } from "@/features/history/back";
import { isLockedStatus, LockNotice } from "@/features/history/lock";

const VITAL_LABEL: Record<string, string> = {
  bp: "Blood pressure",
  hr: "Heart rate",
  rr: "Respiratory rate",
  temp: "Temperature",
  spo2: "SpO₂",
  glucose: "Blood glucose",
  weight: "Weight",
  height: "Height",
  gcs: "GCS",
};
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
const fmt = (v: any) =>
  v && typeof v === "object" && !Array.isArray(v) && "amount" in v
    ? `${v.amount} ${v.unit}`
    : Array.isArray(v)
      ? v.join(", ")
      : v == null
        ? ""
        : String(v);

function List({ title, items, render, empty }: any) {
  const styles = useStyles();
  return (
    <View style={{ gap: 4 }}>
      <Text style={styles.h}>{title}</Text>
      {items && items.length ? (
        items.map((x: any, i: number) => (
          <Text key={i} style={styles.li}>
            • {render(x)}
          </Text>
        ))
      ) : (
        <Text style={styles.muted}>{empty || "Not recorded"}</Text>
      )}
    </View>
  );
}

export default function HistorySummary() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery({
    queryKey: ["clinical-summary", id],
    queryFn: () => apiFetch<any>(`/clinical/encounters/${id}/history-summary`),
  });
  const enc = useQuery({
    queryKey: ["clinical-encounter", id],
    queryFn: () => apiFetch<any>(`/clinical/encounters/${id}`),
  });
  const locked = isLockedStatus(enc.data?.encounter?.status);
  const s = q.data?.latest;
  const current: string = s ? s.clinician_text || s.hpi_ai_text || s.hpi_deterministic || "" : "";
  const read = q.isSuccess && !q.isPaused; // the newest version arrived, so none means that none was generated

  // null: nothing typed, so the newest version is shown. Typed text is never replaced; `base` is the version it corrects.
  // `saved`: stored, but the version made from it has not been read yet.
  const [draft, setDraft] = useState<{ text: string; base: number; saved?: boolean } | null>(null);
  const edit = draft?.text ?? current;
  const unsaved = !!s && edit.trim() !== current.trim();
  const newer = unsaved && !!draft && draft.base !== s.version; // made elsewhere since the doctor started typing
  const onChange = (text: string) => setDraft({ text, base: unsaved && draft ? draft.base : s.version });

  // Returned to the mutations, so they stay pending until the new version is on the screen.
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["clinical-encounter", id] });
    return qc.invalidateQueries({ queryKey: ["clinical-summary", id] });
  };
  const gen = useMutation({
    mutationFn: () =>
      apiFetch(`/clinical/encounters/${id}/history-summary`, {
        method: "POST",
        body: { use_ai: true },
        timeoutMs: AI_TIMEOUT_MS,
      }),
    onSuccess: refresh,
    onError: (e: any) => toast.show(e.message, "error"),
  });
  const save = useMutation({
    mutationFn: ({ text, base }: { text: string; base: number }) =>
      apiFetch(`/clinical/encounters/${id}/history-summary/edit`, {
        method: "POST",
        body: { clinician_text: text.trim(), expected_version: base },
      }),
    onSuccess: async (_, sent) => {
      toast.show("Reviewed version saved", "success");
      setDraft((d) => d && { ...d, saved: true });
      await refresh();
      // When that failed, the text on screen is the saved one and the version read before is the old one.
      if (qc.getQueryData<any>(["clinical-summary", id])?.latest?.version > sent.base) setDraft(null);
    },
    onError: (e: any) => {
      if (e.status !== 409) return toast.show(e.message, "error");
      refresh(); // locked, or there is a newer version: shown next to the typed text, which stays
      const locked = /start an addendum/i.test(e.message);
      toast.show(locked ? e.message : "Not saved. The summary was changed elsewhere.", "error");
    },
  });

  const busy = gen.isPending || save.isPending; // a new version is on its way and will replace the text
  const st = s?.structured;
  // An edited version keeps the lists of the generated version before it.
  const listsMade = [s, ...(q.data?.versions ?? [])].find((v) => v?.kind === "generated")?.created_at;
  const madeWhen = listsMade ? `on ${formatDateTime(listsMade)}` : "with the generated version";
  const origin = !s ? null : s.clinician_text ? (
    <Badge label="Clinician reviewed" tone="success" />
  ) : s.ai_generated ? (
    <Badge label="AI draft" tone="info" />
  ) : (
    <Badge label="From responses" tone="neutral" />
  );
  const supportLines = neuroSupportLines(st?.neurology?.support);
  const hist = (x: any) =>
    `${x.text || stateLabel(x.state)}${x.text && x.state !== "positive" ? ` (${stateLabel(x.state)})` : ""}`;

  return (
    <View style={styles.container}>
      <AppHeader
        title="History summary"
        subtitle={s ? `Version ${s.version} · ${s.kind.replace("_", " ")}` : read ? "Not generated" : undefined}
        onBack={() => backOrHub(router, id)}
        testID="summary-header"
      />
      <AskBeforeLeaving when={!locked && unsaved && !draft?.saved} text="Your edit of the summary is not saved." />
      {q.isLoading ? (
        <Loading />
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: insets.bottom + 110 }}
          >
            <View style={styles.note}>
              <Icon name="shield" size={14} color={colors.info} />
              <Text style={styles.noteText}>
                Documentation only — no diagnosis or treatment advice. Unknown / not-assessed items are never shown as
                negatives.
              </Text>
            </View>
            {locked ? <LockNotice status={enc.data.encounter.status} /> : null}
            {locked && unsaved && edit.trim() ? <UnsavedNotice /> : null}
            {read ? null : (
              <LoadError what="the history summary" error={q.error} onRetry={q.refetch} retrying={q.isFetching} />
            )}
            {!s ? (
              read ? (
                <Text style={styles.muted}>
                  {locked
                    ? "No summary was generated for this encounter."
                    : "Generate a summary from the responses you have recorded."}
                </Text>
              ) : null
            ) : (
              <>
                {newer ? (
                  <Card style={{ gap: spacing.sm }} testID="summary-newer">
                    <View style={styles.rowBetween}>
                      <Text style={styles.title}>Newer version {s.version}</Text>
                      {origin}
                    </View>
                    <Text style={styles.warn} accessibilityRole="alert">
                      This version was made elsewhere while you were typing. Your own text is below and is not saved.
                    </Text>
                    <Text style={styles.li} selectable>
                      {current}
                    </Text>
                    {locked ? null : (
                      <>
                        <Button
                          title="Keep my text"
                          variant="secondary"
                          onPress={() => setDraft({ text: edit, base: s.version })}
                          testID="summary-keep-mine"
                        />
                        <Button
                          title={`Discard my text, use version ${s.version}`}
                          variant="ghost"
                          onPress={() => setDraft(null)}
                          testID="summary-use-newer"
                        />
                      </>
                    )}
                  </Card>
                ) : null}
                <Card style={{ gap: spacing.sm }}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.title}>History of presenting illness</Text>
                    {newer ? <Badge label="Not saved" tone="warning" /> : origin}
                  </View>
                  {s.ai_label && !s.clinician_text ? (
                    <Text style={styles.aiLabel} testID="summary-ai-label">
                      {s.ai_label}
                    </Text>
                  ) : null}
                  {s.ai_error ? <Text style={styles.warn}>{s.ai_error}</Text> : null}
                  {(s.ai_review_flags || []).map((f: string) => (
                    <Text key={f} style={styles.warn}>
                      ⚠ Review: {f}
                    </Text>
                  ))}
                  <Field
                    value={edit}
                    onChangeText={onChange}
                    editable={!locked && !busy}
                    multiline
                    maxLength={20000}
                    style={{ minHeight: 150, textAlignVertical: "top" }}
                    testID="summary-edit"
                  />
                  {s.clinician_text ? (
                    <Text style={styles.muted}>
                      Clinician-edited text. The original AI draft and source answers are preserved.
                    </Text>
                  ) : null}
                </Card>
                <Text style={styles.muted} testID="summary-age">
                  The lists below were made {madeWhen}. Entries made after that are not included.
                  {locked ? "" : " Regenerate to add them."}
                </Text>
                {st.complaints.map((c: any) => (
                  <Card key={c.template_id} style={{ gap: spacing.md }} testID={`summary-complaint-${c.template_id}`}>
                    <Text style={styles.title}>
                      {c.complaint} <Text style={styles.muted}>(template v{c.template_version})</Text>
                    </Text>
                    <List
                      title="Relevant positives"
                      items={c.relevant_positives}
                      render={(p: any) =>
                        `${p.question}${p.value != null ? `: ${fmt(p.value)}` : ""}${p.notes ? ` — ${p.notes}` : ""}`
                      }
                    />
                    <List
                      title="Relevant negatives (explicitly denied)"
                      items={c.relevant_negatives}
                      render={(n: any) => n.question}
                    />
                    <List
                      title="Unknown / not assessed"
                      items={c.unknown_or_unassessed}
                      render={(u: any) => `${u.question} — ${stateLabel(u.state)}`}
                      empty="None"
                    />
                    <List
                      title="No response yet"
                      items={c.no_response}
                      render={(m: any) => `${m.question}${m.required ? " (required)" : ""}`}
                      empty="All questions answered"
                    />
                    {c.incomplete_sections.length ? (
                      <Text style={styles.warn}>Incomplete sections: {c.incomplete_sections.join(", ")}</Text>
                    ) : null}
                  </Card>
                ))}
                {st.free_text_complaints.length ? (
                  <Card>
                    <List title="Other complaints (free text)" items={st.free_text_complaints} render={(x: any) => x} />
                  </Card>
                ) : null}
                <Card style={{ gap: spacing.md }}>
                  <List title="Past medical history" items={st.past_medical_history} render={hist} />
                  <List title="Past surgical history" items={st.past_surgical_history} render={hist} />
                  <List title="Medications" items={st.medication_history} render={hist} />
                  <List title="Allergies" items={st.allergy_history} render={hist} />
                  <List title="Family history" items={st.family_history} render={hist} />
                  <List title="Personal / social history" items={st.social_history} render={hist} />
                  <List title="Risk factors" items={st.risk_factors} render={hist} />
                  <List title="Pregnancy" items={st.pregnancy} render={hist} />
                </Card>
                <Card style={{ gap: spacing.md }}>
                  <List
                    title="Vital signs (latest)"
                    items={st.vitals_latest}
                    render={(v: any) =>
                      `${VITAL_LABEL[v.name] || v.name}: ${v.value}${v.value_2 != null ? `/${v.value_2}` : ""} ${v.unit} (${formatDateTime(v.captured_at)}, ${v.source})`
                    }
                  />
                  {st.vitals_not_recorded.length ? (
                    <Text style={styles.muted}>
                      Not recorded: {st.vitals_not_recorded.map((k: string) => VITAL_LABEL[k] || k).join(", ")}
                    </Text>
                  ) : null}
                  {st.pulse_bp_note ? (
                    <View style={{ gap: 4 }}>
                      <Text style={styles.h}>Pulse & BP examination</Text>
                      <Text style={styles.li}>{st.pulse_bp_note}</Text>
                    </View>
                  ) : null}
                  <List
                    title="Examination findings"
                    items={st.examination_findings}
                    render={(f: any) => `${f.system === "ent" ? "ENT" : cap(f.system)}: ${f.text}`}
                  />
                </Card>
                {st.neurology ? (
                  <Card style={{ gap: spacing.md }} testID="summary-neurology">
                    <Text style={styles.title}>Neurology</Text>
                    <View style={{ gap: 4 }}>
                      <Text style={styles.h}>Findings</Text>
                      {st.neurology.findings ? (
                        <Text style={styles.li}>{st.neurology.findings}</Text>
                      ) : (
                        <Text style={styles.muted}>No findings recorded</Text>
                      )}
                      {st.neurology.exam_steps_done ? (
                        <Text style={styles.muted}>Examination steps done: {st.neurology.exam_steps_done}</Text>
                      ) : null}
                    </View>
                    {supportLines.length ? (
                      <List
                        title="Decision support, not a diagnosis"
                        items={supportLines}
                        render={(line: string) => line}
                      />
                    ) : null}
                  </Card>
                ) : null}
              </>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      )}
      {locked || enc.isLoading || !q.data ? null : (
        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
          {/* A new version replaces the text above, so an edit has to be saved first. An edit of an older version is not
              saved before the doctor has seen the newer one and chosen. */}
          <Button
            title={s ? "Regenerate" : "Generate summary"}
            variant={s ? "secondary" : "primary"}
            icon="refresh-cw"
            onPress={() => {
              setDraft(null);
              gen.mutate();
            }}
            loading={gen.isPending}
            disabled={unsaved}
            style={{ flex: 1 }}
            testID="summary-generate"
          />
          {s ? (
            <Button
              title="Save reviewed"
              icon="check"
              onPress={() => draft && save.mutate(draft)}
              loading={save.isPending}
              disabled={!edit.trim() || !unsaved || newer}
              style={{ flex: 1 }}
              testID="summary-save"
            />
          ) : null}
        </View>
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  title: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700", flexShrink: 1 },
  h: { color: colors.onSurfaceSecondary, fontSize: fs.base, fontWeight: "700" },
  li: { color: colors.onSurface, fontSize: fs.base, lineHeight: 20 },
  muted: { color: colors.muted, fontSize: fs.sm },
  warn: { color: colors.warning, fontSize: fs.sm, fontWeight: "600" },
  aiLabel: { color: colors.info, fontSize: fs.sm, fontWeight: "700" },
  note: {
    flexDirection: "row",
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.brandSecondary,
  },
  noteText: { flex: 1, color: colors.onBrandSecondary, fontSize: fs.sm, lineHeight: 18 },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  footer: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    backgroundColor: colors.surface,
  },
}));
