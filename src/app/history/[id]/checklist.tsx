import { useEffect, useMemo, useRef, useState } from "react";
import { View, Text, ScrollView, KeyboardAvoidingView, Platform, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { AppHeader, Badge, Button, Card, Chip, Field, Loading } from "@/components/ui";
import { STATES, ProgressBar, PrototypeNote, SaveStatus, SaveState } from "@/features/history";
import { DurationInput } from "@/components/DurationInput";

type Resp = { state: string; value?: any; notes?: string | null; revision?: number };

export default function ChecklistScreen() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const { id, template } = useLocalSearchParams<{ id: string; template: string }>();
  const q = useQuery({
    queryKey: ["clinical-checklists", id],
    queryFn: () => apiFetch<any>(`/clinical/encounters/${id}/checklists`),
  });
  const cl = q.data?.checklists?.find((c: any) => c.template_id === template);
  const locked = !!q.data && ["completed", "closed"].includes(q.data.status);

  const [resp, setResp] = useState<Record<string, Resp>>({});
  const [save, setSave] = useState<Record<string, SaveState>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [section, setSection] = useState(0);
  const revRef = useRef<Record<string, number>>({}); // latest server revision per item
  const latestRef = useRef<Record<string, Resp>>({}); // latest local answer per item
  const chain = useRef<Record<string, Promise<void>>>({}); // serialises saves per item
  const seq = useRef<Record<string, number>>({});

  useEffect(() => {
    if (!cl) return;
    const r = cl.responses || {};
    setResp(r);
    Object.entries(r).forEach(([k, v]: any) => {
      revRef.current[k] = v.revision;
      latestRef.current[k] = v;
    });
  }, [cl?.template_id, q.dataUpdatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const sections = cl?.template?.sections || [];
  const visible = (it: any) => !it.show_if || it.show_if.states.includes(resp[it.show_if.item_id]?.state);

  const progress = useMemo(() => {
    let answered = 0,
      total = 0,
      req = 0,
      reqDone = 0;
    const per = sections.map((s: any) => {
      let a = 0,
        t = 0;
      s.items.filter(visible).forEach((it: any) => {
        t++;
        if (resp[it.id]) a++;
        if (it.required) {
          req++;
          if (resp[it.id]) reqDone++;
        }
      });
      answered += a;
      total += t;
      return { a, t };
    });
    return { answered, total, req, reqDone, per };
  }, [resp, sections]); // eslint-disable-line react-hooks/exhaustive-deps

  function persist(itemId: string, next: Resp) {
    // Optimistic + serialised: each tap shows immediately; saves for one question run in order
    // using the revision returned by the previous save, so quick taps never conflict or get lost.
    const mine = (seq.current[itemId] || 0) + 1;
    seq.current[itemId] = mine;
    latestRef.current[itemId] = next;
    setResp((r) => ({ ...r, [itemId]: { ...(r[itemId] || {}), ...next } }));
    setSave((s) => ({ ...s, [itemId]: "saving" }));
    setErrors((e) => ({ ...e, [itemId]: "" }));
    chain.current[itemId] = (chain.current[itemId] || Promise.resolve()).then(async () => {
      if (seq.current[itemId] !== mine) return; // superseded by a newer tap
      try {
        const saved = await apiFetch<any>(`/clinical/encounters/${id}/responses/${encodeURIComponent(itemId)}`, {
          method: "PUT",
          body: {
            state: next.state,
            value: next.state === "positive" ? (next.value ?? null) : null,
            notes: next.notes || null,
            expected_revision: revRef.current[itemId] ?? 0,
          },
        });
        revRef.current[itemId] = saved.revision;
        if (seq.current[itemId] === mine) {
          setResp((r) => ({ ...r, [itemId]: saved }));
          setSave((s) => ({ ...s, [itemId]: "saved" }));
        }
        qc.invalidateQueries({ queryKey: ["clinical-encounter", id] });
      } catch (e: any) {
        setSave((s) => ({ ...s, [itemId]: "error" }));
        setErrors((x) => ({ ...x, [itemId]: e.message }));
        if (e.status === 409) q.refetch();
      }
    });
  }

  if (q.isLoading)
    return (
      <View style={styles.container}>
        <AppHeader title="Checklist" onBack={() => router.back()} />
        <Loading />
      </View>
    );
  if (!cl)
    return (
      <View style={styles.container}>
        <AppHeader title="Checklist" onBack={() => router.back()} />
        <Text style={styles.err}>Checklist not found for this encounter.</Text>
      </View>
    );

  const s = sections[section];
  return (
    <View style={styles.container}>
      <AppHeader
        title={cl.complaint}
        subtitle={`Template ${cl.template.key} · v${cl.template.version}`}
        onBack={() => router.back()}
        testID="checklist-header"
      />
      <View style={styles.progressWrap}>
        <View style={styles.rowBetween}>
          <Text style={styles.progressText} testID="checklist-progress">
            {progress.answered}/{progress.total} answered · required {progress.reqDone}/{progress.req}
          </Text>
          {locked ? <Badge label="Locked" tone="neutral" /> : null}
        </View>
        <ProgressBar value={progress.answered} total={progress.total} />
        <Text style={styles.hintSm}>Progress counts recorded responses — not whether findings are normal.</Text>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabs}
        contentContainerStyle={{ gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}
      >
        {sections.map((x: any, i: number) => (
          <Chip
            key={x.id}
            label={`${x.title} ${progress.per[i]?.a}/${progress.per[i]?.t}`}
            selected={i === section}
            onPress={() => setSection(i)}
            testID={`section-tab-${i}`}
          />
        ))}
      </ScrollView>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: insets.bottom + 110 }}
        >
          {s?.items.filter(visible).map((it: any) => (
            <Question
              key={it.id}
              item={it}
              resp={resp[it.id]}
              save={save[it.id] || "idle"}
              error={errors[it.id]}
              locked={locked}
              getLatest={() => latestRef.current[it.id]}
              onSave={(next) => persist(it.id, next)}
            />
          ))}
          {section === sections.length - 1 ? <PrototypeNote text={cl.template.clinical_validation} /> : null}
        </ScrollView>
      </KeyboardAvoidingView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Button
          title="Previous"
          variant="secondary"
          onPress={() => setSection((x) => Math.max(0, x - 1))}
          disabled={section === 0}
          style={{ flex: 1 }}
          testID="section-prev"
        />
        {section < sections.length - 1 ? (
          <Button
            title="Next section"
            onPress={() => setSection((x) => x + 1)}
            style={{ flex: 1 }}
            testID="section-next"
          />
        ) : (
          <Button title="Done" onPress={() => router.back()} style={{ flex: 1 }} testID="checklist-done" />
        )}
      </View>
    </View>
  );
}

function Question({
  item,
  resp,
  save,
  error,
  locked,
  onSave,
  getLatest,
}: {
  item: any;
  resp?: Resp;
  save: SaveState;
  error?: string;
  locked: boolean;
  onSave: (r: Resp) => void;
  getLatest: () => Resp | undefined;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const asText = (v: any) => (v != null && typeof v !== "object" ? String(v) : "");
  const [text, setText] = useState(asText(resp?.value));
  const [notes, setNotes] = useState(resp?.notes || "");
  const [showNotes, setShowNotes] = useState(!!resp?.notes);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync editable draft from server data
    setText(asText(resp?.value));
    setNotes(resp?.notes || "");
  }, [resp?.revision]); // eslint-disable-line react-hooks/exhaustive-deps

  const st = resp?.state;
  const t = item.response_type;
  const latest = () => getLatest() || resp;
  const base = () => {
    const l = latest();
    return { state: l?.state || "positive", value: l?.value ?? null, notes: l?.notes || null };
  };
  const setValue = (v: any) => onSave({ ...base(), state: "positive", value: v });
  const retry = () => {
    const l = latest();
    if (l) onSave({ state: l.state, value: l.value ?? null, notes: l.notes || null });
  };

  return (
    <Card testID={`q-${item.key}`}>
      <View style={styles.rowBetween}>
        <Text style={styles.qText}>{item.text}</Text>
        {item.required ? <Badge label="Required" tone="warning" /> : <Badge label="Optional" tone="neutral" />}
      </View>
      {item.help ? <Text style={styles.hintSm}>{item.help}</Text> : null}
      <View style={styles.states}>
        {STATES.map((x) => {
          const on = st === x.key;
          const known = x.key === "positive" || x.key === "negative";
          return (
            <Pressable
              key={x.key}
              disabled={locked}
              onPress={() => onSave({ ...base(), state: x.key, value: x.key === "positive" ? base().value : null })}
              style={[
                styles.stateBtn,
                on &&
                  (x.key === "positive" ? styles.stateYes : x.key === "negative" ? styles.stateNo : styles.stateOther),
              ]}
              testID={`q-${item.key}-${x.key}`}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              aria-pressed={on}
              accessibilityLabel={x.label}
            >
              <Text style={[styles.stateText, on && (known ? styles.stateTextOn : styles.stateTextOther)]}>
                {x.short}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {st === "positive" && t !== "state_only" ? (
        <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
          {t === "single_select" ? (
            <View style={styles.wrap}>
              {item.options.map((o: any) => (
                <Chip
                  key={o.id}
                  label={o.label}
                  selected={resp?.value === o.label}
                  onPress={() => !locked && setValue(o.label)}
                  testID={`q-${item.key}-opt-${o.display_order}`}
                />
              ))}
            </View>
          ) : t === "multi_select" ? (
            <View style={styles.wrap}>
              {item.options.map((o: any) => {
                const cur: string[] = Array.isArray(resp?.value) ? resp!.value : [];
                const on = cur.includes(o.label);
                return (
                  <Chip
                    key={o.id}
                    label={o.label}
                    selected={on}
                    testID={`q-${item.key}-opt-${o.display_order}`}
                    onPress={() => {
                      if (locked) return;
                      const lv = latest()?.value;
                      const now: string[] = Array.isArray(lv) ? lv : [];
                      const next = now.includes(o.label) ? now.filter((x) => x !== o.label) : [...now, o.label];
                      setValue(next.length ? next : null);
                    }}
                  />
                );
              })}
            </View>
          ) : t === "duration" ? (
            <DurationInput
              value={resp?.value}
              disabled={locked}
              onCommit={(v) => setValue(v)}
              testID={`q-${item.key}-duration`}
            />
          ) : t === "severity" ? (
            <View style={styles.wrap}>
              {Array.from({ length: 11 }, (_, n) => (
                <Chip
                  key={n}
                  label={String(n)}
                  selected={resp?.value === n}
                  onPress={() => !locked && setValue(n)}
                  testID={`q-${item.key}-sev-${n}`}
                />
              ))}
            </View>
          ) : (
            <Field
              value={text}
              editable={!locked}
              onChangeText={setText}
              onBlur={() => {
                const v = t === "numeric" ? (text.trim() === "" ? null : Number(text)) : text.trim() || null;
                if (v !== (resp?.value ?? null)) setValue(t === "numeric" && Number.isNaN(v) ? text : v);
              }}
              keyboardType={t === "numeric" ? "decimal-pad" : "default"}
              placeholder={t === "numeric" ? `Value${item.unit ? ` (${item.unit})` : ""}` : "Details"}
              testID={`q-${item.key}-value`}
            />
          )}
        </View>
      ) : null}

      {showNotes ? (
        <View style={{ marginTop: spacing.sm }}>
          <Field
            value={notes}
            editable={!locked && !!st}
            onChangeText={setNotes}
            onBlur={() =>
              st &&
              (notes.trim() || null) !== (resp?.notes || null) &&
              onSave({ ...base(), notes: notes.trim() || null })
            }
            placeholder={st ? "Note (optional)" : "Choose a response first"}
            maxLength={2000}
            testID={`q-${item.key}-notes`}
          />
        </View>
      ) : null}
      <View style={[styles.rowBetween, { marginTop: spacing.xs }]}>
        {!showNotes && !locked ? (
          <Pressable
            onPress={() => setShowNotes(true)}
            hitSlop={8}
            style={styles.noteBtn}
            testID={`q-${item.key}-add-note`}
          >
            <Text style={[styles.link, { color: colors.info }]}>+ Note</Text>
          </Pressable>
        ) : (
          <View />
        )}
        <SaveStatus state={save} onRetry={retry} />
      </View>
      {error ? <Text style={styles.err}>{error}</Text> : null}
    </Card>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  err: { color: colors.error, fontSize: fs.sm, marginTop: spacing.xs, paddingHorizontal: 2 },
  progressWrap: { backgroundColor: colors.surface, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, gap: 6 },
  progressText: { color: colors.onSurface, fontSize: fs.base, fontWeight: "700" },
  tabs: { flexGrow: 0, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.divider },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  qText: { flex: 1, color: colors.onSurface, fontSize: fs.lg, fontWeight: "600" },
  hintSm: { color: colors.muted, fontSize: fs.sm, marginTop: 2 },
  states: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: spacing.md },
  stateBtn: {
    minHeight: 44,
    minWidth: 64,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.surfaceTertiary,
    alignItems: "center",
    justifyContent: "center",
    flexGrow: 1,
  },
  stateYes: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  stateNo: { backgroundColor: colors.onSurfaceTertiary, borderColor: colors.onSurfaceTertiary },
  // Unknown / Not asked / N/A / Unable: deliberately different from Yes and No
  stateOther: { backgroundColor: colors.brandSecondary, borderColor: colors.info, borderStyle: "dashed" },
  stateText: { color: colors.onSurfaceTertiary, fontSize: fs.base, fontWeight: "600" },
  stateTextOn: { color: colors.onBrandPrimary },
  stateTextOther: { color: colors.info, fontWeight: "800" },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  noteBtn: { minHeight: 44, justifyContent: "center" },
  link: { fontSize: fs.sm, fontWeight: "700" },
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
