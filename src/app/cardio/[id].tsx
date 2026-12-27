import { useEffect, useState } from "react";
import { View, Text, Pressable, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation, useRouter, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { AI_TIMEOUT_MS, ApiError, apiFetch, type ApiBody } from "@/lib/api";
import { uploadForm } from "@/lib/upload";
import { Icon } from "@/components/Icon";
import { AppHeader, Button, Card, Loading, Badge } from "@/components/ui";
import { SchemaForm } from "@/features/history/Questionnaire";
import { useToast } from "@/components/toast";
import { makeDocument } from "@/features/encounters/documents";
import { errorText, formatDateTime, patientName } from "@/features/encounters/format";
import { LoadError } from "@/features/encounters/LoadError";
import { SaveStatus, UnsavedNotice, useAutosave } from "@/features/history";
import { backOrHub } from "@/features/history/back";
import { LockNotice, type RecordLock } from "@/features/history/lock";
import { savesSettled } from "@/features/history/saves";

type Cardio = { presentation: string | null; answers: Record<string, any> };

function redFlags(schema: any, answers: Record<string, any>): string[] {
  if (!schema) return [];
  const out: string[] = [];
  schema.sections.forEach((s: any) =>
    s.fields.forEach((f: any) => {
      if (f.priority !== "HIGH_RISK") return;
      const v = answers[f.id];
      const pos =
        f.type === "yes_no_unknown"
          ? v === "Yes"
          : Array.isArray(v)
            ? v.length > 0
            : v && !["No", "Unknown"].includes(v);
      if (pos) out.push(f.label);
    }),
  );
  return out;
}

/** A part that is not there yet, or could not be loaded, must not look like an empty one. */
function Missing({ what, query }: { what: string; query: UseQueryResult<any> }) {
  if (query.isLoading) return <Loading />;
  if (!query.isError && !query.isPaused) return null;
  return <LoadError what={what} error={query.error} onRetry={query.refetch} retrying={query.isFetching} />;
}

export default function CardioScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const navigation = useNavigation();
  const qc = useQueryClient();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();

  const { data, error, refetch, isFetching } = useQuery({
    queryKey: ["encounter", id],
    queryFn: async () => {
      await savesSettled(`cardio/${id}`);
      return apiFetch(`/encounters/${id}`);
    },
    gcTime: 0, // opened again, it starts from the stored answers and not from an older copy
  });
  const lock: RecordLock = data?.lock ?? null;
  const locked = !!lock?.locked;
  const presentations = useQuery({
    queryKey: ["cardio-presentations"],
    queryFn: () => apiFetch("/cardio/presentations"),
  });

  const [draft, setDraft] = useState<Cardio | null>(null); // null: nothing unsaved, show the server's answers
  const [ecgBusy, setEcgBusy] = useState(false);
  const [genBusy, setGenBusy] = useState(false);
  const saved = data?.encounter?.cardio;
  const { presentation, answers }: Cardio = draft ?? {
    presentation: saved?.presentation || null,
    answers: saved?.answers || {},
  };

  const patient = data?.patient;
  const questions = useQuery({
    queryKey: ["cardio-schema", presentation],
    queryFn: () => apiFetch(`/cardio/schema/${presentation}`),
    enabled: !!presentation,
  });
  const schema = questions.data;
  const ecgs = useQuery({
    queryKey: ["ecg", patient?.id],
    queryFn: () => apiFetch(`/ecg?patient_id=${patient.id}`),
    enabled: !!patient?.id,
  });

  const save = useAutosave<Cardio>(
    async (cardio) => {
      try {
        const encounter = await apiFetch(`/encounters/${id}`, { method: "PATCH", body: { cardio } });
        if (qc.getQueryData(["encounter", id])) {
          // A read that started before this save would bring the older answers back.
          await qc.cancelQueries({ queryKey: ["encounter", id] });
          qc.setQueryData(["encounter", id], (old: any) => old && { ...old, encounter });
        }
        setDraft((d) => (d === cardio ? null : d));
      } catch (e: any) {
        if (e.status === 409) refetch(); // locked since this screen loaded
        throw e;
      }
    },
    600,
    locked,
    {
      record: `cardio/${id}`,
      label: "Heart workup",
      hub: lock?.encounter_id,
      href: `/cardio/${id}`,
      ready: !!data,
      restore: setDraft,
    },
  );
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the lock ended this draft
    if (save.lost) setDraft(null); // the stored answers may have been changed under an addendum since
  }, [save.lost]);
  const change = (next: Cardio) => {
    if (locked) return;
    setDraft(next);
    save.schedule(next);
  };

  /** Both take long. When the doctor went on to another patient meanwhile, the message says whom it is about. */
  const failedLater = (what: string, e: any, otherwise: string) => {
    if (e?.status === 401) return; // signed out: no patient's name on the sign-in page
    const text = e instanceof ApiError && e.status >= 500 && e.status !== 503 ? otherwise : errorText(e);
    toast.show(navigation.isFocused() ? text : `${what} of ${patientName(patient)}: ${text}`, "error");
  };

  const analyzeEcg = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.7 });
    if (res.canceled || !res.assets[0]) return;
    const a = res.assets[0];
    setEcgBusy(true);
    try {
      const attachment = await uploadForm<{ id: string }>(`/upload?patient_id=${patient.id}&encounter_id=${id}`, {
        uri: a.uri,
        name: a.fileName || "ecg.jpg",
        file: a.file,
      });
      const study = await apiFetch<any>("/ecg/analyze", {
        method: "POST",
        body: {
          attachment_id: attachment.id,
          encounter_id: id,
          patient_id: patient.id,
        } satisfies ApiBody<"EcgAnalyzeBody">,
        timeoutMs: AI_TIMEOUT_MS,
      });
      qc.invalidateQueries({ queryKey: ["ecg", patient.id] });
      const here = navigation.isFocused();
      const name = patientName(patient);
      if (study.encounter_id === null) {
        qc.invalidateQueries({ queryKey: ["encounter", id] }); // locked since this screen loaded
        toast.show(
          `The encounter was completed meanwhile. This ECG is saved with ${name}, not in the encounter.`,
          "info",
        );
      } else if (!here) toast.show(`ECG of ${name} is ready. Open it from the heart workup.`, "info");
      if (here) router.push(`/ecg/${study.id}`);
    } catch (e: any) {
      if (e?.status === 409) refetch();
      failedLater("ECG", e, "ECG analysis failed. Try a clearer image.");
    } finally {
      setEcgBusy(false);
    }
  };

  const generate = async () => {
    if (!presentation) {
      toast.show("Select a presentation first.", "error");
      return;
    }
    setGenBusy(true);
    try {
      if (!(await save.flush())) return; // the document is made from the saved answers
      const doc = await makeDocument("/documents/generate", {
        encounter_id: id,
        doc_type: "cardiovascular_history",
      } satisfies ApiBody<"GenerateBody">);
      qc.invalidateQueries({ queryKey: ["documents"] });
      if (navigation.isFocused()) router.push(`/document/${doc.id}`);
      else toast.show(`Heart history of ${patientName(patient)} is ready. Open it from Documents.`, "info");
    } catch (e: any) {
      if (e?.status === 409) refetch();
      failedLater("Heart history", e, "Generation failed.");
    } finally {
      setGenBusy(false);
    }
  };

  if (!data) {
    return (
      <View style={styles.container}>
        <AppHeader title="Cardiovascular" onBack={() => backOrHub(router, lock?.encounter_id)} />
        {error ? (
          <LoadError what="the heart workup" error={error} onRetry={refetch} retrying={isFetching} />
        ) : (
          <Loading />
        )}
      </View>
    );
  }

  const flags = redFlags(schema, answers);
  const fullName = `${patient.first_name} ${patient.last_name || ""}`.trim();

  return (
    <View style={styles.container}>
      <AppHeader
        title="Cardiovascular workup"
        subtitle={fullName}
        onBack={() => backOrHub(router, lock?.encounter_id)}
        testID="cardio-header"
        right={<SaveStatus state={save.state} onRetry={locked ? undefined : save.flush} />}
      />

      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 120, gap: spacing.lg }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {locked ? <LockNotice status={lock?.status} encounterId={lock?.encounter_id} /> : null}
        {(locked && draft) || save.lost ? <UnsavedNotice again={!draft} /> : null}
        <Text style={styles.q}>What is the main presentation?</Text>
        <View style={styles.grid}>
          {(presentations.data || []).map((p: any) => {
            const sel = presentation === p.id;
            return (
              <Pressable
                key={p.id}
                testID={`cardio-present-${p.id}`}
                onPress={() => change({ presentation: p.id, answers })}
                disabled={locked}
                accessibilityRole="button"
                accessibilityState={{ selected: sel, disabled: locked }}
                style={[styles.presentCard, sel && styles.presentSel]}
              >
                <Icon name={p.icon} size={22} color={sel ? colors.onBrandPrimary : colors.brandPrimary} />
                <Text style={[styles.presentLabel, sel && { color: colors.onBrandPrimary }]}>{p.display_name}</Text>
              </Pressable>
            );
          })}
        </View>
        {presentations.data ? null : <Missing what="the presentations" query={presentations} />}

        {flags.length ? (
          <View style={styles.flagBanner} testID="cardio-red-flags">
            <Icon name="alert-triangle" size={16} color={colors.error} />
            <Text style={styles.flagText}>Documented red flags: {flags.join(" · ")}. Clinician review required.</Text>
          </View>
        ) : null}

        {presentation && schema ? (
          <View style={{ gap: spacing.lg, pointerEvents: locked ? "none" : "auto" }} aria-disabled={locked}>
            <SchemaForm schema={schema} value={answers} onChange={(v) => change({ presentation, answers: v })} />
          </View>
        ) : (
          <Missing what="the questions and red flags" query={questions} />
        )}

        {/* ECG */}
        <View style={{ gap: spacing.md }}>
          <Text style={styles.q}>ECG</Text>
          {locked ? null : (
            <Button
              title={ecgBusy ? "Analyzing ECG…" : "Analyze ECG"}
              icon="upload"
              variant="secondary"
              onPress={analyzeEcg}
              loading={ecgBusy}
              testID="cardio-analyze-ecg"
            />
          )}
          {ecgs.data?.length ? null : <Missing what="the earlier ECGs" query={ecgs} />}
          {(ecgs.data || []).length >= 2 ? (
            <Button
              title="Compare ECGs over time"
              icon="trending-up"
              variant="ghost"
              onPress={() => router.push(`/ecg/timeline/${patient.id}`)}
              testID="cardio-ecg-timeline"
            />
          ) : null}
          {(ecgs.data || []).map((s: any) => {
            const ai = s.ai_interpretation || {};
            const urgent = (ai.urgent_flags || []).length > 0;
            return (
              <Card key={s.id} onPress={() => router.push(`/ecg/${s.id}`)} testID={`ecg-item-${s.id}`}>
                <View style={styles.ecgRow}>
                  <View style={[styles.ecgIcon, urgent && { backgroundColor: colors.errorSoft }]}>
                    <Icon name="activity" size={18} color={urgent ? colors.error : colors.brandPrimary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.ecgRead} numberOfLines={2}>
                      {ai.rapid_read || "ECG analysis"}
                    </Text>
                    <Text style={styles.muted}>{formatDateTime(s.created_at)}</Text>
                  </View>
                  <Badge
                    label={
                      s.review_status === "CLINICIAN_CONFIRMED"
                        ? "Confirmed"
                        : s.review_status === "CLINICIAN_EDITED"
                          ? "Edited"
                          : s.review_status === "CLINICIAN_REJECTED"
                            ? "Rejected"
                            : "Review"
                    }
                    tone={
                      s.review_status?.startsWith("CLINICIAN_C") || s.review_status === "CLINICIAN_EDITED"
                        ? "success"
                        : urgent
                          ? "danger"
                          : "warning"
                    }
                  />
                </View>
              </Card>
            );
          })}
        </View>
      </ScrollView>

      {locked ? null : (
        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
          <Button
            title="Generate cardiovascular history"
            icon="file-text"
            onPress={generate}
            loading={genBusy}
            disabled={!presentation}
            testID="cardio-generate"
          />
        </View>
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  q: { color: colors.onSurface, fontSize: fs.xl, fontWeight: "800" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  presentCard: {
    width: "31%",
    flexGrow: 1,
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  presentSel: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  presentLabel: { color: colors.onSurface, fontSize: fs.sm, fontWeight: "600", textAlign: "center" },
  flagBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.errorSoft,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  flagText: { color: colors.error, fontSize: fs.base, fontWeight: "600", flex: 1 },
  ecgRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  ecgIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.brandSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  ecgRead: { color: colors.onSurface, fontSize: fs.base, fontWeight: "600" },
  muted: { color: colors.muted, fontSize: fs.sm, marginTop: 2 },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    backgroundColor: colors.bar,
  },
}));
