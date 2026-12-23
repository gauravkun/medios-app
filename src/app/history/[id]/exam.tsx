import { useState } from "react";
import { View, Text, ScrollView, KeyboardAvoidingView, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { makeStyles } from "@/theme";
import { spacing, fs } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { AppHeader, Badge, Button, Card, Chip, Field, Loading } from "@/components/ui";
import { AskBeforeLeaving } from "@/components/AskBeforeLeaving";
import { useToast } from "@/components/toast";
import { mayBeStored } from "@/features/encounters/format";
import { LoadError } from "@/features/encounters/LoadError";
import { UnsavedNotice } from "@/features/history";
import { backOrHub } from "@/features/history/back";
import { isLockedStatus, LockNotice } from "@/features/history/lock";
import { currentSession } from "@/features/history/saves";

const SYSTEMS = [
  ["general", "General"],
  ["cardiovascular", "Cardiovascular"],
  ["respiratory", "Respiratory"],
  ["abdomen", "Abdomen"],
  ["neurological", "Neurological"],
  ["musculoskeletal", "Musculoskeletal"],
  ["skin", "Skin"],
  ["ent", "ENT"],
  ["other", "Other"],
];
const label = (k: string) => SYSTEMS.find((s) => s[0] === k)?.[1] || k;

export default function ExamFindings() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [system, setSystem] = useState("general");
  const [text, setText] = useState("");
  const [maybeStored, setMaybeStored] = useState<{ system: string; text: string } | null>(null); // sent, but there was no clear answer
  const [session] = useState(currentSession);
  const q = useQuery({
    queryKey: ["clinical-findings", id],
    queryFn: () => apiFetch<any>(`/clinical/encounters/${id}/findings`),
  });
  const enc = useQuery({
    queryKey: ["clinical-encounter", id],
    queryFn: () => apiFetch<any>(`/clinical/encounters/${id}`),
  });
  const locked = isLockedStatus(enc.data?.encounter?.status);
  const done = () => {
    qc.invalidateQueries({ queryKey: ["clinical-findings", id] });
    qc.invalidateQueries({ queryKey: ["clinical-encounter", id] });
  };
  const add = useMutation({
    mutationFn: (body: { system: string; text: string }) =>
      apiFetch(`/clinical/encounters/${id}/findings`, { method: "POST", body }),
    onSuccess: (_, body) => {
      setText((t) => (t.trim() === body.text ? "" : t)); // not what was typed while this was saved
      setMaybeStored(null);
      done();
      toast.show("Finding saved", "success");
    },
    onError: (e: any, body) => {
      // Signed out: the sign-in page says enough, and the next doctor must not read it.
      if (e?.status === 401 || session !== currentSession()) return;
      if (!mayBeStored(e)) return toast.show(e.message, "error");
      setMaybeStored(body);
      done();
      toast.show(
        "No clear answer: the finding may already be saved. Check the list before you save it again.",
        "error",
      );
    },
  });
  const retract = useMutation({
    mutationFn: (fid: string) =>
      apiFetch(`/clinical/encounters/${id}/findings/${fid}/retract`, {
        method: "POST",
        body: { reason: "Entered in error" },
      }),
    onSuccess: done,
    onError: (e: any) => toast.show(e.message, "error"),
  });

  const read = q.isSuccess && !q.isPaused; // the newest list arrived, so an empty one means that nothing is recorded
  const rows = q.data?.findings || [];
  const unclear = text.trim() === maybeStored?.text && system === maybeStored.system;
  return (
    <View style={styles.container}>
      <AppHeader
        title="Examination findings"
        subtitle="Free text, stored exactly as written"
        onBack={() => backOrHub(router, id)}
        testID="exam-header"
      />
      <AskBeforeLeaving
        when={!locked && !!text.trim()}
        text={
          unclear
            ? "It is not clear whether the finding you typed was saved. Check the list."
            : "The finding you typed is not saved."
        }
        unclear={unclear}
      />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: insets.bottom + 40 }}
        >
          {enc.isLoading ? null : locked ? (
            <>
              <LockNotice status={enc.data.encounter.status} />
              {text.trim() ? <UnsavedNotice text={text} /> : null}
            </>
          ) : (
            <Card style={{ gap: spacing.md }}>
              <View style={styles.wrap}>
                {SYSTEMS.map(([k, l]) => (
                  <Chip
                    key={k}
                    label={l}
                    selected={system === k}
                    onPress={() => setSystem(k)}
                    testID={`exam-sys-${k}`}
                  />
                ))}
              </View>
              <Field
                value={text}
                onChangeText={setText}
                multiline
                maxLength={4000}
                placeholder="e.g. Chest clear, no added sounds"
                style={{ minHeight: 90, textAlignVertical: "top" }}
                testID="exam-text"
              />
              <Button
                title="Save finding"
                icon="plus"
                onPress={() => add.mutate({ system, text: text.trim() })}
                disabled={!text.trim()}
                loading={add.isPending}
                testID="exam-save"
              />
            </Card>
          )}
          {q.isLoading ? (
            <Loading />
          ) : !read ? (
            <LoadError what="the examination findings" error={q.error} onRetry={q.refetch} retrying={q.isFetching} />
          ) : rows.length === 0 ? (
            <Text style={styles.muted}>No examination findings recorded — not the same as a normal examination.</Text>
          ) : null}
          {rows.map((f: any) => (
            <Card key={f.id} testID={`exam-row-${f.id}`}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.sys}>{label(f.key)}</Text>
                  <Text style={[styles.body, f.status !== "active" && styles.strike]}>{f.detail}</Text>
                </View>
                {f.status !== "active" ? (
                  <Badge label="Entered in error" tone="danger" />
                ) : !locked ? (
                  <Button
                    title="Mark error"
                    variant="ghost"
                    style={{ height: 44 }}
                    onPress={() => retract.mutate(f.id)}
                    testID={`exam-retract-${f.id}`}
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
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  sys: { color: colors.muted, fontSize: fs.sm, fontWeight: "700", textTransform: "uppercase" },
  body: { color: colors.onSurface, fontSize: fs.base },
  muted: { color: colors.muted, fontSize: fs.sm },
  strike: { textDecorationLine: "line-through", color: colors.muted },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
}));
