import { useState } from "react";
import { View, Text, ScrollView, KeyboardAvoidingView, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { makeStyles } from "@/theme";
import { spacing, fs } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { AppHeader, Button, Chip, Field } from "@/components/ui";
import { useToast } from "@/components/toast";

const TYPES = [
  ["official_guideline", "Official guideline"],
  ["government_guidance", "Government guidance"],
  ["professional_society", "Professional society"],
  ["peer_reviewed_research", "Peer-reviewed research"],
  ["licensed_textbook", "Licensed textbook"],
  ["institutional_protocol", "Institutional protocol"],
];
const JUR = ["India", "International", "Europe", "USA", "UK"];

export default function NewSource() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState<any>({
    key: "",
    title: "",
    publisher: "",
    authors: "",
    source_type: "official_guideline",
    published_date: "",
    edition: "",
    jurisdiction: "India",
    reference: "",
    licence: "",
    permitted_use: "",
  });
  const set = (k: string) => (v: string) => setF((x: any) => ({ ...x, [k]: v }));
  const save = useMutation({
    mutationFn: () =>
      apiFetch<any>("/clinical/knowledge/sources", { method: "POST", body: { ...f, key: f.key.trim().toLowerCase() } }),
    onSuccess: (d: any) => {
      qc.invalidateQueries({ queryKey: ["k-list"] });
      toast.show("Source saved as draft", "success");
      router.replace({ pathname: "/knowledge/record/[entity]/[id]", params: { entity: "sources", id: d.id } });
    },
    onError: (e: any) => toast.show(e.message, "error"),
  });
  return (
    <View style={styles.c}>
      <AppHeader
        title="Add evidence source"
        subtitle="Saved as draft — approval required"
        onBack={() => router.back()}
        testID="k-src-header"
      />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: insets.bottom + 40 }}
        >
          <Field
            label="Short key (lowercase, e.g. icmr_sepsis_2025)"
            value={f.key}
            onChangeText={set("key")}
            autoCapitalize="none"
            testID="k-src-key"
          />
          <Field label="Title" value={f.title} onChangeText={set("title")} testID="k-src-title" />
          <Field
            label="Publisher / organisation"
            value={f.publisher}
            onChangeText={set("publisher")}
            testID="k-src-publisher"
          />
          <Field label="Authors (optional)" value={f.authors} onChangeText={set("authors")} />
          <Text style={styles.label}>Source type</Text>
          <View style={styles.wrap}>
            {TYPES.map(([k, l]) => (
              <Chip
                key={k}
                label={l}
                selected={f.source_type === k}
                onPress={() => set("source_type")(k)}
                testID={`k-src-type-${k}`}
              />
            ))}
          </View>
          <Field
            label="Publication date (YYYY, YYYY-MM or YYYY-MM-DD)"
            value={f.published_date}
            onChangeText={set("published_date")}
            testID="k-src-date"
          />
          <Field label="Edition / version" value={f.edition} onChangeText={set("edition")} />
          <Text style={styles.label}>Jurisdiction</Text>
          <View style={styles.wrap}>
            {JUR.map((j) => (
              <Chip
                key={j}
                label={j}
                selected={f.jurisdiction === j}
                onPress={() => set("jurisdiction")(j)}
                testID={`k-src-jur-${j}`}
              />
            ))}
          </View>
          <Field
            label="URL or bibliographic reference"
            value={f.reference}
            onChangeText={set("reference")}
            autoCapitalize="none"
            testID="k-src-ref"
          />
          <Field label="Licence" value={f.licence} onChangeText={set("licence")} />
          <Field label="Permitted use" value={f.permitted_use} onChangeText={set("permitted_use")} />
          <Button
            title="Save source"
            icon="check"
            onPress={() => save.mutate()}
            loading={save.isPending}
            disabled={!f.key || !f.title || !f.reference}
            testID="k-src-save"
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  c: { flex: 1, backgroundColor: colors.surfaceSecondary },
  label: { color: colors.onSurface, fontSize: fs.base, fontWeight: "600" },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
}));
