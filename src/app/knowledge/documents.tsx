import { useState } from "react";
import { View, Text, ScrollView, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { uploadForm } from "@/lib/upload";
import { Icon } from "@/components/Icon";
import { AppHeader, Button, Card, Chip, Field, Loading, EmptyState } from "@/components/ui";
import { useToast } from "@/components/toast";
import { KStatus, useKMeta } from "@/features/knowledge";

const PRES = ["chest_pain", "fever", "breathlessness"];

export default function KDocuments() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const meta = useKMeta();
  const docs = useQuery({
    queryKey: ["k-docs", ""],
    queryFn: () => apiFetch<any>("/clinical/knowledge/documents"),
    refetchInterval: 5000,
  });
  const sources = useQuery({
    enabled: !!meta.data?.can_review,
    queryKey: ["k-list", "sources", "", ""],
    queryFn: () => apiFetch<any>("/clinical/knowledge/sources"),
  });
  const [src, setSrc] = useState("");
  const [pres, setPres] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);

  const pickAndUpload = async () => {
    const res = await DocumentPicker.getDocumentAsync({
      type: [
        "application/pdf",
        "text/plain",
        "text/markdown",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ],
      copyToCacheDirectory: true,
    });
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    setBusy(true);
    try {
      const d = await uploadForm<any>(
        "/clinical/knowledge/documents",
        { uri: a.uri, name: a.name, mimeType: a.mimeType || undefined },
        { source_key: src, title: title || a.name, presentations: pres.join(","), specialties: "general_medicine" },
      );
      toast.show("Uploaded — extracting text", "success");
      setTitle("");
      qc.invalidateQueries({ queryKey: ["k-docs"] });
      router.push({ pathname: "/knowledge/document/[id]", params: { id: d.id } });
    } catch (e: any) {
      toast.show(e.message, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.c}>
      <AppHeader
        title="Knowledge documents"
        subtitle={`PDF, TXT, MD, DOCX · max ${meta.data?.max_upload_mb ?? 20} MB`}
        onBack={() => router.back()}
        testID="k-docs-header"
      />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: insets.bottom + 40 }}
      >
        {meta.data?.can_review ? (
          <Card style={{ gap: spacing.sm }} testID="k-upload-card">
            <Text style={styles.h}>Upload a document</Text>
            <Text style={styles.label}>Evidence source</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6 }}
              testID="k-up-sources"
            >
              {(sources.data?.items || [])
                .filter((s: any) => !["rejected", "archived"].includes(s.status))
                .map((s: any) => (
                  <Chip
                    key={s.key}
                    label={s.key}
                    selected={src === s.key}
                    onPress={() => setSrc(s.key)}
                    testID={`k-up-src-${s.key}`}
                  />
                ))}
            </ScrollView>
            <Text style={styles.label}>Presentations (optional)</Text>
            <View style={styles.wrap}>
              {PRES.map((p) => (
                <Chip
                  key={p}
                  label={p.replace("_", " ")}
                  selected={pres.includes(p)}
                  onPress={() => setPres(pres.includes(p) ? pres.filter((x) => x !== p) : [...pres, p])}
                  testID={`k-up-pres-${p}`}
                />
              ))}
            </View>
            <Field label="Title (optional)" value={title} onChangeText={setTitle} testID="k-up-title" />
            <Button
              title="Choose file & upload"
              icon="upload"
              disabled={!src}
              loading={busy}
              onPress={pickAndUpload}
              testID="k-upload"
            />
            <Text style={styles.muted}>
              Extracted text is never treated as verified knowledge — it stays draft until a reviewer approves it.
            </Text>
          </Card>
        ) : null}
        {docs.isLoading ? (
          <Loading />
        ) : (docs.data?.items || []).length === 0 ? (
          <EmptyState icon="file-text" title="No documents" subtitle="Uploaded guideline documents appear here." />
        ) : (
          docs.data.items.map((d: any) => (
            <Pressable
              key={d.id}
              onPress={() => router.push({ pathname: "/knowledge/document/[id]", params: { id: d.id } })}
              testID={`k-doc-${d.id}`}
            >
              <Card style={{ gap: 6 }}>
                <View style={styles.row}>
                  <Text style={styles.title} numberOfLines={2}>
                    {d.title}
                  </Text>
                  <Icon name="chevron-right" size={18} color={colors.muted} />
                </View>
                <View style={styles.wrap}>
                  <KStatus status={d.status} />
                  <Text style={[styles.muted, d.processing_status === "failed" && { color: colors.error }]}>
                    {d.processing_status}
                  </Text>
                  <Text style={styles.muted}>
                    {d.source_key}
                    {d.extraction ? ` · ${d.extraction.page_count} p · ${d.extraction.chunk_count} chunks` : ""}
                  </Text>
                </View>
              </Card>
            </Pressable>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  c: { flex: 1, backgroundColor: colors.surfaceSecondary },
  h: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },
  title: { flex: 1, color: colors.onSurface, fontSize: fs.base, fontWeight: "700" },
  label: { color: colors.onSurface, fontSize: fs.sm, fontWeight: "600" },
  muted: { color: colors.muted, fontSize: fs.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
}));
