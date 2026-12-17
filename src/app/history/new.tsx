import { useState } from "react";
import { View, Text, ScrollView, KeyboardAvoidingView, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { makeStyles } from "@/theme";
import { spacing, fs } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { AppHeader, Button, Card, Chip, Field, Loading } from "@/components/ui";
import { useToast } from "@/components/toast";
import { SETTINGS, uuid, PrototypeNote } from "@/features/history";

function localNow() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export default function NewStructuredEncounter() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { patientId } = useLocalSearchParams<{ patientId?: string }>();
  const [requestId] = useState(uuid()); // makes double-taps / retries idempotent
  const [setting, setSetting] = useState("OPD");
  const [keys, setKeys] = useState<string[]>([]);
  const [freeText, setFreeText] = useState("");
  const [when, setWhen] = useState(localNow());
  const [context, setContext] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const { data: pres, isLoading } = useQuery({
    queryKey: ["clinical-presentations"],
    queryFn: () => apiFetch<any>("/clinical/presentations"),
  });
  const { data: favs } = useQuery({
    queryKey: ["complaint-favs"],
    queryFn: () => apiFetch<{ complaint_ids: string[] }>("/complaints/favourites"),
  });
  const { data: patient } = useQuery({
    queryKey: ["patient", patientId],
    queryFn: () => apiFetch<any>(`/patients/${patientId}`),
    enabled: !!patientId,
  });

  const create = useMutation({
    mutationFn: () => {
      const parsed = new Date(when.trim().replace(" ", "T"));
      if (isNaN(parsed.getTime())) throw new Error("Enter date/time as YYYY-MM-DD HH:MM");
      const complaints = [
        ...keys.map((k) => ({ presentation_key: k })),
        ...freeText
          .split(";")
          .map((t) => t.trim())
          .filter(Boolean)
          .map((t) => ({ free_text: t })),
      ];
      if (!complaints.length) throw new Error("Select or type at least one presenting complaint");
      return apiFetch<any>("/clinical/encounters", {
        method: "POST",
        body: {
          patient_id: patientId || null,
          setting,
          complaints,
          encounter_at: parsed.toISOString(),
          context: context.trim() || null,
          client_request_id: requestId,
        },
      });
    },
    onSuccess: (e) => {
      qc.invalidateQueries({ queryKey: ["clinical-encounters"] });
      router.replace(`/history/${e.id}`);
    },
    onError: (e: any) => {
      setError(e.message);
      toast.show(e.message || "Couldn't create encounter", "error");
    },
  });

  const p = patient?.patient;
  const all: any[] = pres?.presentations || [];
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

  return (
    <View style={styles.container}>
      <AppHeader
        title="New encounter"
        subtitle={p ? `${p.first_name} ${p.last_name || ""} · ${p.mrn}` : "No patient linked"}
        onBack={() => router.back()}
        testID="history-new-header"
      />
      {isLoading ? (
        <Loading />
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
                {!Object.keys(groups).length ? (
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
          title="Start history"
          icon="arrow-right"
          onPress={() => create.mutate()}
          loading={create.isPending}
          testID="history-create"
        />
      </View>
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
