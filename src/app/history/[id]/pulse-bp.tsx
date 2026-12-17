import { useEffect, useRef, useState } from "react";
import { View, Text, ScrollView, KeyboardAvoidingView, Platform, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { exportNotePdf } from "@/features/pulse-bp/exportPdf";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { AppHeader, Button, Card, Chip, Field, Loading, Segmented } from "@/components/ui";
import { RangeFlag, RefHint } from "@/features/pulse-bp/RangeFlag";
import { LearnView } from "@/features/pulse-bp/LearnView";
import { VivaView } from "@/features/pulse-bp/VivaView";
import { useToast } from "@/components/toast";
import { SaveStatus, SaveState } from "@/features/history";

type Data = Record<string, any>;

function Calc({ c, cfl, k, label, unit }: any) {
  const styles = useStyles();
  return c[k] != null ? (
    <View style={styles.calcRow}>
      <Text style={[styles.calc, { flexShrink: 1 }]}>
        {label}:{" "}
        <Text style={styles.bold}>
          {String(c[k])}
          {unit || ""}
        </Text>
      </Text>
      <RangeFlag flag={cfl[k]} testID={`pbp-calcflag-${k}`} />
    </View>
  ) : null;
}

export default function PulseBpScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const spec = useQuery({ queryKey: ["pulse-bp-spec"], queryFn: () => apiFetch<any>("/clinical/pulse-bp/spec") });
  const rec = useQuery({
    queryKey: ["pulse-bp", id],
    queryFn: () => apiFetch<any>(`/clinical/encounters/${id}/pulse-bp`),
  });
  const enc = useQuery({
    queryKey: ["clinical-encounter", id],
    queryFn: () => apiFetch<any>(`/clinical/encounters/${id}`),
  });
  const locked = ["completed", "closed"].includes(enc.data?.encounter?.status);

  const [data, setData] = useState<Data>({});
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string>("radial");
  const [mode, setMode] = useState("Examine");
  const [live, setLive] = useState<any>(null);
  const [liveErr, setLiveErr] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [noteEdited, setNoteEdited] = useState(false);
  const [save, setSave] = useState<SaveState>("idle");
  const revRef = useRef(0);
  const loaded = useRef(false);
  const timer = useRef<any>(null);
  const lastSaved = useRef("");
  const age = enc.data?.patient?.age;

  useEffect(() => {
    if (loaded.current || !rec.data) return;
    loaded.current = true;
    const r = rec.data.record;
    lastSaved.current = JSON.stringify({ data: r?.data || {}, note_text: r?.note_text || null });
    if (r) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sync editable draft from server data
      setData(r.data);
      setTexts(
        Object.fromEntries(
          Object.entries(r.data)
            .filter(([, v]) => typeof v === "number")
            .map(([k, v]) => [k, String(v)]),
        ),
      );
      revRef.current = r.revision;
      if (r.note_text) {
        setNote(r.note_text);
        setNoteEdited(true);
      }
    }
  }, [rec.data]);

  // Live calculations + generated note (server is the single source of truth), then autosave.
  useEffect(() => {
    if (!loaded.current) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        const p = await apiFetch<any>("/clinical/pulse-bp/preview", {
          method: "POST",
          body: { data, age: typeof age === "number" ? age : undefined, sex: enc.data?.patient?.sex || undefined },
        });
        setLive(p.calculations);
        setLiveErr(null);
        if (!noteEdited) setNote(p.generated_note);
        if (locked) return;
        const clean = Object.fromEntries(
          Object.entries(data).filter(([, v]) => v != null && v !== "" && !(Array.isArray(v) && !v.length)),
        );
        const sig = JSON.stringify({ data: clean, note_text: noteEdited ? note.trim() || null : null });
        if (sig === lastSaved.current) return; // nothing changed since last save
        setSave("saving");
        const saved = await apiFetch<any>(`/clinical/encounters/${id}/pulse-bp`, {
          method: "PUT",
          body: { data, note_text: noteEdited ? note : null, expected_revision: revRef.current },
        });
        revRef.current = saved.revision;
        lastSaved.current = sig;
        setSave("saved");
        qc.invalidateQueries({ queryKey: ["clinical-encounter", id] });
      } catch (e: any) {
        setSave("error");
        if (e.status === 409) {
          // Changed elsewhere: reload the latest revision instead of failing every later save.
          toast.show("Examination was updated elsewhere — reloaded latest version", "error");
          loaded.current = false;
          rec.refetch();
          return;
        }
        setLiveErr(e.message);
      }
    }, 700);
    return () => clearTimeout(timer.current);
  }, [data, note, noteEdited, age]); // eslint-disable-line react-hooks/exhaustive-deps

  const setVal = (k: string, v: any) => setData((d) => ({ ...d, [k]: v }));
  if (spec.isLoading || rec.isLoading)
    return (
      <View style={styles.container}>
        <AppHeader title="Pulse & BP" onBack={() => router.back()} />
        <Loading />
      </View>
    );

  const ff = live?.field_flags || {};
  const renderField = (f: any) => {
    const v = data[f.key];
    if (f.type === "number")
      return (
        <View key={f.key} style={{ gap: 4 }}>
          <Field
            label={`${f.label}${f.unit ? ` (${f.unit})` : ""}`}
            value={texts[f.key] ?? ""}
            editable={!locked}
            keyboardType="decimal-pad"
            placeholder="Not examined"
            testID={`pbp-${f.key}`}
            onChangeText={(t) => {
              setTexts((x) => ({ ...x, [f.key]: t }));
              const n = Number(t);
              setVal(f.key, t.trim() === "" || isNaN(n) ? null : n);
            }}
          />
          {ff[f.key] ? <RangeFlag flag={ff[f.key]} testID={`pbp-flag-${f.key}`} /> : <RefHint text={f.ref} />}
          {f.key === "arm_circ" && live?.recommended_cuff ? (
            <Text style={styles.muted} testID="pbp-cuff-rec">
              Recommended cuff: {live.recommended_cuff}
            </Text>
          ) : null}
        </View>
      );
    const multi = f.type !== "select";
    const cur: string[] = multi ? (Array.isArray(v) ? v : []) : [];
    return (
      <View key={f.key} style={{ gap: 6 }}>
        <Text style={styles.label}>
          {f.label}
          {v == null || (multi && !cur.length) ? <Text style={styles.na}> · not examined</Text> : null}
        </Text>
        <View style={styles.wrap}>
          {f.options.map((o: string) => (
            <Chip
              key={o}
              label={o}
              selected={multi ? cur.includes(o) : v === o}
              testID={`pbp-${f.key}-${o}`}
              onPress={() => {
                if (locked) return;
                if (multi) {
                  const n = cur.includes(o) ? cur.filter((x) => x !== o) : [...cur, o];
                  setVal(f.key, n.length ? n : null);
                } else setVal(f.key, v === o ? null : o); // tap again to clear = not examined
              }}
            />
          ))}
        </View>
        <RangeFlag flag={ff[f.key]} testID={`pbp-flag-${f.key}`} />
      </View>
    );
  };

  const c = live || {};
  const cfl = c.calc_flags || {};
  return (
    <View style={styles.container}>
      <AppHeader
        title="Pulse & BP"
        subtitle="Blank = not examined — never documented as normal"
        onBack={() => router.back()}
        right={<SaveStatus state={save} />}
        testID="pbp-header"
      />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: insets.bottom + 40 }}
        >
          <Segmented options={["Examine", "Learn", "Viva"]} value={mode} onChange={setMode} testID="pbp-mode" />
          {typeof age === "number" && age < 18 ? (
            <View style={styles.warn} testID="pbp-age-warning">
              <Icon name="alert-triangle" size={14} color={colors.warning} />
              <Text style={[styles.warnText, { color: colors.warning }]}>
                Child ranges in use: PALS heart-rate bands and AAP 2017 simplified BP screening table (by age & sex).
                Screening-level — confirm with full percentile tables.
              </Text>
            </View>
          ) : null}
          {mode === "Learn" ? (
            <LearnView
              sections={spec.data.sections}
              education={spec.data.education}
              reference={spec.data.reference_ranges}
            />
          ) : null}
          {mode === "Viva" ? <VivaView viva={spec.data.viva} sections={spec.data.sections} /> : null}
          {mode === "Examine" ? (
            <>
              {spec.data.sections.map((s: any) => {
                const filled = s.fields.filter(
                  (f: any) => data[f.key] != null && !(Array.isArray(data[f.key]) && !data[f.key].length),
                ).length;
                return (
                  <Card key={s.id} testID={`pbp-section-${s.id}`}>
                    <Pressable onPress={() => setOpen(open === s.id ? "" : s.id)} style={styles.secHead}>
                      <Text style={styles.secTitle}>{s.title}</Text>
                      <Text style={styles.muted}>
                        {filled}/{s.fields.length}
                      </Text>
                      <Icon name={open === s.id ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
                    </Pressable>
                    {open === s.id ? (
                      <View style={{ gap: spacing.md, marginTop: spacing.md }}>
                        {s.warning ? (
                          <View style={styles.warn}>
                            <Icon name="alert-triangle" size={14} color={colors.error} />
                            <Text style={styles.warnText}>{s.warning}</Text>
                          </View>
                        ) : null}
                        {spec.data.education[s.id] ? (
                          <Text style={styles.edu}>💡 {spec.data.education[s.id].tip}</Text>
                        ) : null}
                        {s.sites ? (
                          <Text style={styles.edu}>
                            {Object.entries(s.sites)
                              .map(([k, v]) => `${k.replace("_", " ")}: ${v}`)
                              .join("\n")}
                          </Text>
                        ) : null}
                        {s.fields.map(renderField)}
                      </View>
                    ) : null}
                  </Card>
                );
              })}

              <Card testID="pbp-live" style={{ gap: 4 }}>
                <Text style={styles.secTitle}>Live calculations</Text>
                {liveErr ? (
                  <Text style={styles.err} testID="pbp-error">
                    {liveErr}
                  </Text>
                ) : null}
                {cfl.rate_class ? (
                  <View style={styles.calcRow}>
                    <Text style={styles.calc}>Rate:</Text>
                    <RangeFlag flag={cfl.rate_class} testID="pbp-calcflag-rate_class" />
                  </View>
                ) : null}
                {cfl.bp_category ? (
                  <View style={styles.calcRow}>
                    <Text style={styles.calc}>BP (single reading):</Text>
                    <RangeFlag flag={cfl.bp_category} testID="pbp-calcflag-bp_category" />
                  </View>
                ) : null}
                <Calc c={c} cfl={cfl} k="pulse_pressure" label="Pulse pressure" unit=" mmHg" />
                <Calc c={c} cfl={cfl} k="map" label="MAP" unit=" mmHg" />
                <Calc c={c} cfl={cfl} k="interarm_sbp_diff" label="Inter-arm SBP difference" unit=" mmHg" />
                <Calc c={c} cfl={cfl} k="interarm_dbp_diff" label="Inter-arm DBP difference" unit=" mmHg" />
                <Calc c={c} cfl={cfl} k="use_arm" label="Arm" />
                <Calc c={c} cfl={cfl} k="paradoxus_mmHg" label="Pulsus paradoxus" unit=" mmHg" />
                {cfl.orthostatic ? <RangeFlag flag={cfl.orthostatic} testID="pbp-calcflag-orthostatic" /> : null}
                {c.orthostatic
                  ? Object.entries(c.orthostatic).map(([k, ch]: any) => (
                      <Text key={k} style={styles.calc}>
                        Standing {k === "st1" ? "1" : "3"} min vs supine:{" "}
                        {Object.entries(ch)
                          .map(([m, x]: any) => `${m.split("_")[0].toUpperCase()} ${x > 0 ? "+" : ""}${x}`)
                          .join(", ")}
                      </Text>
                    ))
                  : null}
                {!Object.keys(c).some(
                  (k) => !["flags", "possible_associations", "field_flags", "calc_flags"].includes(k),
                ) ? (
                  <Text style={styles.muted}>Enter values to calculate.</Text>
                ) : null}
                {(c.flags || []).map((f: string) => (
                  <Text key={f} style={styles.flag} testID="pbp-urgent-flag">
                    ⚠ {f}
                  </Text>
                ))}
              </Card>

              {(c.possible_associations || []).length ? (
                <Card testID="pbp-assoc" style={{ gap: 4 }}>
                  <Text style={styles.secTitle}>Possible clinical associations</Text>
                  <Text style={styles.muted}>For clinician consideration — not a diagnosis.</Text>
                  {c.possible_associations.map((a: any) => (
                    <Text key={a.finding} style={styles.calc}>
                      • <Text style={styles.bold}>{a.finding}</Text>: {a.possible_association}
                    </Text>
                  ))}
                </Card>
              ) : null}

              <Card style={{ gap: spacing.sm }}>
                <Text style={styles.secTitle}>Examination note</Text>
                <Text style={styles.muted}>
                  {noteEdited
                    ? "Edited by you — the auto-generated note no longer overwrites it."
                    : "Generated live from entered findings only."}
                </Text>
                <Field
                  value={note}
                  onChangeText={(t) => {
                    setNote(t);
                    setNoteEdited(true);
                  }}
                  editable={!locked}
                  multiline
                  style={{ minHeight: 160, textAlignVertical: "top" }}
                  testID="pbp-note"
                />
                <View style={{ flexDirection: "row", gap: spacing.sm }}>
                  <Button
                    title="Copy"
                    icon="copy"
                    variant="secondary"
                    style={{ flex: 1 }}
                    testID="pbp-copy"
                    onPress={async () => {
                      await Clipboard.setStringAsync(note);
                      toast.show("Note copied", "success");
                    }}
                  />
                  <Button
                    title="PDF"
                    icon="file-text"
                    variant="secondary"
                    style={{ flex: 1 }}
                    testID="pbp-pdf"
                    onPress={async () => {
                      try {
                        await exportNotePdf(note, enc.data?.patient, live);
                      } catch (e: any) {
                        toast.show(e.message || "PDF export failed", "error");
                      }
                    }}
                  />
                  {noteEdited ? (
                    <Button
                      title="Regenerate"
                      icon="refresh-cw"
                      variant="ghost"
                      style={{ flex: 1 }}
                      onPress={() => setNoteEdited(false)}
                      testID="pbp-regenerate"
                    />
                  ) : null}
                </View>
              </Card>
            </>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  secHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44 },
  secTitle: { flex: 1, color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },
  label: { color: colors.onSurface, fontSize: fs.base, fontWeight: "600" },
  na: { color: colors.muted, fontWeight: "400", fontStyle: "italic" },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  muted: { color: colors.muted, fontSize: fs.sm },
  edu: {
    color: colors.onSurfaceSecondary,
    fontSize: fs.sm,
    lineHeight: 18,
    backgroundColor: colors.surfaceTertiary,
    padding: spacing.sm,
    borderRadius: radius.sm,
  },
  warn: { flexDirection: "row", gap: 6, alignItems: "center" },
  warnText: { color: colors.error, fontSize: fs.sm, fontWeight: "700", flex: 1 },
  calc: { color: colors.onSurface, fontSize: fs.base, lineHeight: 20 },
  calcRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm },
  bold: { fontWeight: "800" },
  flag: { color: colors.error, fontSize: fs.base, fontWeight: "700" },
  err: { color: colors.error, fontSize: fs.sm, fontWeight: "600" },
}));
