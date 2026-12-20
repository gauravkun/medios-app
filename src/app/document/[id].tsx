import { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Pressable,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import * as Clipboard from "expo-clipboard";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch, pdfLink, type ApiBody } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { AppHeader, Loading } from "@/components/ui";
import { useToast } from "@/components/toast";

export default function DocumentEditor() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();

  const { data, isLoading } = useQuery({ queryKey: ["document", id], queryFn: () => apiFetch(`/documents/${id}`) });

  const [content, setContent] = useState("");
  const [save, setSave] = useState<"idle" | "saving" | "saved">("idle");
  const hydrated = useRef(false);
  const timer = useRef<any>(null);

  useEffect(() => {
    if (data && !hydrated.current) {
      setContent(data.content || "");
      hydrated.current = true;
    }
  }, [data]);

  const onChange = (t: string) => {
    setContent(t);
    setSave("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        await apiFetch(`/documents/${id}`, { method: "PATCH", body: { content: t } satisfies ApiBody<"DocEditBody"> });
        setSave("saved");
        qc.invalidateQueries({ queryKey: ["documents"] });
      } catch {
        setSave("idle");
      }
    }, 800);
  };

  const exportPdf = async () => {
    // On web, open the tab before awaiting the link so popup blockers still see the user's click.
    const tab = Platform.OS === "web" ? window.open("", "_blank") : null;
    if (tab) tab.opener = null;
    try {
      const url = await pdfLink(id!);
      if (tab) tab.location.href = url;
      else await WebBrowser.openBrowserAsync(url);
    } catch {
      tab?.close();
      toast.show("Couldn't open PDF.", "error");
    }
  };
  const copy = async () => {
    await Clipboard.setStringAsync(content);
    toast.show("Copied to clipboard", "success");
  };

  if (isLoading || !data) {
    return (
      <View style={styles.container}>
        <AppHeader title="Document" onBack={() => router.back()} />
        <Loading label="Loading document…" />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <AppHeader
        title={data.title}
        subtitle={data.patient_name}
        onBack={() => router.back()}
        testID="document-header"
        right={
          <View style={styles.saveBadge}>
            {save === "saving" ? (
              <>
                <ActivityIndicator size="small" color={colors.muted} />
                <Text style={styles.saveText}>Saving…</Text>
              </>
            ) : save === "saved" ? (
              <>
                <Icon name="check" size={14} color={colors.success} />
                <Text style={[styles.saveText, { color: colors.success }]}>Saved</Text>
              </>
            ) : null}
          </View>
        }
      />

      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 100 }}
        keyboardShouldPersistTaps="handled"
      >
        {data.ai_generated ? (
          <View style={styles.aiBanner} testID="ai-draft-banner">
            <Icon name="alert-triangle" size={16} color={colors.warning} />
            <Text style={styles.aiBannerText}>AI-generated draft — clinician review required.</Text>
          </View>
        ) : null}

        <TextInput
          value={content}
          onChangeText={onChange}
          multiline
          style={styles.editor}
          placeholder="Document content…"
          placeholderTextColor={colors.muted}
          textAlignVertical="top"
          testID="document-editor-input"
        />
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Pressable style={styles.actionBtn} onPress={copy} testID="doc-copy">
          <Icon name="copy" size={18} color={colors.onSurfaceSecondary} />
          <Text style={styles.actionText}>Copy</Text>
        </Pressable>
        <Pressable style={[styles.actionBtn, styles.actionPrimary]} onPress={exportPdf} testID="doc-export-pdf">
          <Icon name="download" size={18} color={colors.onBrandPrimary} />
          <Text style={[styles.actionText, { color: colors.onBrandPrimary }]}>Export PDF</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surface },
  saveBadge: { flexDirection: "row", alignItems: "center", gap: 4 },
  saveText: { color: colors.muted, fontSize: fs.sm, fontWeight: "600" },
  aiBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: "#FEF3C7",
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  aiBannerText: { color: colors.warning, fontSize: fs.base, fontWeight: "600", flex: 1 },
  editor: {
    color: colors.onSurface,
    fontSize: fs.lg,
    lineHeight: 26,
    minHeight: 400,
  },
  footer: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    backgroundColor: colors.surface,
  },
  actionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    height: 50,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceTertiary,
  },
  actionPrimary: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  actionText: { color: colors.onSurfaceSecondary, fontSize: fs.lg, fontWeight: "700" },
}));
