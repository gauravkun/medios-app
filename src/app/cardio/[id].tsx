import { useCallback, useEffect, useRef, useState } from "react";
import { View, Text, Pressable, ActivityIndicator, Platform, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import { uploadAsync, FileSystemUploadType } from "expo-file-system/legacy";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch, getToken, BASE } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { AppHeader, Button, Card, Loading, Badge } from "@/components/ui";
import { SchemaForm } from "@/features/history/Questionnaire";
import { useToast } from "@/components/toast";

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

export default function CardioScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();

  const { data, isLoading } = useQuery({ queryKey: ["encounter", id], queryFn: () => apiFetch(`/encounters/${id}`) });
  const { data: presentations } = useQuery({
    queryKey: ["cardio-presentations"],
    queryFn: () => apiFetch("/cardio/presentations"),
  });

  const [presentation, setPresentation] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [ecgBusy, setEcgBusy] = useState(false);
  const [genBusy, setGenBusy] = useState(false);
  const hydrated = useRef(false);
  const timer = useRef<any>(null);
  const latest = useRef<any>({});

  useEffect(() => {
    if (data && !hydrated.current) {
      const c = data.encounter.cardio || {};
      setPresentation(c.presentation || null);
      setAnswers(c.answers || {});
      latest.current = { cardio: { presentation: c.presentation || null, answers: c.answers || {} } };
      hydrated.current = true;
    }
  }, [data]);

  const patient = data?.patient;
  const { data: schema } = useQuery({
    queryKey: ["cardio-schema", presentation],
    queryFn: () => apiFetch(`/cardio/schema/${presentation}`),
    enabled: !!presentation,
  });
  const { data: ecgs } = useQuery({
    queryKey: ["ecg", patient?.id],
    queryFn: () => apiFetch(`/ecg?patient_id=${patient.id}`),
    enabled: !!patient?.id,
  });

  const save = useCallback(() => {
    setSaveState("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        await apiFetch(`/encounters/${id}`, { method: "PATCH", body: latest.current });
        setSaveState("saved");
      } catch {
        setSaveState("idle");
      }
    }, 600);
  }, [id]);

  const choosePresentation = (pid: string) => {
    setPresentation(pid);
    latest.current.cardio = { presentation: pid, answers };
    save();
  };
  const updateAnswers = (v: Record<string, any>) => {
    setAnswers(v);
    latest.current.cardio = { presentation, answers: v };
    save();
  };

  const analyzeEcg = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.7 });
    if (res.canceled || !res.assets[0]) return;
    const a = res.assets[0];
    setEcgBusy(true);
    try {
      const token = getToken();
      let attachment: any;
      const url = `${BASE}/upload?patient_id=${patient.id}&encounter_id=${id}`;
      if (Platform.OS === "web") {
        const blob = await (await fetch(a.uri)).blob();
        const form = new FormData();
        form.append("file", blob, a.fileName || "ecg.jpg");
        const r = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
        if (!r.ok) throw new Error();
        attachment = await r.json();
      } else {
        const r = await uploadAsync(url, a.uri, {
          httpMethod: "POST",
          uploadType: FileSystemUploadType.MULTIPART,
          fieldName: "file",
          mimeType: a.mimeType || "image/jpeg",
          headers: { Authorization: `Bearer ${token}` },
        });
        if (r.status !== 200) throw new Error();
        attachment = JSON.parse(r.body);
      }
      const study = await apiFetch<any>("/ecg/analyze", {
        method: "POST",
        body: { attachment_id: attachment.id, encounter_id: id, patient_id: patient.id },
      });
      qc.invalidateQueries({ queryKey: ["ecg", patient.id] });
      router.push(`/ecg/${study.id}`);
    } catch {
      toast.show("ECG analysis failed. Try a clearer image.", "error");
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
      await apiFetch(`/encounters/${id}`, { method: "PATCH", body: latest.current });
      const doc = await apiFetch<any>("/documents/generate", {
        method: "POST",
        body: { encounter_id: id, doc_type: "cardiovascular_history" },
      });
      qc.invalidateQueries({ queryKey: ["documents"] });
      router.push(`/document/${doc.id}`);
    } catch (e: any) {
      toast.show([400, 402, 429].includes(e?.status) ? e.message : "Generation failed.", "error");
    } finally {
      setGenBusy(false);
    }
  };

  if (isLoading || !data) {
    return (
      <View style={styles.container}>
        <AppHeader title="Cardiovascular" onBack={() => router.back()} />
        <Loading />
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
        onBack={() => router.back()}
        testID="cardio-header"
        right={
          <View style={styles.saveBadge}>
            {saveState === "saving" ? (
              <ActivityIndicator size="small" color={colors.muted} />
            ) : saveState === "saved" ? (
              <Icon name="check" size={14} color={colors.success} />
            ) : null}
          </View>
        }
      />

      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 120, gap: spacing.lg }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.q}>What is the main presentation?</Text>
        <View style={styles.grid}>
          {(presentations || []).map((p: any) => {
            const sel = presentation === p.id;
            return (
              <Pressable
                key={p.id}
                testID={`cardio-present-${p.id}`}
                onPress={() => choosePresentation(p.id)}
                style={[styles.presentCard, sel && styles.presentSel]}
              >
                <Icon name={p.icon} size={22} color={sel ? colors.onBrandPrimary : colors.brandPrimary} />
                <Text style={[styles.presentLabel, sel && { color: colors.onBrandPrimary }]}>{p.display_name}</Text>
              </Pressable>
            );
          })}
        </View>

        {flags.length ? (
          <View style={styles.flagBanner} testID="cardio-red-flags">
            <Icon name="alert-triangle" size={16} color={colors.error} />
            <Text style={styles.flagText}>Documented red flags: {flags.join(" · ")}. Clinician review required.</Text>
          </View>
        ) : null}

        {presentation && schema ? (
          <View style={{ gap: spacing.lg }}>
            <SchemaForm schema={schema} value={answers} onChange={updateAnswers} />
          </View>
        ) : null}

        {/* ECG */}
        <View style={{ gap: spacing.md }}>
          <Text style={styles.q}>ECG</Text>
          <Button
            title={ecgBusy ? "Analyzing ECG…" : "Analyze ECG"}
            icon="upload"
            variant="secondary"
            onPress={analyzeEcg}
            loading={ecgBusy}
            testID="cardio-analyze-ecg"
          />
          {(ecgs || []).length >= 2 ? (
            <Button
              title="Compare ECGs over time"
              icon="trending-up"
              variant="ghost"
              onPress={() => router.push(`/ecg/timeline/${patient.id}`)}
              testID="cardio-ecg-timeline"
            />
          ) : null}
          {(ecgs || []).map((s: any) => {
            const ai = s.ai_interpretation || {};
            const urgent = (ai.urgent_flags || []).length > 0;
            return (
              <Card key={s.id} onPress={() => router.push(`/ecg/${s.id}`)} testID={`ecg-item-${s.id}`}>
                <View style={styles.ecgRow}>
                  <View style={[styles.ecgIcon, urgent && { backgroundColor: "#FEE2E2" }]}>
                    <Icon name="activity" size={18} color={urgent ? colors.error : colors.brandPrimary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.ecgRead} numberOfLines={2}>
                      {ai.rapid_read || "ECG analysis"}
                    </Text>
                    <Text style={styles.muted}>{(s.created_at || "").slice(0, 16).replace("T", " ")}</Text>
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
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  saveBadge: { flexDirection: "row", alignItems: "center", minWidth: 20 },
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
    backgroundColor: "#FEE2E2",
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
    backgroundColor: colors.surface,
  },
}));
