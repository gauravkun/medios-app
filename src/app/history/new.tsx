import { useRef, useState } from "react";
import { View, Text, ScrollView, KeyboardAvoidingView, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation, useRouter, useLocalSearchParams } from "expo-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { makeStyles } from "@/theme";
import { spacing, fs } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { AppHeader, Button, Card, Chip, EmptyState, Field, Loading } from "@/components/ui";
import { useToast } from "@/components/toast";
import { SETTINGS, uuid, PrototypeNote } from "@/features/history";
import { ConfirmDialog } from "@/features/encounters/ConfirmDialog";
import { errorText, mayBeStored, patientName } from "@/features/encounters/format";
import { LoadError } from "@/features/encounters/LoadError";

function localNow() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Null for anything but a real date and time in the asked form: Date alone reads "12" and 30 February as other days. */
function parseWhen(text: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(text)) return null;
  const date = new Date(text.replace(" ", "T"));
  return date.getDate() === Number(text.slice(8, 10)) ? date : null;
}

export default function NewStructuredEncounter() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const navigation = useNavigation();
  const qc = useQueryClient();
  const toast = useToast();
  const { patientId } = useLocalSearchParams<{ patientId?: string }>();
  // One request id per version of the form. The API answers a repeated id with the encounter it already made. That is
  // right for a double tap or an unchanged retry; after a change it would open the old version as if the new was saved.
  const requestIds = useRef(new Map<string, string>());
  /** Versions sent without a clear answer. */
  const unanswered = useRef(new Set<string>());
  const [setting, setSetting] = useState("OPD");
  const [keys, setKeys] = useState<string[]>([]);
  const [freeText, setFreeText] = useState("");
  const [when, setWhen] = useState(localNow());
  const [context, setContext] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [leaving, setLeaving] = useState(false);

  const presentations = useQuery({
    queryKey: ["clinical-presentations"],
    queryFn: () => apiFetch<any>("/clinical/presentations"),
  });
  const { data: favs } = useQuery({
    queryKey: ["complaint-favs"],
    queryFn: () => apiFetch<{ complaint_ids: string[] }>("/complaints/favourites"),
  });
  const patient = useQuery({
    queryKey: ["patient", patientId],
    queryFn: () => apiFetch<any>(`/patients/${patientId}`),
    enabled: !!patientId,
  });

  const create = useMutation({
    mutationFn: (form: object) => {
      const version = JSON.stringify(form);
      const client_request_id = requestIds.current.get(version) ?? uuid();
      requestIds.current.set(version, client_request_id);
      return apiFetch<any>("/clinical/encounters", { method: "POST", body: { ...form, client_request_id } });
    },
    onSuccess: (e, form) => {
      qc.invalidateQueries({ queryKey: ["clinical-encounters"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      unanswered.current.delete(JSON.stringify(form));
      if (unanswered.current.size)
        toast.show("Started. An earlier try may also be saved: check Unfinished encounters.", "info");
      // Left with the browser's or phone's own back: do not swap the screen the doctor is on by now.
      if (navigation.isFocused()) router.replace(`/history/${e.id}`);
    },
    onError: (e, form) => {
      const text = errorText(e);
      toast.show(text, "error");
      if (!mayBeStored(e)) return setError(text);
      unanswered.current.add(JSON.stringify(form));
      setError(
        `${text} This try may still have been saved. If you change the form before you start again, check Unfinished encounters for a second entry.`,
      );
    },
  });

  const start = () => {
    const refuse = (text: string) => {
      setError(text);
      toast.show(text, "error");
    };
    const parsed = parseWhen(when.trim());
    if (!parsed) return refuse("Enter date/time as YYYY-MM-DD HH:MM");
    const complaints = [
      ...keys.map((k) => ({ presentation_key: k })),
      ...freeText
        .split(";")
        .map((t) => t.trim())
        .filter(Boolean)
        .map((t) => ({ free_text: t })),
    ];
    if (!complaints.length) return refuse("Select or type at least one presenting complaint");
    create.mutate({
      patient_id: patientId,
      setting,
      complaints,
      encounter_at: parsed.toISOString(),
      context: context.trim() || null,
    });
  };

  const p = patient.data?.patient;
  const all: any[] = presentations.data?.presentations || [];
  const byKey = Object.fromEntries(all.map((x) => [x.key, x]));
  const term = search.trim().toLowerCase();
  const matches = (x: any) =>
    !term ||
    x.name.toLowerCase().includes(term) ||
    (x.synonyms || []).some((s: string) => s.toLowerCase().includes(term));
  const pinned = (favs?.complaint_ids || [])
    .map((k) => byKey[k])
    .filter(Boolean)
    .filter(matches);
  const groups: Record<string, any[]> = {};
  all.filter(matches).forEach((x) => {
    (groups[x.category || "General"] ||= []).push(x);
  });
  const toggle = (k: string) => setKeys((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));

  const leave = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)/new-encounter"));
  const typed = !!(freeText.trim() || context.trim());
  const back = () => {
    if (create.isPending) return; // the encounter is being made; it opens in a moment
    if (typed) setLeaving(true);
    else leave();
  };

  return (
    <View style={styles.container}>
      <AppHeader
        title="New encounter"
        subtitle={p ? `${patientName(p)} · ${p.mrn}` : undefined}
        onBack={back}
        testID="history-new-header"
      />
      {!patientId ? (
        // An encounter cannot be completed without a patient, and one cannot be linked later.
        <EmptyState
          icon="user"
          title="Choose a patient first"
          subtitle="Every encounter belongs to a patient."
          cta={<Button title="Choose patient" onPress={() => router.replace("/(tabs)/new-encounter")} />}
          testID="history-new-no-patient"
        />
      ) : presentations.isLoading || patient.isLoading ? (
        <Loading />
      ) : !p ? (
        <LoadError what="the patient" error={patient.error} onRetry={patient.refetch} retrying={patient.isFetching} />
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg, paddingBottom: insets.bottom + 120 }}
          >
            <Card>
              <Text style={styles.label}>Presenting complaint</Text>
              <Field
                placeholder="Search all chief complaints"
                value={search}
                onChangeText={setSearch}
                testID="pc-search"
              />
              {keys.length ? (
                <View style={[styles.wrap, { marginTop: spacing.md }]}>
                  {keys.map((k) => (
                    <Chip
                      key={k}
                      label={`✓ ${byKey[k]?.name || k}`}
                      selected
                      onPress={() => toggle(k)}
                      testID={`pc-selected-${k}`}
                    />
                  ))}
                </View>
              ) : null}
              <ScrollView style={styles.picker} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                {pinned.length ? (
                  <View style={styles.group}>
                    <Text style={styles.groupTitle}>★ Pinned</Text>
                    <View style={styles.wrap}>
                      {pinned.map((x: any) => (
                        <Chip
                          key={`f-${x.key}`}
                          label={x.name}
                          selected={keys.includes(x.key)}
                          onPress={() => toggle(x.key)}
                          testID={`pc-fav-${x.key}`}
                        />
                      ))}
                    </View>
                  </View>
                ) : null}
                {Object.entries(groups).map(([cat, list]) => (
                  <View key={cat} style={styles.group}>
                    <Text style={styles.groupTitle}>
                      {cat} ({list.length})
                    </Text>
                    <View style={styles.wrap}>
                      {list.map((x: any) => (
                        <Chip
                          key={x.key}
                          label={x.name}
                          selected={keys.includes(x.key)}
                          onPress={() => toggle(x.key)}
                          testID={`pc-${x.key}`}
                        />
                      ))}
                    </View>
                  </View>
                ))}
                {!presentations.data ? (
                  <LoadError
                    what="the complaint list"
                    error={presentations.error}
                    onRetry={presentations.refetch}
                    retrying={presentations.isFetching}
                  />
                ) : !Object.keys(groups).length ? (
                  <Text style={styles.hint}>No match — add it as free text below.</Text>
                ) : null}
              </ScrollView>
              <View style={{ marginTop: spacing.md }}>
                <Field
                  label="Other complaint (free text, separate with ;)"
                  placeholder="e.g. Left knee swelling"
                  value={freeText}
                  onChangeText={setFreeText}
                  maxLength={300}
                  testID="pc-free-text"
                />
              </View>
              <Text style={styles.hint}>
                Free-text complaints are kept as written — they are not forced into a category.
              </Text>
            </Card>

            <Card>
              <Text style={styles.label}>Clinical setting</Text>
              <View style={styles.wrap}>
                {SETTINGS.map((s) => (
                  <Chip
                    key={s}
                    label={s}
                    selected={setting === s}
                    onPress={() => setSetting(s)}
                    testID={`setting-${s}`}
                  />
                ))}
              </View>
            </Card>

            <Card style={{ gap: spacing.md }}>
              <Field
                label="Encounter date / time"
                value={when}
                onChangeText={setWhen}
                placeholder="YYYY-MM-DD HH:MM"
                testID="enc-when"
              />
              <Field
                label="Initial context (optional)"
                value={context}
                onChangeText={setContext}
                multiline
                maxLength={4000}
                placeholder="e.g. Referred from GP, brought by family"
                style={{ minHeight: 90, textAlignVertical: "top" }}
                testID="enc-context"
              />
            </Card>

            <PrototypeNote />
            {error ? (
              <Text style={styles.error} testID="history-new-error">
                {error}
              </Text>
            ) : null}
          </ScrollView>
        </KeyboardAvoidingView>
      )}
      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Button
          title="Start encounter"
          icon="arrow-right"
          onPress={start}
          disabled={!p}
          loading={create.isPending}
          testID="history-create"
        />
      </View>
      <ConfirmDialog
        visible={leaving}
        title="Leave without starting?"
        body="What you typed here has not been saved and will be lost."
        confirmLabel="Leave"
        busy={create.isPending}
        onConfirm={() => {
          setLeaving(false);
          leave();
        }}
        onCancel={() => setLeaving(false)}
      />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  label: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700", marginBottom: spacing.md },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  hint: { color: colors.muted, fontSize: fs.sm, marginTop: spacing.sm },
  picker: { maxHeight: 340, marginTop: spacing.md },
  group: { marginBottom: spacing.md, gap: spacing.sm },
  groupTitle: {
    color: colors.onSurfaceSecondary,
    fontSize: fs.sm,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  error: { color: colors.error, fontSize: fs.base, fontWeight: "600" },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    backgroundColor: colors.surface,
  },
}));
