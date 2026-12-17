import { useState } from "react";
import { View, Text, ScrollView, KeyboardAvoidingView, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { makeStyles } from "@/theme";
import { spacing, fs } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { AppHeader, Badge, Button, Card, Chip, Field, Loading } from "@/components/ui";
import { useToast } from "@/components/toast";
import { STATES, stateLabel } from "@/features/history";

const DOMAINS = [
  { key: "past_medical", label: "Past medical" },
  { key: "past_surgical", label: "Past surgical" },
  { key: "medications", label: "Medications" },
  { key: "allergies", label: "Allergies" },
  { key: "family", label: "Family" },
  { key: "personal", label: "Personal" },
  { key: "social", label: "Social" },
  { key: "risk_factors", label: "Risk factors" },
  { key: "pregnancy", label: "Pregnancy" },
  { key: "other", label: "Other context" },
];

export default function BackgroundHistory() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [domain, setDomain] = useState("past_medical");
  const [state, setState] = useState("positive");
  const [text, setText] = useState("");

  const q = useQuery({
    queryKey: ["clinical-additional", id],
    queryFn: () => apiFetch<any>(`/clinical/encounters/${id}/additional-history`),
  });
  const enc = useQuery({
    queryKey: ["clinical-encounter", id],
    queryFn: () => apiFetch<any>(`/clinical/encounters/${id}`),
  });
  const locked = ["completed", "closed"].includes(enc.data?.encounter?.status);
  const done = () => {
    qc.invalidateQueries({ queryKey: ["clinical-additional", id] });
    qc.invalidateQueries({ queryKey: ["clinical-encounter", id] });
  };
  const add = useMutation({
    mutationFn: (body: any) => apiFetch(`/clinical/encounters/${id}/additional-history`, { method: "POST", body }),
    onSuccess: () => {
      setText("");
      done();
      toast.show("Saved", "success");
    },
    onError: (e: any) => toast.show(e.message, "error"), // typed text is kept
  });
  const retract = useMutation({
    mutationFn: (hid: string) =>
      apiFetch(`/clinical/encounters/${id}/additional-history/${hid}/retract`, {
        method: "POST",
        body: { reason: "Entered in error" },
      }),
    onSuccess: done,
    onError: (e: any) => toast.show(e.message, "error"),
  });

  const all = q.data?.entries || [];
  const entries = all.filter((e: any) => e.domain === domain);
  const record = q.data?.patient_record || {};
  const recItems =
    domain === "allergies" ? record.allergies || [] : domain === "medications" ? record.medications || [] : [];
  const confirmed = new Set(all.filter((e: any) => e.status === "active").map((e: any) => e.patient_record_ref));
  const count = (k: string) => all.filter((e: any) => e.domain === k && e.status === "active").length;

  return (
    <View style={styles.container}>
      <AppHeader
        title="Background history"
        subtitle="Nothing is required — record what is known"
        onBack={() => router.back()}
        testID="background-header"
      />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabs}
        contentContainerStyle={{ gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}
      >
        {DOMAINS.map((d) => (
          <Chip
            key={d.key}
            label={count(d.key) ? `${d.label} · ${count(d.key)}` : d.label}
            selected={domain === d.key}
            onPress={() => setDomain(d.key)}
            testID={`domain-${d.key}`}
          />
        ))}
      </ScrollView>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: insets.bottom + 40 }}
        >
          {q.isLoading ? <Loading /> : null}
          {recItems.length ? (
            <Card style={{ gap: spacing.sm }} testID="bg-record">
              <Text style={styles.title}>From patient record</Text>
              <Text style={styles.muted}>{q.data?.patient_record_note}</Text>
              {recItems.map((r: any) => (
                <View key={r.ref} style={styles.rowBetween}>
                  <Text style={styles.body}>{r.text}</Text>
                  {confirmed.has(r.ref) ? (
                    <Badge label="Confirmed this visit" tone="success" />
                  ) : !locked ? (
                    <Button
                      title="Confirm"
                      variant="secondary"
                      style={{ height: 44 }}
                      testID={`confirm-${r.ref}`}
                      onPress={() =>
                        add.mutate({
                          domain,
                          state: "positive",
                          text: r.text,
                          source: "patient_record_confirmed",
                          patient_record_ref: r.ref,
                        })
                      }
                    />
                  ) : (
                    <Badge label="Not confirmed" tone="neutral" />
                  )}
                </View>
              ))}
            </Card>
          ) : null}

          {locked ? (
            <Card>
              <Text style={styles.muted}>
                This encounter is {enc.data?.encounter?.status}. Reopen it to add history.
              </Text>
            </Card>
          ) : (
            <Card style={{ gap: spacing.md }}>
              <Text style={styles.title}>Add for this encounter</Text>
              <View style={styles.wrap}>
                {STATES.map((s) => (
                  <Chip
                    key={s.key}
                    label={s.label}
                    selected={state === s.key}
                    onPress={() => setState(s.key)}
                    testID={`bg-state-${s.key}`}
                  />
                ))}
              </View>
              <Field
                value={text}
                onChangeText={setText}
                multiline
                maxLength={2000}
                placeholder={state === "positive" ? "Describe (required)" : "Optional detail"}
                style={{ minHeight: 70, textAlignVertical: "top" }}
                testID="bg-text"
              />
              <Button
                title="Save entry"
                icon="plus"
                onPress={() => add.mutate({ domain, state, text: text.trim() || null })}
                disabled={state === "positive" && !text.trim()}
                loading={add.isPending}
                testID="bg-save"
              />
            </Card>
          )}

          {entries.length === 0 ? (
            <Text style={styles.muted}>Nothing recorded for this section — that is not the same as “none”.</Text>
          ) : null}
          {entries.map((e: any) => (
            <Card key={e.id} testID={`bg-entry-${e.id}`}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[styles.body, e.status !== "active" && styles.strike]}>
                    {e.text || stateLabel(e.state)}
                  </Text>
                  <Text style={styles.muted}>
                    {stateLabel(e.state)} ·{" "}
                    {e.source === "patient_record_confirmed"
                      ? "confirmed from patient record"
                      : "recorded this encounter"}
                  </Text>
                </View>
                {e.status !== "active" ? (
                  <Badge label="Entered in error" tone="danger" />
                ) : !locked ? (
                  <Button
                    title="Mark error"
                    variant="ghost"
                    style={{ height: 44 }}
                    onPress={() => retract.mutate(e.id)}
                    testID={`bg-retract-${e.id}`}
                  />
                ) : null}
              </View>
            </Card>
          ))}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  tabs: { flexGrow: 0, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.divider },
  title: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },
  body: { flex: 1, color: colors.onSurface, fontSize: fs.base, fontWeight: "600" },
  muted: { color: colors.muted, fontSize: fs.sm },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  strike: { textDecorationLine: "line-through", color: colors.muted },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
}));
