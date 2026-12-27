import { useEffect, useState } from "react";
import { View, Text, ScrollView, TextInput, Platform, KeyboardAvoidingView, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation, useRouter, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { AI_TIMEOUT_MS, apiFetch, fileLink } from "@/lib/api";
import { AskBeforeLeaving } from "@/components/AskBeforeLeaving";
import { Icon } from "@/components/Icon";
import { AppHeader, Button, Card, Loading, Badge, Chip } from "@/components/ui";
import { EcgLeadMap, aiStGrid } from "@/features/ecg/EcgLeadMap";
import { axisChoice, rhythmChoice } from "@/features/ecg/prefill";
import { useToast } from "@/components/toast";
import { errorText, patientName } from "@/features/encounters/format";
import { LoadError } from "@/features/encounters/LoadError";
import { UnsavedNotice } from "@/features/history";
import { backOrHub } from "@/features/history/back";
import { LockNotice, type RecordLock } from "@/features/history/lock";

const MEASUREMENTS: [string, string][] = [
  ["Rate", "rate_bpm"],
  ["Rhythm", "rhythm"],
  ["Regularity", "regularity"],
  ["Axis", "axis"],
  ["PR (ms)", "pr_ms"],
  ["QRS (ms)", "qrs_ms"],
  ["QT (ms)", "qt_ms"],
  ["QTc (ms)", "qtc_ms"],
];
const NARRATIVE: [string, string][] = [
  ["P waves", "p_waves"],
  ["R-wave progression", "r_wave_progression"],
  ["Q waves", "q_waves"],
  ["ST segments", "st_segments"],
  ["T waves", "t_waves"],
  ["Conduction", "conduction"],
  ["Hypertrophy", "hypertrophy"],
];
const LEADS = ["I", "II", "III", "aVR", "aVL", "aVF", "V1", "V2", "V3", "V4", "V5", "V6"];
const RHYTHM_OPTS = [
  "Sinus rhythm",
  "Sinus brady",
  "Sinus tachy",
  "Atrial fibrillation",
  "Atrial flutter",
  "SVT",
  "VT",
  "Paced",
  "AV block",
  "Junctional",
  "Other",
];
/** "60-70" would be sent as null: the API stores no value and answers that all is well. */
const PLAIN_NUMBER = /^\d+(\.\d+)?$/;
const AXIS_OPTS = ["Normal", "Left axis", "Right axis", "Extreme"];
const ST_STATES: { key: string; label: string }[] = [
  { key: "ISO", label: "—" },
  { key: "STE", label: "STE ↑" },
  { key: "STD", label: "STD ↓" },
  { key: "TINV", label: "T inv" },
];

export default function EcgReview() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const navigation = useNavigation();
  const qc = useQueryClient();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();

  const { data, error, refetch, isFetching } = useQuery({
    queryKey: ["ecg-study", id],
    queryFn: () => apiFetch(`/ecg/${id}`),
  });
  const lock: RecordLock = data?.lock ?? null;
  const locked = !!lock?.locked;
  // The study itself has only the patient's id.
  const patient = useQuery({
    queryKey: ["patient", data?.patient_id],
    queryFn: () => apiFetch<any>(`/patients/${data.patient_id}`),
    enabled: !!data?.patient_id,
  });
  const person = patient.data?.patient;
  const attachmentId: string | undefined = data?.attachment_id;
  // Signed links expire after ~120 s; refresh well before that so a re-render never loads a dead link.
  const { data: imageUrl } = useQuery({
    queryKey: ["file-link", attachmentId],
    queryFn: () => fileLink(attachmentId!),
    enabled: !!attachmentId,
    staleTime: 60_000,
  });
  const [typedNote, setTypedNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<"values" | "note" | null>(null); // which button is saving
  const fixed = locked || !!busy; // the screen closes after a save, so nothing may be typed during it
  const [cmp, setCmp] = useState<any>(null);
  const [cmpBusy, setCmpBusy] = useState(false);

  // Clinician structured ECG (primary, reliable path)
  const [rate, setRate] = useState("");
  const [rhythm, setRhythm] = useState<string>("");
  const [axis, setAxis] = useState<string>("");
  const [pr, setPr] = useState("");
  const [qrs, setQrs] = useState("");
  const [qtc, setQtc] = useState("");
  const [stGrid, setStGrid] = useState<Record<string, string>>({});
  const [impression, setImpression] = useState("");

  /** A request can end after the doctor went on to another patient: then say whose ECG it is about. */
  const say = (text: string, kind: "success" | "error" | "info") =>
    toast.show(navigation.isFocused() ? text : `${person ? `ECG of ${patientName(person)}` : "ECG"}: ${text}`, kind);
  /** What was on the screen when it was last saved, and the way out. */
  const [stored, setStored] = useState<{ content: string; close: () => void } | null>(null);
  useEffect(() => stored?.close(), [stored]); // after the render that stops AskBeforeLeaving
  const savedAndClose = () =>
    setStored({
      content,
      // Only while the doctor is still here, or it would close the screen they are on by now.
      close: () => {
        if (navigation.isFocused()) backOrHub(router, lock?.encounter_id);
      },
    });
  // The encounter may have been locked since this screen loaded, so read the study again.
  const failed = (e: any) => {
    if (e?.status === 401) return; // signed out: no patient's name on the sign-in page
    say(errorText(e), "error");
    refetch();
  };

  const cycleLead = (lead: string) => {
    setStGrid((g) => {
      const cur = g[lead] || "ISO";
      const idx = ST_STATES.findIndex((s) => s.key === cur);
      const next = ST_STATES[(idx + 1) % ST_STATES.length].key;
      return { ...g, [lead]: next };
    });
  };

  const prefillFromAI = () => {
    const ai = data?.ai_interpretation || {};
    if (ai.rate_bpm != null) setRate(String(ai.rate_bpm));
    const aiRhythm = rhythmChoice(ai.rhythm);
    if (aiRhythm) setRhythm(aiRhythm);
    const aiAxis = axisChoice(ai.axis);
    if (aiAxis) setAxis(aiAxis);
    if (ai.pr_ms != null) setPr(String(ai.pr_ms));
    if (ai.qrs_ms != null) setQrs(String(ai.qrs_ms));
    if (ai.qtc_ms != null) setQtc(String(ai.qtc_ms));
    const aiLeads = Object.entries(aiStGrid(ai.ischemia)).filter(([lead]) => LEADS.includes(lead));
    // A lead that is already marked stays as it is.
    setStGrid((g) => Object.fromEntries([...aiLeads, ...Object.entries(g).filter(([, change]) => change !== "ISO")]));
    toast.show(
      aiRhythm
        ? "Prefilled from AI read — verify against the tracing"
        : "Rhythm not filled in: choose it. Verify all other values against the tracing.",
      "info",
    );
  };

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["ecg-study", id] });
    qc.invalidateQueries({ queryKey: ["ecg", data?.patient_id] });
  };
  const sendReview = (clinician_interpretation: string, review_status: string) =>
    apiFetch(`/ecg/${id}/review`, { method: "PATCH", body: { clinician_interpretation, review_status } });

  const compare = async () => {
    setCmpBusy(true);
    try {
      const r = await apiFetch<any>(`/ecg/${id}/compare`, { method: "POST", timeoutMs: AI_TIMEOUT_MS });
      setCmp(r);
      if (!r.available) say("No previous ECG to compare.", "info");
    } catch (e) {
      failed(e);
    } finally {
      setCmpBusy(false);
    }
  };

  const status = data?.review_status;
  const rejected = status === "CLINICIAN_REJECTED";
  const aiText: string = (data?.ai_interpretation?.rapid_read || "").trim();
  const storedNote: string = data?.clinician_interpretation || "";
  // Rejecting used to store the untouched AI text as the clinician's words.
  const clinicianText = rejected && storedNote.trim() === aiText ? "" : storedNote;
  // Nothing typed: the note is the saved one, or the AI draft. A refetch never replaces what was typed.
  const savedNote = clinicianText || (rejected ? "" : aiText);
  const note = typedNote ?? savedNote;
  const isAiText = note.trim() === aiText;
  // The doctor's words, and not the untouched AI draft or the note that the API makes from the values.
  const ownNote = !!note.trim() && (note !== savedNote || rejected || status === "CLINICIAN_EDITED");
  const cs = data?.clinician_structured;
  const [shownCs, setShownCs] = useState<any>(null);
  if (cs && cs !== shownCs) {
    setShownCs(cs);
    if (cs.rate_bpm != null) setRate(String(cs.rate_bpm));
    setRhythm(cs.rhythm || "");
    setAxis(cs.axis || "");
    if (cs.pr_ms != null) setPr(String(cs.pr_ms));
    if (cs.qrs_ms != null) setQrs(String(cs.qrs_ms));
    if (cs.qtc_ms != null) setQtc(String(cs.qtc_ms));
    setStGrid(cs.st_grid || {});
    setImpression(cs.impression || "");
  }

  const values = [rate, rhythm, axis, pr, qrs, qtc, impression].map((v) => v.trim());
  const savedValues = [cs?.rate_bpm, cs?.rhythm, cs?.axis, cs?.pr_ms, cs?.qrs_ms, cs?.qtc_ms, cs?.impression];
  const hasValues = values.some(Boolean) || LEADS.some((lead) => (stGrid[lead] || "ISO") !== "ISO");
  const leadsUnsaved = LEADS.some((lead) => (stGrid[lead] || "ISO") !== (cs?.st_grid?.[lead] || "ISO"));
  const valuesUnsaved = values.some((v, i) => v !== String(savedValues[i] ?? "").trim()) || leadsUnsaved;
  const content = JSON.stringify([values, stGrid, note]);
  const numbers: [name: string, key: string, text: string][] = [
    ["Rate", "rate_bpm", rate.trim()],
    ["PR", "pr_ms", pr.trim()],
    ["QRS", "qrs_ms", qrs.trim()],
    ["QTc", "qtc_ms", qtc.trim()],
  ];

  /**
   * The values and the note are separate calls. The values go first, because the API then writes its own note from
   * them, and a note in the doctor's words has to replace that one. An untouched AI draft must not.
   */
  const save = async (withValues: boolean, withNote: boolean) => {
    const wrong = withValues && numbers.find(([, , text]) => text && !PLAIN_NUMBER.test(text));
    if (wrong) {
      toast.show(`${wrong[0]}: "${wrong[2]}" is not a number. Nothing is saved yet.`, "error");
      return;
    }
    const sendNote = ownNote || (withNote && !withValues);
    // Unchanged since it was confirmed: a note made from the values does not become the doctor's own words.
    const confirmed = note === savedNote && status === "CLINICIAN_CONFIRMED";
    setBusy(withNote ? "note" : "values");
    let valuesSaved = false;
    try {
      if (withValues) {
        const payload: any = { st_grid: stGrid };
        for (const [, key, text] of numbers) if (text) payload[key] = Number(text);
        if (rhythm) payload.rhythm = rhythm;
        if (axis) payload.axis = axis;
        if (impression.trim()) payload.impression = impression.trim();
        await apiFetch(`/ecg/${id}/structured`, { method: "PATCH", body: payload });
        valuesSaved = true;
      }
      if (sendNote) await sendReview(note, confirmed || isAiText ? "CLINICIAN_CONFIRMED" : "CLINICIAN_EDITED");
      say(
        withValues && !hasValues
          ? "Saved. The confirmed values were removed from this ECG."
          : withNote
            ? "Interpretation saved"
            : "Structured ECG saved & confirmed",
        "success",
      );
      savedAndClose();
    } catch (e: any) {
      if (e?.status === 401) return;
      if (ownNote) setTypedNote(note); // the values may have replaced the saved note, so keep this one here
      const what = valuesSaved
        ? "The values are saved, but your note is not."
        : withValues && ownNote
          ? "The values and note are not saved."
          : withValues
            ? "The values are not saved."
            : "Your note is not saved.";
      say(`${what} ${errorText(e)}`, "error");
    } finally {
      refresh(); // also after a failure: the encounter may have been locked since this screen loaded
      setBusy(null);
    }
  };
  const saveStructured = () => {
    if (hasValues || valuesUnsaved) save(true, false);
    else toast.show("Enter at least the rhythm or a finding before saving.", "info");
  };
  const confirm = () => {
    // An approved study with no text is read as agreement with the AI text when documents are written.
    if (note.trim() || valuesUnsaved) save(valuesUnsaved, true);
    else toast.show("Type your interpretation, or enter values, before you confirm.", "info");
  };

  /**
   * Rejects the AI read, so its text is not stored as the doctor's. Values that were entered are not stored as
   * confirmed, so they stay on the screen.
   */
  const reject = async () => {
    setBusy("note");
    try {
      await sendReview(ownNote && !isAiText ? note : "", "CLINICIAN_REJECTED");
      say(
        valuesUnsaved ? "Marked as rejected. Your changes to the values are not saved." : "Marked as rejected",
        valuesUnsaved ? "info" : "success",
      );
      refresh();
      if (!valuesUnsaved) savedAndClose();
    } catch (e) {
      failed(e);
    } finally {
      setBusy(null);
    }
  };

  if (!data) {
    return (
      <View style={styles.container}>
        <AppHeader title="ECG" onBack={() => backOrHub(router, lock?.encounter_id)} />
        {error ? (
          <LoadError what="this ECG" error={error} onRetry={refetch} retrying={isFetching} />
        ) : (
          <Loading label="Loading ECG…" />
        )}
      </View>
    );
  }

  const ai = data.ai_interpretation || {};
  const consensus = data.consensus || {};
  const q = ai.quality || {};
  // ST/T map: prefer the live clinician grid being edited; else derive from the AI read.
  const comparison = cmp ?? (locked ? data.comparison : null);
  const unsaved = (note && note !== savedNote) || valuesUnsaved;
  // While editing, the note starts from the AI read. In a locked record that would pass for the clinician's own words.
  const shownNote = locked && note === savedNote ? clinicianText : note;
  const liveHasGrid = Object.values(stGrid).some((v) => v && v !== "ISO");
  const mapGrid = liveHasGrid ? stGrid : aiStGrid(ai.ischemia);
  const qtone = q.grade === "GOOD" ? "success" : q.grade === "ACCEPTABLE" ? "info" : "warning";
  const conf = ai.confidence || "LOW";
  const val = (k: string) => {
    const v = ai[k];
    if (v === null || v === undefined || v === "") return "Not assessable";
    if (k === "rate_bpm" && ai.rate_approximate) return `~${v} bpm`;
    return String(v);
  };

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <AppHeader
        title="ECG analysis"
        subtitle={
          person
            ? [patientName(person), person.mrn].filter(Boolean).join(" · ")
            : patient.isFetching
              ? "Loading patient…"
              : "Patient name could not be loaded"
        }
        onBack={() => backOrHub(router, lock?.encounter_id)}
        testID="ecg-header"
        right={<Badge label={q.grade || "—"} tone={qtone as any} />}
      />
      <AskBeforeLeaving when={!!unsaved && content !== stored?.content} text="What you entered is not saved." />
      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 100, gap: spacing.lg }}
        keyboardShouldPersistTaps="handled"
      >
        {locked ? <LockNotice status={lock?.status} encounterId={lock?.encounter_id} /> : null}
        {locked && unsaved ? <UnsavedNotice /> : null}
        {data.encounter_id === null ? (
          <Text style={styles.muted}>This ECG is saved with the patient. It is not part of an encounter.</Text>
        ) : null}
        {rejected ? (
          <View style={styles.disagree} testID="ecg-rejected" accessibilityRole="alert">
            <Icon name="x-circle" size={16} color={colors.error} />
            <Text style={styles.disagreeText}>The AI reading was rejected by the clinician. Do not rely on it.</Text>
          </View>
        ) : null}
        <Image
          source={imageUrl ? { uri: imageUrl } : undefined}
          style={styles.ecgImage}
          contentFit="contain"
          testID="ecg-image"
        />

        <View style={styles.aiBanner} testID="ecg-experimental-banner">
          <Icon name="alert-triangle" size={16} color={colors.warning} />
          <Text style={styles.aiBannerText}>
            Experimental AI draft — confidence {conf}. This is a preliminary image-based read, not a measurement. Verify
            every value against the actual tracing before use.
          </Text>
        </View>

        {consensus.disagreement ? (
          <View style={styles.disagree} testID="ecg-disagreement">
            <Icon name="git-branch" size={16} color={colors.error} />
            <Text style={styles.disagreeText}>
              {consensus.note || "The AI passes disagreed — review the tracing carefully."}
            </Text>
          </View>
        ) : consensus.passes > 1 ? (
          <Text style={styles.consistentNote} testID="ecg-cross-checked">
            AI cross-checked over {consensus.passes} reads.
            {consensus.worded_differently?.length
              ? ` The reads word ${consensus.worded_differently.join(", ")} differently: compare them with the tracing.`
              : ""}
          </Text>
        ) : null}

        {(ai.urgent_flags || []).length ? (
          <View style={styles.urgent} testID="ecg-urgent">
            <Icon name="alert-octagon" size={18} color={colors.error} />
            <View style={{ flex: 1 }}>
              <Text style={styles.urgentTitle}>Potentially important findings</Text>
              {ai.urgent_flags.map((f: string, i: number) => (
                <Text key={i} style={styles.urgentItem}>
                  • {f}
                </Text>
              ))}
            </View>
          </View>
        ) : null}

        <Card>
          <EcgLeadMap
            stGrid={mapGrid}
            title={`ST / T territory (${!liveHasGrid ? "AI read" : leadsUnsaved ? "not saved yet" : "clinician"})`}
          />
        </Card>

        {/* ---------- PRIMARY: clinician-entered structured ECG ---------- */}
        <Card testID="ecg-structured-entry">
          <View style={styles.structHead}>
            <Text style={styles.sectionTitle}>Clinician ECG (confirmed record)</Text>
            {locked ? null : (
              <Pressable onPress={prefillFromAI} testID="ecg-prefill" hitSlop={12} accessibilityRole="button">
                <Text style={styles.prefill}>Prefill from AI</Text>
              </Pressable>
            )}
          </View>
          {locked && cs ? null : (
            <Text style={styles.structHint}>
              {locked
                ? "No clinician values were recorded for this ECG."
                : "Tap to enter what you see on the tracing. This becomes the confirmed interpretation — no AI guessing."}
            </Text>
          )}

          <Text style={styles.fieldLabel}>Rhythm</Text>
          <View style={styles.chipWrap}>
            {RHYTHM_OPTS.map((o) => (
              <Chip
                key={o}
                label={o}
                selected={rhythm === o}
                onPress={() => !fixed && setRhythm(rhythm === o ? "" : o)}
              />
            ))}
          </View>

          <Text style={styles.fieldLabel}>Axis</Text>
          <View style={styles.chipWrap}>
            {AXIS_OPTS.map((o) => (
              <Chip key={o} label={o} selected={axis === o} onPress={() => !fixed && setAxis(axis === o ? "" : o)} />
            ))}
          </View>

          <View style={styles.numRow}>
            <View style={styles.numCell}>
              <Text style={styles.fieldLabel}>Rate</Text>
              <TextInput
                value={rate}
                onChangeText={setRate}
                editable={!fixed}
                testID="ecg-input-rate"
                keyboardType="number-pad"
                placeholder="bpm"
                placeholderTextColor={colors.onSurfaceTertiary}
                style={styles.numInput}
              />
            </View>
            <View style={styles.numCell}>
              <Text style={styles.fieldLabel}>PR</Text>
              <TextInput
                value={pr}
                onChangeText={setPr}
                editable={!fixed}
                testID="ecg-input-pr"
                keyboardType="number-pad"
                placeholder="ms"
                placeholderTextColor={colors.onSurfaceTertiary}
                style={styles.numInput}
              />
            </View>
            <View style={styles.numCell}>
              <Text style={styles.fieldLabel}>QRS</Text>
              <TextInput
                value={qrs}
                onChangeText={setQrs}
                editable={!fixed}
                testID="ecg-input-qrs"
                keyboardType="number-pad"
                placeholder="ms"
                placeholderTextColor={colors.onSurfaceTertiary}
                style={styles.numInput}
              />
            </View>
            <View style={styles.numCell}>
              <Text style={styles.fieldLabel}>QTc</Text>
              <TextInput
                value={qtc}
                onChangeText={setQtc}
                editable={!fixed}
                testID="ecg-input-qtc"
                keyboardType="number-pad"
                placeholder="ms"
                placeholderTextColor={colors.onSurfaceTertiary}
                style={styles.numInput}
              />
            </View>
          </View>

          <Text style={styles.fieldLabel}>ST / T per lead{locked ? "" : " (tap to cycle)"}</Text>
          <View style={styles.grid}>
            {LEADS.map((lead) => {
              const st = stGrid[lead] || "ISO";
              const tone =
                st === "STE"
                  ? colors.error
                  : st === "STD"
                    ? colors.warning
                    : st === "TINV"
                      ? colors.info
                      : colors.surfaceSecondary;
              const on = st !== "ISO";
              return (
                <Pressable
                  key={lead}
                  onPress={() => cycleLead(lead)}
                  disabled={fixed}
                  testID={`ecg-lead-${lead}`}
                  style={[
                    styles.leadCell,
                    { backgroundColor: on ? tone : colors.surfaceSecondary, borderColor: on ? tone : colors.border },
                  ]}
                >
                  <Text style={[styles.leadName, on ? { color: colors.onError } : null]}>{lead}</Text>
                  <Text style={[styles.leadState, on ? { color: colors.onError } : null]}>
                    {ST_STATES.find((s) => s.key === st)?.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.fieldLabel}>Impression (optional)</Text>
          <TextInput
            value={impression}
            onChangeText={setImpression}
            editable={!fixed}
            testID="ecg-input-impression"
            placeholder="e.g. Acute inferior STEMI"
            placeholderTextColor={colors.onSurfaceTertiary}
            style={styles.impression}
            multiline
          />

          {locked ? null : (
            <Button
              title="Save confirmed ECG"
              onPress={saveStructured}
              loading={busy === "values"}
              disabled={!!busy}
              testID="ecg-save-structured"
            />
          )}
        </Card>

        <Text style={styles.secondLook}>AI SECOND LOOK · EXPERIMENTAL — VERIFY AGAINST THE TRACING</Text>

        <Card>
          <Text style={styles.rapidLabel}>RAPID READ</Text>
          <Text style={styles.rapid}>{ai.rapid_read || "—"}</Text>
        </Card>

        <View style={styles.measGrid}>
          {MEASUREMENTS.map(([label, k]) => (
            <View key={k} style={styles.measCell}>
              <Text style={styles.measLabel}>{label}</Text>
              <Text style={styles.measValue}>{val(k)}</Text>
            </View>
          ))}
        </View>

        <Card>
          <Text style={styles.sectionTitle}>Systematic findings</Text>
          {NARRATIVE.map(([label, k]) => (
            <View key={k} style={styles.narrRow}>
              <Text style={styles.narrLabel}>{label}</Text>
              <Text style={styles.narrValue}>{val(k)}</Text>
            </View>
          ))}
        </Card>

        {ai.ischemia ? (
          <Card testID="ecg-ischemia">
            <Text style={styles.sectionTitle}>Ischemia / ST–T sweep</Text>
            {ai.ischemia.assessable === false ? (
              <Text style={styles.muted}>ST segments not reliably assessable from this image.</Text>
            ) : (
              <>
                {ai.ischemia.summary ? (
                  <Text style={[styles.rapid, { marginBottom: spacing.sm }]}>{ai.ischemia.summary}</Text>
                ) : null}
                <View style={styles.narrRow}>
                  <Text style={styles.narrLabel}>Territory</Text>
                  <Text style={styles.narrValue}>{ai.ischemia.territory || "None identified"}</Text>
                </View>
                {(ai.ischemia.st_elevation_leads || []).length ? (
                  <View style={styles.narrRow}>
                    <Text style={[styles.narrLabel, { color: colors.error }]}>ST elevation</Text>
                    <Text style={[styles.narrValue, { color: colors.error }]}>
                      {ai.ischemia.st_elevation_leads.join(", ")}
                    </Text>
                  </View>
                ) : null}
                {(ai.ischemia.st_depression_leads || []).length ? (
                  <View style={styles.narrRow}>
                    <Text style={styles.narrLabel}>ST depression</Text>
                    <Text style={styles.narrValue}>{ai.ischemia.st_depression_leads.join(", ")}</Text>
                  </View>
                ) : null}
                {(ai.ischemia.t_inversion_leads || []).length ? (
                  <View style={styles.narrRow}>
                    <Text style={styles.narrLabel}>T inversion</Text>
                    <Text style={styles.narrValue}>{ai.ischemia.t_inversion_leads.join(", ")}</Text>
                  </View>
                ) : null}
                {ai.ischemia.reciprocal_changes ? (
                  <View style={styles.narrRow}>
                    <Text style={styles.narrLabel}>Reciprocal</Text>
                    <Text style={styles.narrValue}>{ai.ischemia.reciprocal_changes}</Text>
                  </View>
                ) : null}
              </>
            )}
          </Card>
        ) : null}

        {(ai.reasoning || []).length ? (
          <Card>
            <Text style={styles.sectionTitle}>Why this interpretation?</Text>
            {ai.reasoning.map((r: string, i: number) => (
              <Text key={i} style={styles.bullet}>
                • {r}
              </Text>
            ))}
          </Card>
        ) : null}

        {(ai.differentials || []).length ? (
          <Card>
            <Text style={styles.sectionTitle}>Differentials to consider</Text>
            {ai.differentials.map((r: string, i: number) => (
              <Text key={i} style={styles.bullet}>
                • {r}
              </Text>
            ))}
          </Card>
        ) : null}

        {(ai.limitations || []).length ? (
          <Card>
            <Text style={styles.sectionTitle}>Limitations</Text>
            {ai.limitations.map((r: string, i: number) => (
              <Text key={i} style={styles.bullet}>
                • {r}
              </Text>
            ))}
          </Card>
        ) : null}

        {(data.suggested_history || []).length ? (
          <Card testID="ecg-suggested-history">
            <Text style={styles.sectionTitle}>Suggested history to document</Text>
            {data.suggested_history.map((s: any, i: number) => (
              <View key={i} style={{ marginBottom: spacing.sm }}>
                <Text style={styles.suggestFinding}>{s.finding}</Text>
                {s.ask.map((a: string, j: number) => (
                  <Text key={j} style={styles.bullet}>
                    • {a}
                  </Text>
                ))}
              </View>
            ))}
          </Card>
        ) : null}

        <Card>
          <View style={styles.compareHead}>
            <Text style={styles.sectionTitle}>Serial comparison</Text>
            {locked ? null : (
              <Button
                title={cmpBusy ? "Comparing…" : "Compare with previous"}
                variant="secondary"
                onPress={compare}
                loading={cmpBusy}
                testID="ecg-compare"
              />
            )}
          </View>
          {comparison && comparison.available === false ? (
            <Text style={styles.bullet}>No previous ECG on record for this patient.</Text>
          ) : comparison && comparison.available ? (
            <View>
              {comparison.summary ? <Text style={styles.rapid}>{comparison.summary}</Text> : null}
              {(comparison.changes || []).map((c: any, i: number) => (
                <View key={i} style={styles.narrRow}>
                  <Text style={styles.narrLabel}>{c.parameter}</Text>
                  <Text style={styles.narrValue}>
                    {c.status}
                    {c.detail ? ` — ${c.detail}` : ""}
                  </Text>
                </View>
              ))}
            </View>
          ) : (
            <Text style={styles.muted}>
              {locked
                ? "No comparison was saved with this ECG."
                : "Compare this ECG against the patient's most recent prior ECG."}
            </Text>
          )}
        </Card>

        <View style={{ gap: spacing.sm }}>
          <Text style={styles.sectionTitle}>Clinician interpretation</Text>
          <TextInput
            value={shownNote}
            onChangeText={setTypedNote}
            editable={!fixed}
            multiline
            style={styles.noteInput}
            placeholder={
              locked ? "No clinician interpretation was recorded." : "Confirm or correct the interpretation…"
            }
            placeholderTextColor={colors.muted}
            textAlignVertical="top"
            testID="ecg-clinician-note"
          />
        </View>
      </ScrollView>

      {locked ? null : (
        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
          <Button
            title="Reject"
            variant="secondary"
            onPress={reject}
            disabled={!!busy}
            style={{ flex: 1 }}
            testID="ecg-reject"
          />
          <Button
            title="Confirm"
            icon="check"
            onPress={confirm}
            loading={busy === "note"}
            disabled={!!busy}
            style={{ flex: 1 }}
            testID="ecg-confirm"
          />
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  ecgImage: { width: "100%", height: 220, borderRadius: radius.lg, backgroundColor: colors.surfaceTertiary },
  aiBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.warningSoft,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  aiBannerText: { color: colors.warning, fontSize: fs.base, fontWeight: "600", flex: 1 },
  urgent: {
    flexDirection: "row",
    gap: spacing.sm,
    backgroundColor: colors.errorSoft,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  urgentTitle: { color: colors.error, fontSize: fs.base, fontWeight: "800", marginBottom: 2 },
  urgentItem: { color: colors.error, fontSize: fs.base, lineHeight: 20 },
  rapidLabel: {
    color: colors.brandPrimary,
    fontSize: fs.sm,
    fontWeight: "800",
    letterSpacing: 0.6,
    marginBottom: spacing.xs,
  },
  rapid: { color: colors.onSurface, fontSize: fs.lg, lineHeight: 24 },
  measGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  measCell: {
    width: "23%",
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.sm,
  },
  measLabel: { color: colors.muted, fontSize: fs.sm },
  measValue: { color: colors.onSurface, fontSize: fs.base, fontWeight: "700", marginTop: 2 },
  sectionTitle: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700", marginBottom: spacing.sm },
  narrRow: { flexDirection: "row", justifyContent: "space-between", gap: spacing.md, paddingVertical: 5 },
  narrLabel: { color: colors.muted, fontSize: fs.base, flex: 1 },
  narrValue: { color: colors.onSurface, fontSize: fs.base, fontWeight: "600", flex: 1.6, textAlign: "right" },
  bullet: { color: colors.onSurfaceSecondary, fontSize: fs.base, lineHeight: 22 },
  suggestFinding: { color: colors.onSurface, fontSize: fs.base, fontWeight: "700", marginBottom: 2 },
  compareHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    marginBottom: spacing.sm,
  },
  muted: { color: colors.muted, fontSize: fs.base },
  noteInput: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    padding: spacing.md,
    minHeight: 100,
    color: colors.onSurface,
    fontSize: fs.lg,
    lineHeight: 24,
  },
  footer: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    backgroundColor: colors.bar,
  },
  disagree: {
    flexDirection: "row",
    gap: spacing.sm,
    alignItems: "flex-start",
    backgroundColor: colors.errorSoft,
    borderWidth: 1,
    borderColor: colors.error,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  disagreeText: { flex: 1, color: colors.error, fontSize: fs.sm, lineHeight: 19, fontWeight: "600" },
  consistentNote: { color: colors.muted, fontSize: fs.sm, marginTop: -spacing.sm },
  structHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 2 },
  prefill: { color: colors.brandPrimary, fontSize: fs.base, fontWeight: "700" },
  structHint: { color: colors.muted, fontSize: fs.sm, lineHeight: 18, marginBottom: spacing.md },
  fieldLabel: {
    color: colors.onSurfaceSecondary,
    fontSize: fs.sm,
    fontWeight: "700",
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  numRow: { flexDirection: "row", gap: spacing.sm },
  numCell: { flex: 1 },
  numInput: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    minHeight: 44,
    color: colors.onSurface,
    fontSize: fs.base,
    textAlign: "center",
  },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  leadCell: {
    width: "23%",
    flexGrow: 1,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingVertical: spacing.sm,
    alignItems: "center",
  },
  leadName: { color: colors.onSurface, fontSize: fs.base, fontWeight: "800" },
  leadState: { color: colors.muted, fontSize: fs.sm, marginTop: 1 },
  impression: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    padding: spacing.md,
    minHeight: 56,
    color: colors.onSurface,
    fontSize: fs.base,
    marginBottom: spacing.md,
  },
  secondLook: {
    color: colors.muted,
    fontSize: fs.sm,
    fontWeight: "800",
    letterSpacing: 0.5,
    textAlign: "center",
    marginTop: spacing.sm,
  },
}));
