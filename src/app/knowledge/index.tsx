import { useState } from "react";
import { View, Text, ScrollView, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQueries, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { AppHeader, Button, Card, Field, Loading } from "@/components/ui";
import { useToast } from "@/components/toast";
import { ENTITY_LABEL, KStatus, useKMeta } from "@/features/knowledge";

const ENTS = [
  "sources",
  "diseases",
  "relationships",
  "investigations",
  "red-flags",
  "pathways",
  "rules",
  "contraindications",
  "manifestations",
];

export default function KnowledgeHome() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const meta = useKMeta();
  const counts = useQueries({
    queries: ENTS.map((e) => ({
      queryKey: ["k-list", e, "", ""],
      queryFn: () => apiFetch<any>(`/clinical/knowledge/${e}`),
    })),
  });
  const docs = useQuery({ queryKey: ["k-docs", ""], queryFn: () => apiFetch<any>("/clinical/knowledge/documents") });
  if (meta.isLoading)
    return (
      <View style={styles.c}>
        <AppHeader title="Knowledge base" onBack={() => router.back()} />
        <Loading />
      </View>
    );
  const m = meta.data;
  return (
    <View style={styles.c}>
      <AppHeader
        title="Knowledge base"
        subtitle={m.can_review ? "Reviewer access" : "Approved knowledge only"}
        onBack={() => router.back()}
        testID="k-header"
      />
      <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: insets.bottom + 40 }}>
        <Card style={{ gap: 6 }} testID="k-retrieval-status">
          <Text style={styles.h}>Retrieval status</Text>
          <Text style={styles.body}>
            Keyword search: active · Meaning-based search:{" "}
            {m.retrieval.semantic_available ? `active (${m.retrieval.model}, on-server)` : "unavailable — keyword only"}
          </Text>
          <Text style={styles.body}>
            Scanned-PDF text recognition: {m.ocr_available ? "available (AI, marked for review)" : "unavailable"}
          </Text>
          <Text style={styles.muted}>Only approved documents and records are used for active clinical retrieval.</Text>
        </Card>
        <Button
          title="Search approved knowledge"
          icon="search"
          onPress={() => router.push("/knowledge/search")}
          testID="k-open-search"
        />
        <Pressable onPress={() => router.push("/knowledge/documents")} testID="k-open-documents">
          <Card style={styles.row}>
            <Icon name="file-text" size={20} color={colors.info} />
            <Text style={styles.title}>Documents</Text>
            <Text style={styles.muted}>{docs.data?.items?.length ?? "…"}</Text>
            <Icon name="chevron-right" size={18} color={colors.muted} />
          </Card>
        </Pressable>
        {ENTS.map((e, i) => {
          const d = counts[i].data;
          const c = d?.counts || {};
          return (
            <Pressable
              key={e}
              onPress={() => router.push({ pathname: "/knowledge/list/[entity]", params: { entity: e } })}
              testID={`k-open-${e}`}
            >
              <Card style={{ gap: 6 }}>
                <View style={styles.row}>
                  <Text style={styles.title}>{ENTITY_LABEL[e]}</Text>
                  <Text style={styles.muted}>{d ? d.items.length : "…"}</Text>
                  <Icon name="chevron-right" size={18} color={colors.muted} />
                </View>
                {m.can_review && d ? (
                  <View style={styles.wrap}>
                    {["awaiting_review", "approved", "draft", "rejected", "superseded"]
                      .filter((s) => c[s])
                      .map((s) => (
                        <View key={s} style={styles.wrap}>
                          <KStatus status={s} />
                          <Text style={styles.muted}>{c[s]}</Text>
                        </View>
                      ))}
                  </View>
                ) : null}
              </Card>
            </Pressable>
          );
        })}
        {m.can_review ? (
          <Button
            title="Add evidence source"
            icon="plus"
            variant="secondary"
            onPress={() => router.push("/knowledge/source-new")}
            testID="k-add-source"
          />
        ) : null}
        {m.is_admin ? <Reviewers /> : null}
      </ScrollView>
    </View>
  );
}

function Reviewers() {
  const styles = useStyles();
  const qc = useQueryClient();
  const toast = useToast();
  const [email, setEmail] = useState("");
  const q = useQuery({ queryKey: ["k-reviewers"], queryFn: () => apiFetch<any>("/clinical/knowledge/reviewers") });
  const set = useMutation({
    mutationFn: (b: any) => apiFetch("/clinical/knowledge/reviewers", { method: "POST", body: b }),
    onSuccess: () => {
      setEmail("");
      qc.invalidateQueries({ queryKey: ["k-reviewers"] });
      toast.show("Reviewer updated", "success");
    },
    onError: (e: any) => toast.show(e.message, "error"),
  });
  return (
    <Card style={{ gap: spacing.sm }} testID="k-reviewers">
      <Text style={styles.h}>Knowledge reviewers</Text>
      {(q.data?.items || [])
        .filter((u: any) => u.knowledge_reviewer)
        .map((u: any) => (
          <View key={u.user_id} style={styles.row}>
            <Text style={[styles.body, { flex: 1 }]}>
              {u.name} · {u.email}
            </Text>
            <Button title="Remove" variant="ghost" onPress={() => set.mutate({ email: u.email, enabled: false })} />
          </View>
        ))}
      <Field
        label="Add reviewer by email (must have signed in once)"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        testID="k-reviewer-email"
      />
      <Button
        title="Grant reviewer access"
        disabled={!email.includes("@")}
        loading={set.isPending}
        onPress={() => set.mutate({ email: email.trim().toLowerCase(), enabled: true })}
        testID="k-reviewer-add"
      />
    </Card>
  );
}

const useStyles = makeStyles((colors) => ({
  c: { flex: 1, backgroundColor: colors.surfaceSecondary },
  h: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },
  title: { flex: 1, color: colors.onSurface, fontSize: fs.base, fontWeight: "700" },
  body: { color: colors.onSurfaceSecondary, fontSize: fs.sm, lineHeight: 19 },
  muted: { color: colors.muted, fontSize: fs.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44 },
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
}));
