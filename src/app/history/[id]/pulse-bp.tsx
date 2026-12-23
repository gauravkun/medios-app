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
import { formatDateTime } from "@/features/encounters/format";
import { LoadError } from "@/features/encounters/LoadError";
import { SaveStatus, UnsavedNotice, useAutosave } from "@/features/history";
import { backOrHub } from "@/features/history/back";
import { isLockedStatus, LockNotice } from "@/features/history/lock";
import { savesSettled, useFailedSaves } from "@/features/history/saves";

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

/** What the doctor entered, on top of this `revision`. `note` is null while the note is the generated one. */
type Draft = { data: Data; note: string | null; revision: number };
type Saved = {
  revision: number;
  data: Data;
  note_text?: string | null;
  generated_note?: string | null;
  created_at?: string;
  examiner_name?: string | null;
};

const draftOf = (r: Saved | null): Draft => ({
  data: r?.data ?? {},
  note: r?.note_text || null,
  revision: r?.revision ?? 0,
});
const filled = (v: unknown) => v != null && v !== "" && !(Array.isArray(v) && !v.length);
/** Two drafts with the same signature are stored as the same record. Blank fields mean "not examined" and are not sent. */
const signature = ({ data, note }: Omit<Draft, "revision">) =>
  JSON.stringify([
    Object.entries(data)
      .filter(([, v]) => filled(v))
      .sort(([a], [b]) => (a < b ? -1 : 1)),
    note?.trim() || null,
  ]);
/** What a draft has and the stored record has not, one line per field. */
function unsavedLines(draft: Draft, stored: Saved | null, fields: any[]): string {
  const saved = stored?.data ?? {};
  const same = (k: string) =>
    signature({ data: { k: draft.data[k] }, note: null }) === signature({ data: { k: saved[k] }, note: null });
  const lines = [...new Set([...Object.keys(draft.data), ...Object.keys(saved)])]
    .filter((k) => !same(k))
    .map((k) => {
      const f = fields.find((x) => x.key === k);
      const v = draft.data[k];
      return `${f?.label ?? k}: ${filled(v) ? `${[v].flat().join(", ")}${f?.unit ? ` ${f.unit}` : ""}` : "blank"}`;
    });
  const note = draft.note?.trim() || "";
  if (note !== (stored?.note_text?.trim() || ""))
    lines.push(`Note: ${note || (draft.note === null ? "the generated text" : "blank")}`);
  return lines.join("\n");
}
const notANumber = (text = "") => Number.isNaN(Number(text.trim()));
const CHANGED = "The examination was changed elsewhere. Choose which version to keep.";

export default function PulseBpScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const spec = useQuery({ queryKey: ["pulse-bp-spec"], queryFn: () => apiFetch<any>("/clinical/pulse-bp/spec") });
  const path = `/clinical/encounters/${id}/pulse-bp`;
  const record = `pulse-bp/${id}`;
  const rec = useQuery({
    queryKey: ["pulse-bp", id],
    queryFn: async () => {
      await savesSettled(record);
      return apiFetch<{ record: Saved | null }>(path);
    },
    gcTime: 0, // the form is filled from this once, so it must be the newest record each time the screen opens
  });
  const enc = useQuery({
    queryKey: ["clinical-encounter", id],
    queryFn: () => apiFetch<any>(`/clinical/encounters/${id}`),
  });
  const locked = isLockedStatus(enc.data?.encounter?.status);

  const [data, setData] = useState<Data>({});
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string>("radial");
  const [mode, setMode] = useState("Examine");
  const [live, setLive] = useState<any>(null);
  const [liveErr, setLiveErr] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [noteEdited, setNoteEdited] = useState(false);
  const [conflict, setConflict] = useState<Saved | null>(null); // saved elsewhere while this form had unsaved changes
  const [refused, setRefused] = useState(false); // the lock kept this form's changes out, and nothing else is stored
  const undecided = useRef(false); // refused changes are in the form, and the doctor has not chosen yet
  const draft = useRef<Draft>(draftOf(null));
  // The record this form is based on. `lost` holds saves that got no answer; the server may have stored them.
  const base = useRef({ revision: 0, signature: "", lost: [] as string[] });
  const loaded = useRef(false);
  const age = enc.data?.patient?.age;

  const fill = (next: Draft, generated?: string | null) => {
    draft.current = next;
    setData(next.data);
    setTexts(
      Object.fromEntries(
        Object.entries(next.data)
          .filter(([, v]) => typeof v === "number")
          .map(([k, v]) => [k, String(v)]),
      ),
    );
    setNote(next.note ?? generated ?? "");
    setNoteEdited(next.note !== null);
  };
  const baseOn = (r: Saved | null) => {
    base.current = { revision: r?.revision ?? 0, signature: signature(draftOf(r)), lost: [] };
  };
  const decided = () => {
    undecided.current = false;
    setConflict(null);
    setRefused(false);
  };
  const show = (r: Saved | null) => {
    baseOn(r);
    fill(draftOf(r), r?.generated_note);
    decided();
  };
  useEffect(() => {
    if (loaded.current || !rec.data) return;
    loaded.current = true;
    show(rec.data.record);
  }, [rec.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useAutosave<Draft>(
    async (value) => {
      const mine = signature(value);
      while (mine !== base.current.signature || base.current.lost.length) {
        const { revision, lost } = base.current;
        try {
          const saved = await apiFetch<Saved>(path, {
            method: "PUT",
            body: { data: value.data, note_text: value.note, expected_revision: revision },
          });
          base.current = { revision: saved.revision, signature: mine, lost: [] };
          // A read that waits for the connection keeps its old copy, which the next visit would show.
          qc.setQueryData<{ record: Saved | null }>(["pulse-bp", id], (old) =>
            old && (old.record?.revision ?? 0) < saved.revision ? { record: saved } : undefined,
          );
        } catch (e: any) {
          if (e.status !== 409) {
            if (!e.status || e.status >= 500) lost.push(mine);
            throw e;
          }
          const now = await enc.refetch();
          if (isLockedStatus(now.data?.encounter?.status)) throw e;
          const { record: newest } = await apiFetch<{ record: Saved | null }>(path);
          // The doctor has chosen a version in the meantime; that one is saved next.
          if (base.current.revision !== revision) return;
          if (!newest) throw e;
          if ([mine, ...lost].includes(signature(draftOf(newest)))) {
            // Our own earlier save, whose answer never came: the changes since then go on top of it.
            baseOn(newest);
          } else {
            setConflict(newest);
            throw Object.assign(new Error(CHANGED), { status: 409 });
          }
        }
      }
      qc.invalidateQueries({ queryKey: ["clinical-encounter", id] });
    },
    700,
    locked,
    {
      record,
      label: "Pulse & BP",
      hub: id,
      href: `/history/${id}/pulse-bp`,
      ready: !!rec.data,
      // The examination may have been changed elsewhere since this was typed; the saved version is then shown beside it.
      restore: (left) => (left.revision === base.current.revision ? fill(left) : false),
    },
  );
  const { lost } = save;
  const settled = useRef<typeof lost>(null); // the refused change that the doctor has decided about
  const store = () => {
    settled.current = lost;
    save.schedule(draft.current); // takes the place of the change that is still waiting
  };
  const loadSaved = (theirs: Saved | null) => {
    show(theirs);
    store();
  };
  const kept = useFailedSaves(id).find((u) => u.record === record); // gone once it is saved or discarded
  useEffect(() => {
    if (!lost || lost === settled.current) return;
    if (locked) {
      // It is stored after all when only the answer of its save was lost. The record at hand may be old: read it again.
      rec.refetch({ throwOnError: true }).then(
        ({ data: now }) => {
          if (!now || !kept || signature(kept.value as Draft) !== signature(draftOf(now.record))) return;
          show(now.record);
          save.dismiss(kept.value as Draft);
        },
        () => {}, // not known: it stays kept
      );
      return;
    }
    const compare = (stored: Saved | null) => {
      baseOn(stored);
      setConflict(stored);
      setRefused(!stored);
    };
    undecided.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- kept outside the form until the encounter is unlocked
    fill(lost.value);
    compare(rec.data?.record ?? null);
    void rec.refetch().then(({ data: now }) => {
      if (!undecided.current) return;
      const newest = now?.record ?? null;
      if (signature(draft.current) === signature(draftOf(newest))) loadSaved(newest);
      else compare(newest);
    });
  }, [lost, locked]); // eslint-disable-line react-hooks/exhaustive-deps

  const unsaved =
    !!conflict ||
    refused ||
    save.state === "saving" ||
    save.state === "error" ||
    Object.values(texts).some((t) => notANumber(t));
  useEffect(() => {
    // Stored elsewhere since this form was filled, and nothing typed here would be lost.
    if (!unsaved && rec.data && (rec.data.record?.revision ?? 0) > base.current.revision) show(rec.data.record);
  }, [rec.data, unsaved]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (next: Partial<Draft>) => {
    draft.current = { ...draft.current, ...next, revision: base.current.revision };
    if (next.data) setData(next.data);
    if (conflict || refused) save.amend(draft.current);
    else save.schedule(draft.current);
  };
  const keepMine = (theirs: Saved | null) => {
    baseOn(theirs);
    decided();
    store();
  };

  // Live calculations and the generated note; the server is the single source of truth for both.
  const ready = !!rec.data;
  const sex = enc.data?.patient?.sex;
  useEffect(() => {
    if (!ready) return;
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const p = await apiFetch<any>("/clinical/pulse-bp/preview", {
          method: "POST",
          body: { data, age: typeof age === "number" ? age : undefined, sex: sex || undefined },
        });
        if (!current) return;
        setLive(p.calculations);
        setLiveErr(null);
        if (!noteEdited && !locked) setNote(p.generated_note); // a locked note stays as it was saved
      } catch (e: any) {
        if (current) setLiveErr(e.message);
      }
    }, 700);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [ready, data, noteEdited, age, sex, locked]);

  const setVal = (k: string, v: any) => change({ data: { ...draft.current.data, [k]: v } });
  if (!spec.data || !rec.data) {
    const failed = [spec, rec].filter((q) => q.isError);
    return (
      <View style={styles.container}>
        <AppHeader title="Pulse & BP" onBack={() => backOrHub(router, id)} />
        {failed.length ? (
          <LoadError
            what="the examination"
            error={failed[0].error}
            onRetry={() => failed.forEach((q) => q.refetch())}
            retrying={failed.some((q) => q.isFetching)}
          />
        ) : (
          <Loading />
        )}
      </View>
    );
  }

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
              // Text that is not a number must not wipe the value: blank means "not examined".
              if (!notANumber(t)) setVal(f.key, t.trim() === "" ? null : Number(t));
            }}
          />
          {notANumber(texts[f.key]) ? (
            <Text style={styles.err} accessibilityRole="alert" testID={`pbp-not-number-${f.key}`}>
              Not a number, so it is not saved. The value stays {v ?? "blank"}.
            </Text>
          ) : null}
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

  const notStored =
    locked && lost && kept
      ? unsavedLines(
          kept.value as Draft,
          rec.data.record,
          spec.data.sections.flatMap((s: any) => s.fields),
        )
      : "";
  const c = live || {};
  const cfl = c.calc_flags || {};
  return (
    <View style={styles.container}>
      <AppHeader
        title="Pulse & BP"
        subtitle="Blank = not examined — never documented as normal"
        onBack={() => backOrHub(router, id)}
        right={
          <SaveStatus
            state={conflict || refused ? "error" : save.state}
            onRetry={locked || conflict || refused ? undefined : save.flush}
          />
        }
        testID="pbp-header"
      />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: insets.bottom + 40 }}
        >
          {locked ? <LockNotice status={enc.data.encounter.status} /> : null}
          {notStored ? <UnsavedNotice text={notStored} /> : null}
          {refused && !locked ? (
            <Card testID="pbp-refused" style={{ gap: spacing.sm }}>
              <View style={styles.warn} accessibilityRole="alert">
                <Icon name="alert-triangle" size={14} color={colors.error} />
                <Text style={styles.warnText}>
                  What you entered is not saved, because the encounter was locked first. No examination is stored.
                </Text>
              </View>
              <Button title="Save it with this addendum" onPress={() => keepMine(null)} testID="pbp-keep-mine" />
              <Button title="Discard it" variant="secondary" onPress={() => loadSaved(null)} testID="pbp-discard" />
            </Card>
          ) : null}
          {conflict && !locked ? (
            <Card testID="pbp-conflict" style={{ gap: spacing.sm }}>
              <View style={styles.warn} accessibilityRole="alert">
                <Icon name="alert-triangle" size={14} color={colors.error} />
                <Text style={styles.warnText}>
                  This examination was changed elsewhere. What you entered is not saved. Choose which version to keep.
                </Text>
              </View>
              <Text style={styles.label}>
                Saved version (
                {[conflict.created_at && formatDateTime(conflict.created_at), conflict.examiner_name]
                  .filter(Boolean)
                  .join(", ") || `revision ${conflict.revision}`}
                )
              </Text>
              <Text style={styles.calc} selectable>
                {conflict.note_text || conflict.generated_note || "No findings recorded"}
              </Text>
              <Button title="Keep mine" onPress={() => keepMine(conflict)} testID="pbp-keep-mine" />
              <Button
                title="Load the saved version"
                variant="secondary"
                onPress={() => loadSaved(conflict)}
                testID="pbp-load-saved"
              />
            </Card>
          ) : null}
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
                    change({ note: t });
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
                  {noteEdited && !locked ? (
                    <Button
                      title="Regenerate"
                      icon="refresh-cw"
                      variant="ghost"
                      style={{ flex: 1 }}
                      onPress={() => {
                        setNoteEdited(false);
                        change({ note: null });
                      }}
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
