import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, Text, Pressable, ActivityIndicator, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import BottomSheet, { BottomSheetScrollView, BottomSheetBackdrop } from "@gorhom/bottom-sheet";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch, type ApiBody } from "@/lib/api";
import type { UploadFile } from "@/lib/upload";
import { Icon } from "@/components/Icon";
import { AppHeader, Button, Card, Chip, Field, Loading, IconButton, EmptyState, Badge } from "@/components/ui";
import { makeDocument } from "@/features/encounters/documents";
import { errorText, mayBeStored } from "@/features/encounters/format";
import { SchemaForm } from "@/features/history/Questionnaire";
import { useReadPrescription } from "@/features/prescription/api";
import { Tick } from "@/features/prescription/controls";
import { readWarnings } from "@/features/prescription/medicine";
import type { ReadMedicine } from "@/features/prescription/types";
import { useToast } from "@/components/toast";

const RECENT = ["Fever", "Cough", "Abdominal pain", "Chest pain", "Headache", "Vomiting", "Breathlessness"];

/** A medicine in the sheet: read by AI, or typed by the doctor. Everything that is saved has a field here. */
type SheetMedicine = ReadMedicine & { id?: string; source?: string; _include: boolean };

const MED_FIELDS = [
  ["generic_name", "Generic name"],
  ["brand_name", "Brand name"],
  ["strength", "Strength"],
  ["frequency", "Frequency"],
  ["duration", "Duration"],
  ["route", "Route"],
  ["indication", "What it is for"],
] as const;

function summarize(inst: any): string[] {
  const a = inst.answers || {};
  const bits: string[] = [];
  const dur = a.duration;
  if (dur && dur.value) bits.push(`${dur.value} ${dur.unit}`);
  if (a.site) bits.push(a.site);
  if (Array.isArray(a.character) && a.character.length) bits.push(a.character.join(", "));
  if (a.grade) bits.push(a.grade);
  if (typeof a.severity === "number") bits.push(`Severity ${a.severity}/10`);
  if (a.type) bits.push(a.type);
  return bits;
}

export default function EncounterScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();

  const { data, isLoading } = useQuery({ queryKey: ["encounter", id], queryFn: () => apiFetch(`/encounters/${id}`) });
  const { data: complaintLib } = useQuery({ queryKey: ["complaints"], queryFn: () => apiFetch("/complaints") });
  const { data: favs } = useQuery({
    queryKey: ["complaint-favs"],
    queryFn: () => apiFetch<{ complaint_ids: string[] }>("/complaints/favourites"),
  });
  const favIds: string[] = favs?.complaint_ids || [];
  const toggleFav = async (complaintId: string) => {
    try {
      await apiFetch("/complaints/favourites", {
        method: "POST",
        body: { complaint_id: complaintId } satisfies ApiBody<"FavouriteBody">,
      });
      qc.invalidateQueries({ queryKey: ["complaint-favs"] });
    } catch {
      toast.show("Couldn't update favourites.", "error");
    }
  };
  const { data: formSchemas } = useQuery({ queryKey: ["form-schemas"], queryFn: () => apiFetch("/form-schemas") });

  const [complaints, setComplaints] = useState<any[]>([]);
  const [vitals, setVitals] = useState<Record<string, string>>({});
  const [history, setHistory] = useState<Record<string, any>>({});
  const [examination, setExamination] = useState<Record<string, any>>({});
  const [specialty, setSpecialty] = useState<Record<string, any>>({});
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [generating, setGenerating] = useState<string | null>(null);
  const [pickerSearch, setPickerSearch] = useState("");
  const [editing, setEditing] = useState<any | null>(null);
  const [formSheet, setFormSheet] = useState<{ key: string; title: string; schema: any } | null>(null);
  const [extractedMeds, setExtractedMeds] = useState<SheetMedicine[]>([]);
  const hydrated = useRef(false);
  const saveTimer = useRef<any>(null);
  const latest = useRef<any>({});

  const pickerRef = useRef<BottomSheet>(null);
  const questRef = useRef<BottomSheet>(null);
  const medsRef = useRef<BottomSheet>(null);
  const formRef = useRef<BottomSheet>(null);

  useEffect(() => {
    if (data && !hydrated.current) {
      const e = data.encounter;
      setComplaints(e.complaints || []);
      setVitals(e.vitals || {});
      setHistory(e.history || {});
      setExamination(e.examination || {});
      setSpecialty(e.specialty || {});
      latest.current = {
        complaints: e.complaints || [],
        vitals: e.vitals || {},
        history: e.history || {},
        examination: e.examination || {},
        specialty: e.specialty || {},
      };
      hydrated.current = true;
    }
  }, [data]);

  const patient = data?.patient;
  const read = useReadPrescription(id, patient?.id);

  const { data: patientBundle } = useQuery({
    queryKey: ["patient", patient?.id],
    queryFn: () => apiFetch(`/patients/${patient.id}`),
    enabled: !!patient?.id,
  });
  const meds = patientBundle?.medications || [];

  const scheduleSave = useCallback(() => {
    setSaveState("saving");
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      try {
        await apiFetch(`/encounters/${id}`, { method: "PATCH", body: latest.current });
        setSaveState("saved");
      } catch {
        setSaveState("idle");
      }
    }, 700);
  }, [id]);

  const updateComplaints = (next: any[]) => {
    setComplaints(next);
    latest.current.complaints = next;
    scheduleSave();
  };
  const updateVitals = (next: Record<string, string>) => {
    setVitals(next);
    latest.current.vitals = next;
    scheduleSave();
  };
  const updateForm = (key: string, val: Record<string, any>) => {
    if (key === "history") setHistory(val);
    else if (key === "examination") setExamination(val);
    else setSpecialty(val);
    latest.current[key] = val;
    scheduleSave();
  };
  const formValue = (key: string) => (key === "history" ? history : key === "examination" ? examination : specialty);

  const grouped = useMemo(() => {
    const lib = complaintLib || [];
    const filtered = pickerSearch
      ? lib.filter((c: any) => c.display_name.toLowerCase().includes(pickerSearch.toLowerCase()))
      : lib;
    const byCat: Record<string, any[]> = {};
    filtered.forEach((c: any) => {
      (byCat[c.category] = byCat[c.category] || []).push(c);
    });
    return byCat;
  }, [complaintLib, pickerSearch]);

  const addComplaint = (c: any) => {
    const inst = {
      // eslint-disable-next-line react-hooks/purity -- runs in an event handler, not during render
      instance_id: `${c.id}-${Date.now()}`,
      id: c.id,
      display_name: c.display_name,
      question_schema: c.question_schema,
      answers: {},
      order: complaints.length,
    };
    const next = [...complaints, inst];
    updateComplaints(next);
    pickerRef.current?.close();
    setPickerSearch("");
    setEditing(inst);
    setTimeout(() => questRef.current?.expand(), 250);
  };

  const openPicker = () => pickerRef.current?.expand();
  const editComplaint = (inst: any) => {
    setEditing(inst);
    questRef.current?.expand();
  };
  const deleteComplaint = (inst: any) => updateComplaints(complaints.filter((c) => c.instance_id !== inst.instance_id));
  const move = (inst: any, dir: -1 | 1) => {
    const idx = complaints.findIndex((c) => c.instance_id === inst.instance_id);
    const j = idx + dir;
    if (j < 0 || j >= complaints.length) return;
    const next = [...complaints];
    [next[idx], next[j]] = [next[j], next[idx]];
    updateComplaints(next);
  };

  const saveAnswers = (answers: Record<string, any>) => {
    if (!editing) return;
    const next = complaints.map((c) => (c.instance_id === editing.instance_id ? { ...c, answers } : c));
    updateComplaints(next);
    questRef.current?.close();
    setEditing(null);
  };

  // ---- Medication upload + OCR ----
  const uploadAndExtract = (file: UploadFile) => {
    setExtractedMeds([]);
    medsRef.current?.expand();
    // Nothing starts ticked: the doctor ticks each medicine after checking it against the original.
    read.mutate(file, {
      onSuccess: (out) => setExtractedMeds(out.medications.map((m) => ({ ...m, _include: false }))),
    });
  };
  const changeMed = useCallback(
    (index: number, patch: Partial<SheetMedicine>) =>
      setExtractedMeds((now) => now.map((m, i) => (i === index ? { ...m, ...patch } : m))),
    [setExtractedMeds],
  );

  const takePhoto = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      toast.show("Camera permission needed to capture prescription.", "error");
      return;
    }
    const res = await ImagePicker.launchCameraAsync({ quality: 0.6 });
    if (!res.canceled && res.assets[0]) {
      const a = res.assets[0];
      uploadAndExtract({ uri: a.uri, name: a.fileName || "photo.jpg", file: a.file });
    }
  };
  const pickImage = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.6 });
    if (!res.canceled && res.assets[0]) {
      const a = res.assets[0];
      uploadAndExtract({ uri: a.uri, name: a.fileName || "image.jpg", file: a.file });
    }
  };
  const pickPdf = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: "application/pdf", copyToCacheDirectory: true });
    if (!res.canceled && res.assets[0]) {
      const a = res.assets[0];
      uploadAndExtract({ uri: a.uri, name: a.name || "doc.pdf", file: a.file });
    }
  };

  const checkedMeds = extractedMeds.filter((m) => m._include);
  const [medsBusy, setMedsBusy] = useState(false);
  const confirmMeds = async () => {
    if (checkedMeds.some((m) => !m.generic_name?.trim() && !m.brand_name?.trim())) {
      toast.show("Enter the medicine name.", "error");
      return;
    }
    setMedsBusy(true);
    try {
      await apiFetch("/medications/confirm", {
        method: "POST",
        body: {
          patient_id: patient.id,
          encounter_id: id,
          medications: checkedMeds,
        } satisfies ApiBody<"ConfirmMedsBody">,
      });
      qc.invalidateQueries({ queryKey: ["patient", patient.id] });
      toast.show(`${checkedMeds.length} medication(s) added`, "success");
      // Medicines that were not ticked stay here, so none is dropped without the doctor deciding.
      if (checkedMeds.length === extractedMeds.length) medsRef.current?.close();
      else setExtractedMeds((now) => now.filter((m) => !checkedMeds.some((c) => c.id === m.id)));
    } catch (e) {
      qc.invalidateQueries({ queryKey: ["patient", patient.id] });
      toast.show(
        mayBeStored(e)
          ? "No clear answer: the medicines may already be stored. Check the list before you add them again."
          : errorText(e),
        "error",
      );
    } finally {
      setMedsBusy(false);
    }
  };

  const addManualMed = () => {
    // While a file is being read, the sheet shows that instead.
    if (!read.isPending)
      setExtractedMeds((now) => [...now, { id: `m-${Date.now()}`, _include: true, source: "DOCTOR" }]);
    medsRef.current?.expand();
  };

  const openForm = (key: string) => {
    if (!formSchemas) return;
    const schema = formSchemas[key];
    setFormSheet({ key, title: schema.title, schema });
    setTimeout(() => formRef.current?.expand(), 50);
  };

  const generate = async (doc_type: string) => {
    const needsComplaints = ["chief_complaints", "hopi", "full_history", "discharge_summary"].includes(doc_type);
    if (needsComplaints && !complaints.length) {
      toast.show("Add at least one complaint first.", "error");
      return;
    }
    setGenerating(doc_type);
    try {
      await apiFetch(`/encounters/${id}`, { method: "PATCH", body: latest.current });
      const doc = await makeDocument("/documents/generate", {
        encounter_id: id,
        doc_type,
      } satisfies ApiBody<"GenerateBody">);
      qc.invalidateQueries({ queryKey: ["documents"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      router.push(`/document/${doc.id}`);
    } catch (e: any) {
      toast.show([400, 402, 429].includes(e?.status) ? e.message : "Generation failed. Try again.", "error");
    } finally {
      setGenerating(null);
    }
  };

  const complete = async () => {
    await apiFetch(`/encounters/${id}`, { method: "PATCH", body: { ...latest.current, status: "complete" } });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
    toast.show("Encounter completed", "success");
    router.back();
  };

  if (isLoading || !data) {
    return (
      <View style={styles.container}>
        <AppHeader title="Encounter" onBack={() => router.back()} />
        <Loading />
      </View>
    );
  }

  const fullName = `${patient.first_name} ${patient.last_name || ""}`.trim();
  const dept = data.encounter.department;
  const etype = data.encounter.encounter_type;
  const specialtyKind =
    dept === "Pediatrics" || etype === "Pediatric"
      ? "pediatrics"
      : ["Obstetrics", "Gynecology"].includes(dept) || ["Antenatal", "Postnatal"].includes(etype)
        ? "obstetrics"
        : null;
  const renderBackdrop = (props: any) => (
    <BottomSheetBackdrop {...props} disappearsOnIndex={-1} appearsOnIndex={0} opacity={0.4} />
  );

  const VITALS = [
    { k: "temp", label: "Temp °F", kb: "decimal-pad" },
    { k: "pulse", label: "Pulse", kb: "number-pad" },
    { k: "bp", label: "BP", kb: "default" },
    { k: "rr", label: "RR", kb: "number-pad" },
    { k: "spo2", label: "SpO₂ %", kb: "number-pad" },
    { k: "weight", label: "Wt kg", kb: "decimal-pad" },
  ];

  return (
    <View style={styles.container}>
      <AppHeader
        title={fullName}
        subtitle={`${data.encounter.encounter_type} · ${data.encounter.department}`}
        onBack={() => router.back()}
        testID="encounter-header"
        right={
          <View style={styles.saveBadge}>
            {saveState === "saving" ? (
              <>
                <ActivityIndicator size="small" color={colors.muted} />
                <Text style={styles.saveText}>Saving…</Text>
              </>
            ) : saveState === "saved" ? (
              <>
                <Icon name="check" size={14} color={colors.success} />
                <Text style={[styles.saveText, { color: colors.success }]}>Saved</Text>
              </>
            ) : null}
          </View>
        }
      />

      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 120, gap: spacing.xl }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Chief complaints */}
        <View style={{ gap: spacing.md }}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Chief Complaints</Text>
            <Text style={styles.count}>{complaints.length}</Text>
          </View>
          {complaints.length === 0 ? (
            <Card>
              <EmptyState
                icon="clipboard"
                title="No complaints yet"
                subtitle="Add a chief complaint to begin documenting."
              />
            </Card>
          ) : (
            complaints.map((c, i) => {
              const bits = summarize(c);
              return (
                <Card key={c.instance_id} testID={`complaint-card-${c.id}`}>
                  <View style={styles.rowBetween}>
                    <Pressable style={{ flex: 1 }} onPress={() => editComplaint(c)}>
                      <View style={styles.complaintTitleRow}>
                        <View style={styles.dot} />
                        <Text style={styles.complaintName}>{c.display_name}</Text>
                      </View>
                      {bits.length ? (
                        <Text style={styles.complaintSummary}>{bits.join(" · ")}</Text>
                      ) : (
                        <Text style={styles.complaintEmpty}>Tap to add details</Text>
                      )}
                    </Pressable>
                    <View style={styles.complaintActions}>
                      <IconButton
                        name="edit-2"
                        size={17}
                        onPress={() => editComplaint(c)}
                        testID={`complaint-edit-${c.id}`}
                      />
                      {i > 0 ? <IconButton name="chevron-up" size={17} onPress={() => move(c, -1)} /> : null}
                      {i < complaints.length - 1 ? (
                        <IconButton name="chevron-down" size={17} onPress={() => move(c, 1)} />
                      ) : null}
                      <IconButton
                        name="trash-2"
                        size={17}
                        color={colors.error}
                        onPress={() => deleteComplaint(c)}
                        testID={`complaint-delete-${c.id}`}
                      />
                    </View>
                  </View>
                </Card>
              );
            })
          )}
          <Button
            title="Add chief complaint"
            icon="plus"
            variant="secondary"
            onPress={openPicker}
            testID="add-complaint"
          />
        </View>

        {/* Cardiovascular workstation entry */}
        <Pressable style={styles.cardioEntry} onPress={() => router.push(`/cardio/${id}`)} testID="open-cardio">
          <View style={styles.cardioIcon}>
            <Icon name="heart" size={22} color={colors.onSurfaceInverse} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardioTitle}>Cardiovascular workup</Text>
            <Text style={styles.cardioSub}>Adaptive history + ECG analysis</Text>
          </View>
          <Icon name="chevron-right" size={22} color={colors.onSurfaceInverse} />
        </Pressable>

        {/* Vitals */}
        <View style={{ gap: spacing.md }}>
          <Text style={styles.sectionTitle}>Vitals</Text>
          <View style={styles.vitalsGrid}>
            {VITALS.map((v) => (
              <View key={v.k} style={styles.vitalItem}>
                <Field
                  label={v.label}
                  value={vitals[v.k] || ""}
                  keyboardType={v.kb as any}
                  onChangeText={(t) => updateVitals({ ...vitals, [v.k]: t })}
                  placeholder="—"
                  testID={`vital-${v.k}`}
                />
              </View>
            ))}
          </View>
        </View>

        {/* History & Examination */}
        <View style={{ gap: spacing.md }}>
          <Text style={styles.sectionTitle}>History & examination</Text>
          <FormBlock
            schemaKey="history"
            title="Past & personal history"
            icon="book"
            schema={formSchemas?.history}
            value={history}
            onOpen={() => openForm("history")}
            testID="open-history"
          />
          <FormBlock
            schemaKey="examination"
            title="Clinical examination"
            icon="thermometer"
            schema={formSchemas?.examination}
            value={examination}
            onOpen={() => openForm("examination")}
            testID="open-examination"
          />
          {specialtyKind ? (
            <FormBlock
              schemaKey={specialtyKind}
              title={specialtyKind === "pediatrics" ? "Pediatric history" : "Obstetric history"}
              icon={specialtyKind === "pediatrics" ? "smile" : "heart"}
              schema={formSchemas?.[specialtyKind]}
              value={specialty}
              onOpen={() => openForm(specialtyKind)}
              testID="open-specialty"
            />
          ) : null}
        </View>

        {/* Medications */}
        <View style={{ gap: spacing.md }}>
          <Text style={styles.sectionTitle}>Medications</Text>
          <Card>
            <Text style={styles.uploadHint}>
              Attach a previous prescription — AI will extract the medications for your review.
            </Text>
            <View style={styles.uploadRow}>
              <UploadBtn icon="camera" label="Take Photo" onPress={takePhoto} testID="med-take-photo" />
              <UploadBtn icon="image" label="Upload" onPress={pickImage} testID="med-upload-image" />
              <UploadBtn icon="file" label="PDF" onPress={pickPdf} testID="med-upload-pdf" />
            </View>
          </Card>
          {meds.map((m: any) => (
            <View key={m.id} style={styles.medListRow} testID={`enc-med-${m.id}`}>
              <View style={styles.medDot}>
                <Icon name="package" size={16} color={colors.brandPrimary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.medName}>
                  {m.generic_name || m.brand_name || "Medication"} {m.strength || ""}
                </Text>
                <Text style={styles.muted}>
                  {[m.route, m.frequency, m.duration].filter(Boolean).join(" · ") || "—"}
                </Text>
              </View>
              {m.source === "AI_OCR" ? <Badge label="OCR" tone="info" /> : null}
            </View>
          ))}
          <Button
            title="Add medication manually"
            icon="plus"
            variant="secondary"
            onPress={addManualMed}
            testID="add-manual-med"
          />
        </View>

        {/* Past medications end */}

        {/* Generate documentation */}
        <View style={{ gap: spacing.md }}>
          <Text style={styles.sectionTitle}>Generate documentation</Text>
          <GenBtn
            label="Chief Complaints"
            icon="list"
            onPress={() => generate("chief_complaints")}
            busy={generating === "chief_complaints"}
            testID="gen-chief"
          />
          <GenBtn
            label="HOPI (AI)"
            icon="activity"
            onPress={() => generate("hopi")}
            busy={generating === "hopi"}
            ai
            testID="gen-hopi"
          />
          <GenBtn
            label="Examination (AI)"
            icon="thermometer"
            onPress={() => generate("examination")}
            busy={generating === "examination"}
            ai
            testID="gen-examination"
          />
          <GenBtn
            label="Full History (AI)"
            icon="book-open"
            onPress={() => generate("full_history")}
            busy={generating === "full_history"}
            ai
            testID="gen-history"
          />
          <GenBtn
            label="Prescription"
            icon="clipboard"
            onPress={() => generate("prescription")}
            busy={generating === "prescription"}
            testID="gen-prescription"
          />
          <GenBtn
            label="Discharge Summary (AI)"
            icon="log-out"
            onPress={() => generate("discharge_summary")}
            busy={generating === "discharge_summary"}
            ai
            testID="gen-discharge"
          />
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Button title="Complete encounter" icon="check-circle" onPress={complete} testID="complete-encounter" />
      </View>

      {/* Complaint picker sheet */}
      <BottomSheet
        ref={pickerRef}
        index={-1}
        snapPoints={["85%"]}
        enablePanDownToClose
        backdropComponent={renderBackdrop}
        backgroundStyle={styles.sheetBg}
        handleIndicatorStyle={styles.handle}
      >
        <BottomSheetScrollView
          contentContainerStyle={{
            paddingHorizontal: spacing.lg,
            paddingBottom: insets.bottom + spacing.xxl,
            gap: spacing.lg,
          }}
        >
          <View style={{ gap: spacing.md, backgroundColor: colors.surface }}>
            <Text style={styles.sheetTitle}>Chief Complaints</Text>
            <View style={styles.searchBox}>
              <Icon name="search" size={18} color={colors.muted} />
              <Field
                placeholder="Search complaints…"
                value={pickerSearch}
                onChangeText={setPickerSearch}
                style={styles.searchInput}
                testID="complaint-picker-search"
              />
            </View>
          </View>
          {!pickerSearch ? (
            <View style={{ gap: spacing.sm }}>
              {favIds.length ? (
                <>
                  <View style={styles.pinnedHead}>
                    <Text style={styles.catTitle}>Pinned</Text>
                    <Pressable
                      onPress={() => {
                        pickerRef.current?.close();
                        router.push("/complaints/pinned");
                      }}
                      hitSlop={10}
                      testID="reorder-pinned"
                    >
                      <Text style={styles.reorderLink}>Reorder</Text>
                    </Pressable>
                  </View>
                  <View style={styles.chipWrap}>
                    {favIds.map((fid) => {
                      const c = (complaintLib || []).find((x: any) => x.id === fid);
                      return c ? (
                        <Chip
                          key={fid}
                          label={c.display_name}
                          icon="star"
                          onPress={() => addComplaint(c)}
                          testID={`pinned-complaint-${c.id}`}
                        />
                      ) : null;
                    })}
                  </View>
                </>
              ) : null}
              <Text style={styles.catTitle}>Recent</Text>
              <View style={styles.chipWrap}>
                {RECENT.map((r) => {
                  const c = (complaintLib || []).find((x: any) => x.display_name === r);
                  return c ? (
                    <Chip key={r} label={r} onPress={() => addComplaint(c)} testID={`recent-complaint-${r}`} />
                  ) : null;
                })}
              </View>
            </View>
          ) : null}
          {Object.entries(grouped).map(([cat, items]) => (
            <View key={cat} style={{ gap: spacing.xs }}>
              <Text style={styles.catTitle}>{cat}</Text>
              {(items as any[]).map((c) => {
                const pinned = favIds.includes(c.id);
                return (
                  <View key={c.id} style={styles.complaintRow}>
                    <Pressable
                      onPress={() => toggleFav(c.id)}
                      hitSlop={14}
                      accessibilityRole="button"
                      accessibilityLabel={pinned ? `Unpin ${c.display_name}` : `Pin ${c.display_name}`}
                      testID={`fav-toggle-${c.id}`}
                    >
                      <Icon name="star" size={22} color={pinned ? colors.warning : colors.muted} />
                    </Pressable>
                    <Pressable
                      style={styles.complaintRowTap}
                      onPress={() => addComplaint(c)}
                      testID={`pick-complaint-${c.id}`}
                    >
                      <Text style={styles.complaintRowText}>{c.display_name}</Text>
                      <Icon name="plus-circle" size={20} color={colors.brandPrimary} />
                    </Pressable>
                  </View>
                );
              })}
            </View>
          ))}
        </BottomSheetScrollView>
      </BottomSheet>

      {/* Structured form sheet (history / examination / specialty) */}
      <BottomSheet
        ref={formRef}
        index={-1}
        snapPoints={["92%"]}
        enablePanDownToClose
        keyboardBehavior="interactive"
        android_keyboardInputMode="adjustResize"
        backdropComponent={renderBackdrop}
        backgroundStyle={styles.sheetBg}
        handleIndicatorStyle={styles.handle}
        onClose={() => setFormSheet(null)}
      >
        {formSheet ? (
          <FormSheetBody
            key={formSheet.key}
            title={formSheet.title}
            schema={formSheet.schema}
            value={formValue(formSheet.key)}
            onChange={(v: any) => updateForm(formSheet.key, v)}
            onDone={() => formRef.current?.close()}
            bottomInset={insets.bottom}
          />
        ) : null}
      </BottomSheet>

      {/* Questionnaire sheet */}
      <BottomSheet
        ref={questRef}
        index={-1}
        snapPoints={["90%"]}
        enablePanDownToClose
        keyboardBehavior="interactive"
        android_keyboardInputMode="adjustResize"
        backdropComponent={renderBackdrop}
        backgroundStyle={styles.sheetBg}
        handleIndicatorStyle={styles.handle}
        onClose={() => setEditing(null)}
      >
        {editing ? (
          <QuestForm
            key={editing.instance_id}
            title={editing.display_name}
            inst={editing}
            onSave={saveAnswers}
            bottomInset={insets.bottom}
          />
        ) : null}
      </BottomSheet>

      {/* Medication confirm sheet */}
      <BottomSheet
        ref={medsRef}
        index={-1}
        snapPoints={["80%"]}
        enablePanDownToClose
        keyboardBehavior="interactive"
        backdropComponent={renderBackdrop}
        backgroundStyle={styles.sheetBg}
        handleIndicatorStyle={styles.handle}
        onClose={() => {
          setExtractedMeds([]);
          if (!read.isPending) read.reset();
        }}
      >
        <BottomSheetScrollView
          contentContainerStyle={{
            paddingHorizontal: spacing.lg,
            paddingBottom: insets.bottom + spacing.xxl,
            gap: spacing.md,
          }}
        >
          {read.isIdle ? (
            <Text style={styles.sheetTitle}>Add medicine</Text>
          ) : (
            <View style={{ backgroundColor: colors.surface, gap: spacing.xs }}>
              <Text style={styles.sheetTitle}>AI extracted medications</Text>
              <Text style={styles.aiNote}>Read by AI. Check every medicine against the original.</Text>
            </View>
          )}
          {read.isPending ? (
            <View style={{ paddingVertical: spacing.xxl, alignItems: "center", gap: spacing.md }}>
              <ActivityIndicator color={colors.brandPrimary} size="large" />
              <Text style={styles.muted}>Uploading and reading. This can take a few minutes. Keep this open.</Text>
            </View>
          ) : read.isError ? (
            <>
              <Text style={styles.readProblem} accessibilityRole="alert" testID="med-read-error">
                {errorText(read.error)}
              </Text>
              <Button
                title="Try again"
                icon="refresh-cw"
                onPress={() => uploadAndExtract(read.variables)}
                testID="med-read-retry"
              />
            </>
          ) : null}
          {read.data
            ? readWarnings(read.data).map((w) => (
                <Text key={w} style={styles.readProblem} accessibilityRole="alert" testID="med-read-missed">
                  {w}
                </Text>
              ))
            : null}
          {read.data && !read.data.medications.length ? (
            <EmptyState
              icon="file-minus"
              title="No medicines were read"
              subtitle="The original may still list some. Check it and add them by hand, or try a clearer photo."
            />
          ) : null}
          {extractedMeds.map((m, i) => (
            <MedCard key={m.id || i} medicine={m} index={i} onChange={changeMed} />
          ))}
          {extractedMeds.length ? (
            <Button
              title={
                checkedMeds.length ? `Add checked medicines (${checkedMeds.length})` : "Tick the medicines you checked"
              }
              icon="check"
              onPress={confirmMeds}
              disabled={!checkedMeds.length || medsBusy}
              loading={medsBusy}
              testID="confirm-meds"
            />
          ) : null}
        </BottomSheetScrollView>
      </BottomSheet>
    </View>
  );
}

const MedCard = memo(function MedCard({
  medicine: m,
  index,
  onChange,
}: {
  medicine: SheetMedicine;
  index: number;
  onChange: (index: number, patch: Partial<SheetMedicine>) => void;
}) {
  const styles = useStyles();
  const typed = m.source === "DOCTOR";
  return (
    <View style={styles.medCard}>
      {MED_FIELDS.map(([key, label]) => (
        <Field
          key={key}
          label={label}
          accessibilityLabel={label}
          value={m[key] || ""}
          onChangeText={(t) => onChange(index, { [key]: t })}
          placeholder={typed ? "Not entered" : "Not read"}
          testID={`med-${key}-${index}`}
        />
      ))}
      <Tick
        label={typed ? "Add this medicine" : "I checked this against the original. Add it."}
        checked={m._include}
        onPress={() => onChange(index, { _include: !m._include })}
        testID={`med-check-${index}`}
      />
    </View>
  );
});

function QuestForm({
  inst,
  onSave,
  bottomInset,
  title,
}: {
  inst: any;
  onSave: (a: any) => void;
  bottomInset: number;
  title?: string;
}) {
  const styles = useStyles();
  const [answers, setAnswers] = useState<Record<string, any>>(inst.answers || {});
  return (
    <>
      <BottomSheetScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: 100 }}
        keyboardShouldPersistTaps="handled"
      >
        {title ? <Text style={styles.sheetTitle}>{title}</Text> : null}
        <SchemaForm schema={inst.question_schema} value={answers} onChange={setAnswers} />
      </BottomSheetScrollView>
      <View style={[styles.sheetFooter, { paddingBottom: bottomInset + spacing.md }]}>
        <Button title="Save complaint" icon="check" onPress={() => onSave(answers)} testID="save-complaint" />
      </View>
    </>
  );
}

function countFilled(schema: any, value: Record<string, any>): number {
  if (!schema || !value) return 0;
  let n = 0;
  schema.sections.forEach((sec: any) =>
    sec.fields.forEach((f: any) => {
      const v = value[f.id];
      if (v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0)) return;
      n += 1;
    }),
  );
  return n;
}

function previewFilled(schema: any, value: Record<string, any>): string {
  if (!schema || !value) return "";
  const parts: string[] = [];
  schema.sections.forEach((sec: any) =>
    sec.fields.forEach((f: any) => {
      const v = value[f.id];
      if (v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0)) return;
      const txt = Array.isArray(v) ? v.join(", ") : String(v);
      if (parts.length < 3) parts.push(txt);
    }),
  );
  return parts.join(" · ");
}

function FormBlock({ title, icon, schema, value, onOpen, testID }: any) {
  const styles = useStyles();
  const { colors } = useTheme();
  const n = countFilled(schema, value);
  const preview = previewFilled(schema, value);
  return (
    <Pressable style={styles.formBlock} onPress={onOpen} testID={testID}>
      <View style={styles.formIcon}>
        <Icon name={icon} size={20} color={colors.brandPrimary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.formTitle}>{title}</Text>
        <Text style={styles.muted} numberOfLines={1}>
          {n > 0 ? preview || `${n} field(s) documented` : "Tap to add details"}
        </Text>
      </View>
      {n > 0 ? <Badge label={`${n}`} tone="success" /> : null}
      <Icon name="chevron-right" size={20} color={colors.muted} />
    </Pressable>
  );
}

function FormSheetBody({ schema, value, onChange, onDone, bottomInset, title }: any) {
  const styles = useStyles();
  const [local, setLocal] = useState<Record<string, any>>(value || {});
  const update = (v: Record<string, any>) => {
    setLocal(v);
    onChange(v);
  };
  return (
    <>
      <BottomSheetScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: 100 }}
        keyboardShouldPersistTaps="handled"
      >
        {title ? <Text style={styles.sheetTitle}>{title}</Text> : null}
        <SchemaForm schema={schema} value={local} onChange={update} />
      </BottomSheetScrollView>
      <View style={[styles.sheetFooter, { paddingBottom: bottomInset + spacing.md }]}>
        <Button title="Done" icon="check" onPress={onDone} testID="form-done" />
      </View>
    </>
  );
}

function UploadBtn({ icon, label, onPress, testID }: any) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable style={styles.uploadBtn} onPress={onPress} testID={testID}>
      <Icon name={icon} size={22} color={colors.brandPrimary} />
      <Text style={styles.uploadLabel}>{label}</Text>
    </Pressable>
  );
}

function GenBtn({ label, icon, onPress, busy, ai, testID }: any) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable style={styles.genBtn} onPress={onPress} disabled={busy} testID={testID}>
      <View style={styles.genIcon}>
        <Icon name={icon} size={20} color={colors.brandPrimary} />
      </View>
      <Text style={styles.genLabel}>{label}</Text>
      {ai ? <Badge label="AI" tone="info" /> : null}
      {busy ? (
        <ActivityIndicator color={colors.brandPrimary} />
      ) : (
        <Icon name="chevron-right" size={20} color={colors.muted} />
      )}
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  saveBadge: { flexDirection: "row", alignItems: "center", gap: 4 },
  saveText: { color: colors.muted, fontSize: fs.sm, fontWeight: "600" },

  sectionHeader: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  sectionTitle: { color: colors.onSurface, fontSize: fs.xl, fontWeight: "800" },
  count: {
    backgroundColor: colors.brandPrimary,
    color: colors.onBrandPrimary,
    fontSize: fs.sm,
    fontWeight: "700",
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    textAlign: "center",
    lineHeight: 22,
    paddingHorizontal: 6,
  },

  rowBetween: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  complaintTitleRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.error },
  complaintName: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },
  complaintSummary: { color: colors.onSurfaceSecondary, fontSize: fs.base, marginTop: 4, lineHeight: 20 },
  complaintEmpty: { color: colors.muted, fontSize: fs.base, marginTop: 4, fontStyle: "italic" },
  complaintActions: { flexDirection: "row", alignItems: "center" },

  vitalsGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  vitalItem: { width: "31%", flexGrow: 1 },

  uploadHint: { color: colors.muted, fontSize: fs.base, marginBottom: spacing.md, lineHeight: 20 },
  uploadRow: { flexDirection: "row", gap: spacing.sm },
  uploadBtn: {
    flex: 1,
    alignItems: "center",
    gap: spacing.xs,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceTertiary,
  },
  uploadLabel: { color: colors.onSurfaceSecondary, fontSize: fs.sm, fontWeight: "600" },

  genBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  genIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.brandSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  genLabel: { flex: 1, color: colors.onSurface, fontSize: fs.lg, fontWeight: "600" },

  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    backgroundColor: colors.bar,
  },

  sheetBg: { backgroundColor: colors.surface },
  handle: { backgroundColor: colors.borderStrong, width: 40 },
  sheetTitle: {
    color: colors.onSurface,
    fontSize: fs.xl,
    fontWeight: "800",
    marginBottom: spacing.md,
    marginTop: spacing.xs,
  },
  aiNote: { color: colors.warning, fontSize: fs.base, marginBottom: spacing.md },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.surfaceTertiary,
    borderRadius: radius.md,
    paddingLeft: spacing.md,
  },
  searchInput: { flex: 1, backgroundColor: "transparent", borderWidth: 0, paddingHorizontal: 0 },
  catTitle: {
    color: colors.brandPrimary,
    fontSize: fs.sm,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  pinnedHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  reorderLink: { color: colors.brandPrimary, fontSize: fs.base, fontWeight: "700" },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  complaintRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
  },
  complaintRowTap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: spacing.sm,
  },
  complaintRowText: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "500" },
  sheetFooter: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    backgroundColor: colors.surface,
  },
  medCard: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  readProblem: { color: colors.error, fontSize: fs.base, fontWeight: "600", lineHeight: 20 },
  muted: { color: colors.muted, fontSize: fs.base },

  formBlock: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  formIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.brandSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  formTitle: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },

  medListRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  medDot: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    backgroundColor: colors.brandSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  medName: { color: colors.onSurface, fontSize: fs.base, fontWeight: "600" },

  cardioEntry: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surfaceInverse,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  cardioIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceInverseRaised,
    alignItems: "center",
    justifyContent: "center",
  },
  cardioTitle: { color: colors.onSurfaceInverse, fontSize: fs.lg, fontWeight: "800" },
  cardioSub: { color: colors.onSurfaceInverseMuted, fontSize: fs.base, marginTop: 1 },
}));
