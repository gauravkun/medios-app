import { useEffect, useState } from "react";
import { View, Text, TextInput, ScrollView, KeyboardAvoidingView, Platform, Pressable } from "react-native";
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
import { formatDateTime } from "@/features/encounters/format";
import { LoadError } from "@/features/encounters/LoadError";
import { SaveStatus, UnsavedNotice, useAutosave } from "@/features/history";
import { who } from "@/features/history/addenda";
import { backOrHub } from "@/features/history/back";
import { LockNotice, type RecordLock } from "@/features/history/lock";
import { savesSettled } from "@/features/history/saves";

type Amendment = { addendum_id: string; seq: number; at: string; by_name: string | null; version: number };

export default function DocumentEditor() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();

  const { data, error, refetch, isFetching } = useQuery({
    queryKey: ["document", id],
    queryFn: async () => {
      await savesSettled(`document/${id}`);
      return apiFetch(`/documents/${id}`);
    },
    gcTime: 0, // opened again, it starts from the stored text and not from an older copy
  });
  const lock: RecordLock = data?.lock ?? null;
  const locked = !!lock?.locked;
  const readOnly = locked || !!data?.read_only;

  // null: nothing unsaved, so the newest text from the server is shown. Unsaved typing is never replaced.
  const [draft, setDraft] = useState<string | null>(null);
  const content: string = draft ?? data?.content ?? "";

  const save = useAutosave<string>(
    async (text) => {
      try {
        const saved = await apiFetch(`/documents/${id}`, {
          method: "PATCH",
          body: { content: text } satisfies ApiBody<"DocEditBody">,
        });
        if (qc.getQueryData(["document", id])) {
          // A read that started before this save would bring the older text back.
          await qc.cancelQueries({ queryKey: ["document", id] });
          qc.setQueryData(["document", id], (old: any) => old && { ...old, ...saved });
        }
        setDraft((d) => (d === text ? null : d));
        qc.invalidateQueries({ queryKey: ["documents"] });
      } catch (e: any) {
        if (e.status === 409) refetch(); // locked since this screen loaded
        throw e;
      }
    },
    800,
    readOnly,
    {
      record: `document/${id}`,
      label: data?.title ?? "Document",
      hub: lock?.encounter_id,
      href: `/document/${id}`,
      ready: !!data,
      restore: setDraft,
    },
  );
  useEffect(() => {
    if (!save.lost) return;
    const { value } = save.lost;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the lock ended this draft
    setDraft(null); // the stored text may have been changed under an addendum since
    // It is stored after all when only the answer of its save was lost. The text at hand may be old, so read it again.
    refetch({ throwOnError: true }).then(
      ({ data: now }) => now?.content === value && save.dismiss(value),
      () => {}, // not known: it stays kept
    );
  }, [save.lost]); // eslint-disable-line react-hooks/exhaustive-deps
  const onChange = (t: string) => {
    setDraft(t);
    save.schedule(t);
  };

  const exportPdf = async () => {
    // On web, open the tab before awaiting the link so popup blockers still see the user's click.
    const tab = Platform.OS === "web" ? window.open("", "_blank") : null;
    if (tab) tab.opener = null;
    // The PDF is made from the stored text, so the last correction has to be stored first.
    if (!readOnly && !(await save.flush())) {
      tab?.close();
      toast.show("PDF not opened: your last change is not saved yet.", "error");
      return;
    }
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

  if (!data) {
    return (
      <View style={styles.container}>
        <AppHeader title="Document" onBack={() => backOrHub(router, lock?.encounter_id)} />
        {error ? (
          <LoadError what="this document" error={error} onRetry={refetch} retrying={isFetching} />
        ) : (
          <Loading label="Loading document…" />
        )}
      </View>
    );
  }

  const amendments: Amendment[] = data.amendments || [];
  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <AppHeader
        title={data.title}
        subtitle={data.patient_name}
        onBack={() => backOrHub(router, lock?.encounter_id)}
        testID="document-header"
        right={<SaveStatus state={save.state} onRetry={readOnly ? undefined : save.flush} />}
      />

      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 100, gap: spacing.lg }}
        keyboardShouldPersistTaps="handled"
      >
        {data.read_only ? (
          <View style={styles.info} testID="document-read-only">
            <Icon name="info" size={16} color={colors.onBrandSecondary} />
            <Text style={styles.infoText}>Made from the prescription. Change the prescription to update it.</Text>
          </View>
        ) : null}
        {locked ? <LockNotice status={lock?.status} encounterId={lock?.encounter_id} /> : null}
        {save.lost && save.lost.value !== data.content ? (
          <UnsavedNotice text={save.lost.value} />
        ) : readOnly && draft !== null ? (
          <UnsavedNotice />
        ) : null}
        {amendments.length ? (
          <View style={styles.amendments} testID="document-amendments">
            <Text style={styles.amendmentsTitle}>Amendments</Text>
            {amendments.map((a) => (
              <Text key={a.addendum_id} style={styles.amendment}>
                Addendum {a.seq} · {formatDateTime(a.at)} · {who(a.by_name)}
              </Text>
            ))}
          </View>
        ) : null}
        {data.ai_generated ? (
          <View style={styles.aiBanner} testID="ai-draft-banner">
            <Icon name="alert-triangle" size={16} color={colors.warning} />
            <Text style={styles.aiBannerText}>AI-generated draft — clinician review required.</Text>
          </View>
        ) : null}

        <TextInput
          value={content}
          onChangeText={onChange}
          editable={!readOnly}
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
  container: { flex: 1, backgroundColor: colors.bar },
  info: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.brandSecondary,
  },
  infoText: { flex: 1, color: colors.onBrandSecondary, fontSize: fs.base, fontWeight: "600" },
  amendments: { gap: spacing.xs },
  amendmentsTitle: { color: colors.onSurface, fontSize: fs.base, fontWeight: "700" },
  amendment: { color: colors.muted, fontSize: fs.sm, lineHeight: 18 },
  aiBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.warningSoft,
    borderRadius: radius.md,
    padding: spacing.md,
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
    backgroundColor: colors.bar,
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
