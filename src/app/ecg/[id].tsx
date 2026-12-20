import { useEffect, useState } from "react";
import { View, Text, ScrollView, TextInput, Platform, KeyboardAvoidingView, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch, fileLink } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { AppHeader, Button, Card, Loading, Badge, Chip } from "@/components/ui";
import { EcgLeadMap } from "@/features/ecg/EcgLeadMap";
import { useToast } from "@/components/toast";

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
  const qc = useQueryClient();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();

  const { data, isLoading } = useQuery({ queryKey: ["ecg-study", id], queryFn: () => apiFetch(`/ecg/${id}`) });
  const attachmentId: string | undefined = data?.attachment_id;
  // Signed links expire after ~120 s; refresh well before that so a re-render never loads a dead link.
  const { data: imageUrl } = useQuery({
    queryKey: ["file-link", attachmentId],
    queryFn: () => fileLink(attachmentId!),
    enabled: !!attachmentId,
    staleTime: 60_000,
  });
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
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
  const [savingStruct, setSavingStruct] = useState(false);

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
    if (ai.rhythm) {
      const r = String(ai.rhythm).toLowerCase();
      let mapped = "Other";
      if (r.includes("fibrillation") || r.includes("afib") || r.includes("a-fib")) mapped = "Atrial fibrillation";
      else if (r.includes("flutter")) mapped = "Atrial flutter";
      else if (r.includes("paced") || r.includes("pacemaker")) mapped = "Paced";
      else if (r.includes("junctional")) mapped = "Junctional";
      else if (r.includes("block")) mapped = "AV block";
      else if (
        r.includes("ventricular tachy") ||
        /\bvt\b/.test(r) ||
        r.includes("wide-complex tach") ||
        r.includes("wide complex tach")
      )
        mapped = "VT";
      else if (r.includes("svt") || r.includes("avnrt") || r.includes("avrt") || r.includes("supraventricular"))
        mapped = "SVT";
      else if (r.includes("sinus")) {
        mapped = r.includes("brady") ? "Sinus brady" : r.includes("tachy") ? "Sinus tachy" : "Sinus rhythm";
      }
      setRhythm(mapped);
    }
    if (ai.axis) {
      const a = String(ai.axis).toLowerCase();
      setAxis(
        a.includes("left")
          ? "Left axis"
          : a.includes("right")
            ? "Right axis"
            : a.includes("extreme")
              ? "Extreme"
              : a.includes("normal")
                ? "Normal"
                : "",
      );
    }
    if (ai.pr_ms != null) setPr(String(ai.pr_ms));
    if (ai.qrs_ms != null) setQrs(String(ai.qrs_ms));
    if (ai.qtc_ms != null) setQtc(String(ai.qtc_ms));
    const isch = ai.ischemia || {};
    const g: Record<string, string> = {};
    (isch.st_elevation_leads || []).forEach((l: string) => {
      g[l] = "STE";
    });
    (isch.st_depression_leads || []).forEach((l: string) => {
      if (!g[l]) g[l] = "STD";
    });
    (isch.t_inversion_leads || []).forEach((l: string) => {
      if (!g[l]) g[l] = "TINV";
    });
    setStGrid(g);
    toast.show("Prefilled from AI read — verify against the tracing", "info");
  };

  const saveStructured = async () => {
    const hasGrid = Object.values(stGrid).some((v) => v && v !== "ISO");
    if (!rhythm && !rate && !axis && !pr && !qrs && !qtc && !impression && !hasGrid) {
      toast.show("Enter at least the rhythm or a finding before saving.", "info");
      return;
    }
    setSavingStruct(true);
    try {
      const payload: any = { st_grid: stGrid };
      if (rate) payload.rate_bpm = Number(rate);
      if (rhythm) payload.rhythm = rhythm;
      if (axis) payload.axis = axis;
      if (pr) payload.pr_ms = Number(pr);
      if (qrs) payload.qrs_ms = Number(qrs);
      if (qtc) payload.qtc_ms = Number(qtc);
      if (impression) payload.impression = impression;
      await apiFetch(`/ecg/${id}/structured`, { method: "PATCH", body: payload });
      qc.invalidateQueries({ queryKey: ["ecg-study", id] });
      qc.invalidateQueries({ queryKey: ["ecg", data?.patient_id] });
      toast.show("Structured ECG saved & confirmed", "success");
      router.back();
    } catch {
      toast.show("Couldn't save structured ECG.", "error");
    } finally {
      setSavingStruct(false);
    }
  };

  const compare = async () => {
    setCmpBusy(true);
    try {
      const r = await apiFetch<any>(`/ecg/${id}/compare`, { method: "POST" });
      setCmp(r);
      if (!r.available) toast.show("No previous ECG to compare.", "info");
    } catch {
      toast.show("Comparison failed.", "error");
    } finally {
      setCmpBusy(false);
    }
  };

  useEffect(() => {
    if (data) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sync editable draft from server data
      setNote(data.clinician_interpretation || data.ai_interpretation?.rapid_read || "");
      const cs = data.clinician_structured;
      if (cs) {
        if (cs.rate_bpm != null) setRate(String(cs.rate_bpm));
        setRhythm(cs.rhythm || "");
        setAxis(cs.axis || "");
        if (cs.pr_ms != null) setPr(String(cs.pr_ms));
        if (cs.qrs_ms != null) setQrs(String(cs.qrs_ms));
        if (cs.qtc_ms != null) setQtc(String(cs.qtc_ms));
        setStGrid(cs.st_grid || {});
        setImpression(cs.impression || "");
      }
    }
  }, [data]);

  const review = async (status: string) => {
    setBusy(true);
    try {
      await apiFetch(`/ecg/${id}/review`, {
        method: "PATCH",
        body: { clinician_interpretation: note, review_status: status },
      });
      qc.invalidateQueries({ queryKey: ["ecg-study", id] });
      qc.invalidateQueries({ queryKey: ["ecg", data?.patient_id] });
      toast.show(status === "CLINICIAN_REJECTED" ? "Marked as rejected" : "Interpretation saved", "success");
      router.back();
    } catch {
      toast.show("Couldn't save review.", "error");
    } finally {
      setBusy(false);
    }
  };

  if (isLoading || !data) {
    return (
      <View style={styles.container}>
        <AppHeader title="ECG" onBack={() => router.back()} />
        <Loading label="Loading ECG…" />
      </View>
    );
  }

  const ai = data.ai_interpretation || {};
  const consensus = data.consensus || {};
  const q = ai.quality || {};
  // ST/T map: prefer the live clinician grid being edited; else derive from the AI read.
  const aiIsch = ai.ischemia || {};
  const aiGrid: Record<string, string> = {};
  (aiIsch.st_elevation_leads || []).forEach((l: string) => {
    aiGrid[l] = "STE";
  });
  (aiIsch.st_depression_leads || []).forEach((l: string) => {
    if (!aiGrid[l]) aiGrid[l] = "STD";
  });
  (aiIsch.t_inversion_leads || []).forEach((l: string) => {
    if (!aiGrid[l]) aiGrid[l] = "TINV";
  });
  const liveHasGrid = Object.values(stGrid).some((v) => v && v !== "ISO");
  const mapGrid = liveHasGrid ? stGrid : aiGrid;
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
        onBack={() => router.back()}
        testID="ecg-header"
        right={<Badge label={q.grade || "—"} tone={qtone as any} />}
      />
      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 100, gap: spacing.lg }}
        keyboardShouldPersistTaps="handled"
      >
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
          <Text style={styles.consistentNote}>AI cross-checked over {consensus.passes} reads.</Text>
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
            title={liveHasGrid ? "ST / T territory (clinician)" : "ST / T territory (AI read)"}
          />
        </Card>

        {/* ---------- PRIMARY: clinician-entered structured ECG ---------- */}
        <Card testID="ecg-structured-entry">
          <View style={styles.structHead}>
            <Text style={styles.sectionTitle}>Clinician ECG (confirmed record)</Text>
            <Pressable onPress={prefillFromAI} testID="ecg-prefill" hitSlop={12}>
              <Text style={styles.prefill}>Prefill from AI</Text>
            </Pressable>
          </View>
          <Text style={styles.structHint}>
            Tap to enter what you see on the tracing. This becomes the confirmed interpretation — no AI guessing.
          </Text>

          <Text style={styles.fieldLabel}>Rhythm</Text>
          <View style={styles.chipWrap}>
            {RHYTHM_OPTS.map((o) => (
              <Chip key={o} label={o} selected={rhythm === o} onPress={() => setRhythm(rhythm === o ? "" : o)} />
            ))}
          </View>

          <Text style={styles.fieldLabel}>Axis</Text>
          <View style={styles.chipWrap}>
            {AXIS_OPTS.map((o) => (
              <Chip key={o} label={o} selected={axis === o} onPress={() => setAxis(axis === o ? "" : o)} />
            ))}
          </View>

          <View style={styles.numRow}>
            <View style={styles.numCell}>
              <Text style={styles.fieldLabel}>Rate</Text>
              <TextInput
                value={rate}
                onChangeText={setRate}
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
                testID="ecg-input-qtc"
                keyboardType="number-pad"
                placeholder="ms"
                placeholderTextColor={colors.onSurfaceTertiary}
                style={styles.numInput}
              />
            </View>
          </View>

          <Text style={styles.fieldLabel}>ST / T per lead (tap to cycle)</Text>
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
                  testID={`ecg-lead-${lead}`}
                  style={[
                    styles.leadCell,
                    { backgroundColor: on ? tone : colors.surfaceSecondary, borderColor: on ? tone : colors.border },
                  ]}
                >
                  <Text style={[styles.leadName, on ? { color: colors.onBrandPrimary } : null]}>{lead}</Text>
                  <Text style={[styles.leadState, on ? { color: colors.onBrandPrimary } : null]}>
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
            testID="ecg-input-impression"
            placeholder="e.g. Acute inferior STEMI"
            placeholderTextColor={colors.onSurfaceTertiary}
            style={styles.impression}
            multiline
          />

          <Button
            title="Save confirmed ECG"
            onPress={saveStructured}
            loading={savingStruct}
            testID="ecg-save-structured"
          />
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
            <Button
              title={cmpBusy ? "Comparing…" : "Compare with previous"}
              variant="secondary"
              onPress={compare}
              loading={cmpBusy}
              testID="ecg-compare"
            />
          </View>
          {cmp && cmp.available === false ? (
            <Text style={styles.bullet}>No previous ECG on record for this patient.</Text>
          ) : cmp && cmp.available ? (
            <View>
              {cmp.summary ? <Text style={styles.rapid}>{cmp.summary}</Text> : null}
              {(cmp.changes || []).map((c: any, i: number) => (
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
            <Text style={styles.muted}>Compare this ECG against the patient&apos;s most recent prior ECG.</Text>
          )}
        </Card>

        <View style={{ gap: spacing.sm }}>
          <Text style={styles.sectionTitle}>Clinician interpretation</Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            multiline
            style={styles.noteInput}
            placeholder="Confirm or correct the interpretation…"
            placeholderTextColor={colors.muted}
            textAlignVertical="top"
            testID="ecg-clinician-note"
          />
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Button
          title="Reject"
          variant="secondary"
          onPress={() => review("CLINICIAN_REJECTED")}
          disabled={busy}
          style={{ flex: 1 }}
          testID="ecg-reject"
        />
        <Button
          title="Confirm"
          icon="check"
          onPress={() =>
            review(note.trim() === (ai.rapid_read || "").trim() ? "CLINICIAN_CONFIRMED" : "CLINICIAN_EDITED")
          }
          loading={busy}
          style={{ flex: 1 }}
          testID="ecg-confirm"
        />
      </View>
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
    backgroundColor: "#FEF3C7",
    borderRadius: radius.md,
    padding: spacing.md,
  },
  aiBannerText: { color: colors.warning, fontSize: fs.base, fontWeight: "600", flex: 1 },
  urgent: {
    flexDirection: "row",
    gap: spacing.sm,
    backgroundColor: "#FEE2E2",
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
    borderColor: colors.border,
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
    backgroundColor: colors.surface,
  },
  disagree: {
    flexDirection: "row",
    gap: spacing.sm,
    alignItems: "flex-start",
    backgroundColor: "#FEF2F2",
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
    borderColor: colors.border,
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
    borderColor: colors.border,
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
