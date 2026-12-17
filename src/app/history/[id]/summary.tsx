import { useEffect, useState } from "react";
import { View, Text, ScrollView, KeyboardAvoidingView, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { AppHeader, Badge, Button, Card, Field, Loading } from "@/components/ui";
import { useToast } from "@/components/toast";
import { stateLabel } from "@/features/history";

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
  const [edit, setEdit] = useState("");
  const q = useQuery({
    queryKey: ["clinical-summary", id],
    queryFn: () => apiFetch<any>(`/clinical/encounters/${id}/history-summary`),
  });
  const s = q.data?.latest;
  const current = s ? s.clinician_text || s.hpi_ai_text || s.hpi_deterministic || "" : "";
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync editable draft from server data
    setEdit(current);
  }, [s?.version]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["clinical-summary", id] });
    qc.invalidateQueries({ queryKey: ["clinical-encounter", id] });
  };
  const gen = useMutation({
    mutationFn: () =>
      apiFetch(`/clinical/encounters/${id}/history-summary`, { method: "POST", body: { use_ai: true } }),
    onSuccess: refresh,
    onError: (e: any) => toast.show(e.message, "error"),
  });
  const save = useMutation({
    mutationFn: () =>
      apiFetch(`/clinical/encounters/${id}/history-summary/edit`, {
        method: "POST",
        body: { clinician_text: edit.trim(), expected_version: s.version },
      }),
    onSuccess: () => {
      refresh();
      toast.show("Reviewed version saved", "success");
    },
    onError: (e: any) => toast.show(e.message, "error"),
  });

  const st = s?.structured;
  const hist = (x: any) =>
    `${x.text || stateLabel(x.state)}${x.text && x.state !== "positive" ? ` (${stateLabel(x.state)})` : ""}`;

  return (
    <View style={styles.container}>
      <AppHeader
        title="History summary"
        subtitle={s ? `Version ${s.version} · ${s.kind.replace("_", " ")}` : "Not generated"}
        onBack={() => router.back()}
        testID="summary-header"
      />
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
            {!s ? (
              <Text style={styles.muted}>Generate a summary from the responses you have recorded.</Text>
            ) : (
              <>
                <Card style={{ gap: spacing.sm }}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.title}>History of presenting illness</Text>
                    {s.clinician_text ? (
                      <Badge label="Clinician reviewed" tone="success" />
                    ) : s.ai_generated ? (
                      <Badge label="AI draft" tone="info" />
                    ) : (
                      <Badge label="From responses" tone="neutral" />
                    )}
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
                    onChangeText={setEdit}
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
                      `${VITAL_LABEL[v.name] || v.name}: ${v.value}${v.value_2 != null ? `/${v.value_2}` : ""} ${v.unit} (${new Date(v.captured_at).toLocaleString()}, ${v.source})`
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
              </>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      )}
      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Button
          title={s ? "Regenerate" : "Generate summary"}
          variant={s ? "secondary" : "primary"}
          icon="refresh-cw"
          onPress={() => gen.mutate()}
          loading={gen.isPending}
          style={{ flex: 1 }}
          testID="summary-generate"
        />
        {s ? (
          <Button
            title="Save reviewed"
            icon="check"
            onPress={() => save.mutate()}
            loading={save.isPending}
            disabled={!edit.trim() || edit.trim() === current.trim()}
            style={{ flex: 1 }}
            testID="summary-save"
          />
        ) : null}
      </View>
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
