import { useEffect, useMemo, useRef, useState } from "react";
import { View, Text, ScrollView, KeyboardAvoidingView, Platform, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { AppHeader, Badge, Button, Card, Chip, Field, Loading } from "@/components/ui";
import { useToast } from "@/components/toast";
import { stateLabel, STATES, ProgressBar, PrototypeNote, SaveStatus, SaveState } from "@/features/history";
import { LoadError } from "@/features/encounters/LoadError";
import { backOrHub } from "@/features/history/back";
import { isLockedStatus, LockNotice } from "@/features/history/lock";
import {
  currentSession,
  dropUnsaved,
  keepUnsaved,
  savesSettled,
  takeUnsaved,
  unsavedChanged,
  type Unsaved,
} from "@/features/history/saves";
import { DurationInput } from "@/components/DurationInput";

const asText = (v: any) => (v != null && typeof v !== "object" ? String(v) : "");

type Resp = { state: string; value?: any; notes?: string | null; revision?: number };

/** Two answers with the same signature are stored as the same record. */
const signature = (r: Resp) =>
  JSON.stringify([r.state, r.state === "positive" ? (r.value ?? null) : null, r.notes || null]);
const describe = (r?: Resp) => {
  if (!r) return "none";
  const v = r.value;
  const value =
    v && typeof v === "object" && "amount" in v ? `${v.amount} ${v.unit}` : Array.isArray(v) ? v.join(", ") : asText(v);
  return [stateLabel(r.state), value, r.notes].filter(Boolean).join(", ");
};

export default function ChecklistScreen() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const { id, template } = useLocalSearchParams<{ id: string; template: string }>();
  const toast = useToast();
  const record = `checklist/${id}/${template}`;
  const q = useQuery({
    queryKey: ["clinical-checklists", id],
    queryFn: async () => {
      await savesSettled(record);
      return apiFetch<any>(`/clinical/encounters/${id}/checklists`);
    },
    gcTime: 0, // opened again, it starts from the stored answers and not from an older copy
  });
  // A read of an earlier visit may still be running and bring the answers from before the last saves: read again. Offline
  // the copy at hand is shown until then.
  useEffect(() => void q.refetch(), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [opened, setOpened] = useState(false);
  const ready = opened || q.isFetchedAfterMount || q.isPaused;
  // Once shown, the form stays: the doctor may be typing when the connection returns and the waiting read goes on.
  if (q.data && ready && !opened) setOpened(true);
  const cl = q.data?.checklists?.find((c: any) => c.template_id === template);
  const locked = isLockedStatus(q.data?.status);

  const [resp, setResp] = useState<Record<string, Resp>>({});
  const [save, setSave] = useState<Record<string, SaveState>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [section, setSection] = useState(0);
  const revRef = useRef<Record<string, number>>({}); // latest server revision per item
  const latestRef = useRef<Record<string, Resp>>({}); // the answer on screen per item
  const unsaved = useRef<Record<string, Unsaved<Resp>>>({}); // answers that are not stored yet, per item
  const unanswered = useRef<Record<string, string[]>>({}); // saves that got no reply; the server may have stored them
  const chain = useRef<Record<string, Promise<boolean>>>({}); // serialises saves per item
  const mounted = useRef(true);
  const [session] = useState(currentSession);

  const questionText = (itemId: string): string =>
    cl?.template?.sections?.flatMap((x: any) => x.items).find((x: any) => x.id === itemId)?.text ?? "A question";
  const mark = (itemId: string, state: SaveState, error = "") => {
    setSave((x) => ({ ...x, [itemId]: state }));
    setErrors((x) => ({ ...x, [itemId]: error }));
  };
  function stored(itemId: string, change: Unsaved<Resp>, saved: Resp) {
    revRef.current[itemId] = saved.revision ?? 0;
    delete unanswered.current[itemId];
    dropUnsaved(change);
    if (unsaved.current[itemId] === change) {
      delete unsaved.current[itemId];
      latestRef.current[itemId] = saved;
      setResp((r) => ({ ...r, [itemId]: saved }));
      mark(itemId, "saved");
    }
    qc.invalidateQueries({ queryKey: ["clinical-encounter", id] });
  }

  function send(itemId: string): Promise<boolean> {
    const run = async (): Promise<boolean> => {
      const change = unsaved.current[itemId];
      if (!change) return true; // the save before this one already stored it
      if (session !== currentSession()) return false;
      const next = change.value;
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
        stored(itemId, change, saved);
        return true;
      } catch (e: any) {
        let reason: string = typeof e?.status === "number" ? e.message : "Check your connection and try again.";
        if (e?.status === 409) {
          const now = await apiFetch<any>(`/clinical/encounters/${id}/checklists`).catch(() => null);
          const theirs = now?.checklists?.find((c: any) => c.template_id === template)?.responses?.[itemId];
          if (theirs && !isLockedStatus(now.status) && theirs.revision !== revRef.current[itemId]) {
            const same = signature(theirs);
            revRef.current[itemId] = theirs.revision;
            if (same === signature(next)) {
              stored(itemId, change, theirs);
              return true;
            }
            // Our own earlier save, whose reply never came: this answer goes on top of it.
            if (unanswered.current[itemId]?.includes(same)) return run();
            reason = `It was changed elsewhere to: ${describe(theirs)}. Tap “Not saved” to keep your answer instead.`;
          } else if (mounted.current) void q.refetch(); // locked since this screen loaded
        } else if (!e?.status || e.status >= 500) {
          unanswered.current[itemId] = [...(unanswered.current[itemId] ?? []), signature(next)];
        }
        if (session !== currentSession()) return false; // not a matter for the next doctor
        if (unsaved.current[itemId] !== change) return false; // a newer answer is sent next
        change.failed = true;
        change.refused = e?.status === 409;
        unsavedChanged();
        mark(itemId, "error", reason);
        // The question may be in another section, or this screen may be gone. When the session ended (401), the sign-in
        // page is the message.
        if (e?.status !== 401) toast.show(`“${questionText(itemId)}” is not saved. ${reason}`, "error");
        return false;
      }
    };
    chain.current[itemId] = (chain.current[itemId] ?? Promise.resolve(true)).then(run);
    return chain.current[itemId];
  }

  const hold = (itemId: string, value: Resp, failed: boolean) => {
    const change: Unsaved<Resp> = {
      record,
      part: itemId,
      label: `Checklist question “${questionText(itemId)}”`,
      hub: id,
      href: `/history/${id}/checklist?template=${encodeURIComponent(template)}`,
      value,
      send: () => send(itemId),
      open: mounted.current,
      failed,
      refused: failed,
    };
    latestRef.current[itemId] = value;
    unsaved.current[itemId] = change;
    keepUnsaved(change);
  };

  useEffect(() => {
    if (!cl || !ready) return;
    const stored: Record<string, Resp> = cl.responses || {};
    for (const [k, v] of Object.entries(stored)) {
      // Never over an answer that is not stored yet, nor by a read that started before the last save.
      if (unsaved.current[k] || (v.revision ?? 0) < (revRef.current[k] ?? 0)) continue;
      revRef.current[k] = v.revision ?? 0;
      latestRef.current[k] = v;
    }
    for (const left of takeUnsaved<Resp>(record)) {
      const itemId = left.part!;
      hold(itemId, left.value, true);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- kept outside React while this screen was closed
      mark(itemId, "error", `This answer was not saved earlier. Saved answer: ${describe(stored[itemId])}.`);
    }
    setResp({ ...latestRef.current });
  }, [cl?.template_id, q.dataUpdatedAt, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    mounted.current = true;
    const waiting = unsaved.current;
    return () => {
      mounted.current = false;
      Object.values(waiting).forEach((x) => (x.open = false));
    };
  }, []);

  const sections = cl?.template?.sections || [];
  const visible = (it: any) => !it.show_if || it.show_if.states.includes(resp[it.show_if.item_id]?.state);

  const progress = useMemo(() => {
    const done = (items: any[]) => items.filter((it) => resp[it.id]).length;
    const shown: any[][] = sections.map((x: any) => x.items.filter(visible));
    const required = shown.flat().filter((it) => it.required);
    const per = shown.map((items) => ({ a: done(items), t: items.length }));
    return {
      answered: done(shown.flat()),
      total: shown.flat().length,
      req: required.length,
      reqDone: done(required),
      per,
    };
  }, [resp, sections]); // eslint-disable-line react-hooks/exhaustive-deps

  function persist(itemId: string, next: Resp) {
    if (session !== currentSession()) return; // a field that closes because the session ended
    if (locked) {
      // Text fields save on blur, which can come after the lock: say so instead of dropping the text silently.
      setSave((s) => ({ ...s, [itemId]: "error" }));
      return;
    }
    // Each tap shows at once. Saves of one question run in order with the revision that the save before returned, and
    // send the newest answer, so quick taps never conflict or get lost.
    hold(itemId, next, false);
    setResp((r) => ({ ...r, [itemId]: { ...(r[itemId] || {}), ...next } }));
    mark(itemId, "saving");
    void send(itemId);
  }

  if (!q.data || !ready)
    return (
      <View style={styles.container}>
        <AppHeader title="Checklist" onBack={() => backOrHub(router, id)} />
        {q.error ? (
          <LoadError what="the checklist" error={q.error} onRetry={q.refetch} retrying={q.isFetching} />
        ) : (
          <Loading />
        )}
      </View>
    );
  if (!cl)
    return (
      <View style={styles.container}>
        <AppHeader title="Checklist" onBack={() => backOrHub(router, id)} />
        <Text style={styles.err}>Checklist not found for this encounter.</Text>
      </View>
    );

  const s = sections[section];
  // A question that is hidden by a later answer stays while its own answer is not saved, or nobody could solve that.
  const shown = s?.items.filter((it: any) => visible(it) || save[it.id] === "error");
  return (
    <View style={styles.container}>
      <AppHeader
        title={cl.complaint}
        subtitle={`Template ${cl.template.key} · v${cl.template.version}`}
        onBack={() => backOrHub(router, id)}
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
            label={`${x.title} ${progress.per[i]?.a}/${progress.per[i]?.t}${
              x.items.some((it: any) => save[it.id] === "error") ? " · not saved" : ""
            }`}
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
          {locked ? <LockNotice status={q.data.status} /> : null}
          {shown?.map((it: any) => (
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
          <Button title="Done" onPress={() => backOrHub(router, id)} style={{ flex: 1 }} testID="checklist-done" />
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
  const { show } = useToast();
  // Typed but not saved yet; an absent part shows the saved answer. `from` is the answer the typing started from.
  const [typed, setTyped] = useState<{ value?: string; notes?: string; from?: Resp }>({});
  const [showNotes, setShowNotes] = useState(false);
  const notesOpen = showNotes || !!resp?.notes || typed.notes !== undefined;

  const st = resp?.state;
  const t = item.response_type;
  const latest = () => getLatest() || resp;
  const type = (part: { value?: string; notes?: string }) => setTyped((d) => ({ from: latest(), ...d, ...part }));

  /** What was typed and is not in the latest answer yet. An answer changed elsewhere since then is newer, and wins. */
  const takeTyped = (): { value?: any; notes?: string | null } => {
    const l = latest();
    const parts: { value?: any; notes?: string | null } = {};
    if (typed.value !== undefined && l?.state === "positive") {
      const text = typed.value.trim();
      const value = t === "numeric" && text !== "" && !Number.isNaN(Number(text)) ? Number(text) : text || null;
      if (value !== (l.value ?? null)) parts.value = value;
    }
    if (typed.notes !== undefined && (typed.notes.trim() || null) !== (l?.notes || null))
      parts.notes = typed.notes.trim() || null;
    const newer =
      ("value" in parts && asText(l?.value) !== asText(typed.from?.value)) ||
      ("notes" in parts && (l?.notes || null) !== (typed.from?.notes || null));
    if (!newer) return parts;
    show(`“${item.text}” was changed elsewhere. What you typed is not saved.`, "error");
    return {};
  };
  /** Every save takes along what is typed, so that a tap never drops it. */
  const answer = (change?: { state?: string; value?: any }) => {
    const parts = takeTyped();
    if (change || Object.keys(parts).length) {
      const l = latest();
      const next = { value: l?.value ?? null, notes: l?.notes || null, ...parts, ...change };
      const state = change?.state ?? l?.state ?? "positive";
      onSave({ ...next, state, value: state === "positive" ? next.value : null });
      if (locked) show(`The encounter is locked. What you typed in “${item.text}” is not saved.`, "error");
    }
    if (!locked) setTyped({}); // in a locked encounter it stays visible
  };
  const setValue = (v: any) => answer({ state: "positive", value: v });
  const retry = () => {
    const l = latest();
    if (l) onSave({ state: l.state, value: l.value ?? null, notes: l.notes || null });
  };
  // On a phone the next section, Done and Back can close the field without it losing focus first.
  const leave = useRef(answer);
  useEffect(() => {
    leave.current = answer;
  });
  useEffect(() => () => leave.current(), []);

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
              onPress={() => answer({ state: x.key })}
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
              onCommit={(v) => {
                // It also commits when it goes away, which can be because the answer is no longer Yes.
                const l = latest();
                if (l?.state === "positive" && JSON.stringify(l.value) !== JSON.stringify(v)) setValue(v);
              }}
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
              value={typed.value ?? asText(resp?.value)}
              editable={!locked}
              onChangeText={(value) => type({ value })}
              onBlur={() => answer()}
              keyboardType={t === "numeric" ? "decimal-pad" : "default"}
              placeholder={t === "numeric" ? `Value${item.unit ? ` (${item.unit})` : ""}` : "Details"}
              testID={`q-${item.key}-value`}
            />
          )}
        </View>
      ) : null}

      {notesOpen ? (
        <View style={{ marginTop: spacing.sm }}>
          <Field
            value={typed.notes ?? (resp?.notes || "")}
            editable={!locked && !!st}
            onChangeText={(notes) => type({ notes })}
            onBlur={() => answer()}
            placeholder={st ? "Note (optional)" : "Choose a response first"}
            maxLength={2000}
            testID={`q-${item.key}-notes`}
          />
        </View>
      ) : null}
      <View style={[styles.rowBetween, { marginTop: spacing.xs }]}>
        {!notesOpen && !locked ? (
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
        <SaveStatus state={save} onRetry={locked ? undefined : retry} />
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
