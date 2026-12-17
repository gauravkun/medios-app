import { useState } from "react";
import { View, Text, ScrollView, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useMutation } from "@tanstack/react-query";
import { makeStyles } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { AppHeader, Button, Card, Chip, Field, Segmented } from "@/components/ui";
import { useToast } from "@/components/toast";
import { KStatus, useKMeta } from "@/features/knowledge";

const PRES = ["chest_pain", "fever", "breathlessness"];
const JUR = ["India", "International", "Europe", "USA", "UK"];
const METHOD: Record<string, string> = { Hybrid: "hybrid", Keyword: "keyword", Meaning: "semantic" };

export default function KSearch() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const meta = useKMeta();
  const [query, setQuery] = useState("");
  const [pres, setPres] = useState("");
  const [jur, setJur] = useState<string[]>([]);
  const [method, setMethod] = useState("Hybrid");
  const [review, setReview] = useState(false);
  const s = useMutation({
    mutationFn: () =>
      apiFetch<any>("/clinical/knowledge/search", {
        method: "POST",
        body: {
          query,
          method: METHOD[method],
          ...(pres ? { presentation: pres } : {}),
          ...(jur.length ? { jurisdiction: jur } : {}),
          include_unapproved: review,
        },
      }),
    onError: (e: any) => toast.show(e.message, "error"),
  });
  const r = s.data;
  return (
    <View style={styles.c}>
      <AppHeader
        title="Search knowledge"
        subtitle={review ? "Reviewer mode — includes unapproved" : "Approved knowledge only"}
        onBack={() => router.back()}
        testID="k-search-header"
      />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: insets.bottom + 40 }}
      >
        <Field
          placeholder="e.g. dengue warning signs"
          value={query}
          onChangeText={setQuery}
          returnKeyType="search"
          onSubmitEditing={() => query.trim().length > 1 && s.mutate()}
          testID="k-search-input"
        />
        <Segmented
          options={["Hybrid", "Keyword", "Meaning"]}
          value={method}
          onChange={setMethod}
          testID="k-search-method"
        />
        <View style={styles.wrap}>
          {PRES.map((p) => (
            <Chip
              key={p}
              label={p.replace("_", " ")}
              selected={pres === p}
              onPress={() => setPres(pres === p ? "" : p)}
              testID={`k-s-pres-${p}`}
            />
          ))}
        </View>
        <View style={styles.wrap}>
          {JUR.map((j) => (
            <Chip
              key={j}
              label={j}
              selected={jur.includes(j)}
              onPress={() => setJur(jur.includes(j) ? jur.filter((x) => x !== j) : [...jur, j])}
              testID={`k-s-jur-${j}`}
            />
          ))}
        </View>
        {meta.data?.can_review ? (
          <Chip
            label="Include unapproved (review only)"
            selected={review}
            onPress={() => setReview(!review)}
            testID="k-s-review"
          />
        ) : null}
        <Button
          title="Search"
          icon="search"
          disabled={query.trim().length < 2}
          loading={s.isPending}
          onPress={() => s.mutate()}
          testID="k-search-go"
        />
        {r ? (
          <>
            <Text style={styles.muted} testID="k-search-meta">
              Methods used: {r.methods_used.join(" + ") || "none"} · {r.results.length} passages
              {r.semantic.semantic_available ? "" : " · meaning-based search unavailable"}
            </Text>
            {r.note ? <Text style={styles.warn}>{r.note}</Text> : null}
            {r.structured?.length ? (
              <Card style={{ gap: 4 }} testID="k-search-structured">
                <Text style={styles.h}>Approved structured knowledge</Text>
                {r.structured.map((x: any) => (
                  <Pressable
                    key={x.id}
                    onPress={() =>
                      router.push({
                        pathname: "/knowledge/record/[entity]/[id]",
                        params: { entity: x.entity, id: x.id },
                      })
                    }
                  >
                    <Text style={styles.link}>
                      {x.label}{" "}
                      <Text style={styles.muted}>
                        ({x.entity}, v{x.version})
                      </Text>
                    </Text>
                  </Pressable>
                ))}
              </Card>
            ) : null}
            {r.results.length === 0 ? (
              <Text style={styles.muted} testID="k-search-empty">
                No matching passages in {review ? "any" : "approved"} documents. Nothing is invented to fill the gap.
              </Text>
            ) : null}
            {r.results.map((x: any) => (
              <Pressable
                key={x.chunk_id}
                onPress={() => router.push({ pathname: "/knowledge/document/[id]", params: { id: x.document_id } })}
                testID={`k-result-${x.chunk_id}`}
              >
                <Card style={{ gap: 6 }}>
                  <View style={styles.wrap}>
                    <KStatus status={x.review_status} />
                    <Text style={styles.method}>{x.retrieval_method}</Text>
                  </View>
                  <Text style={styles.body} numberOfLines={8}>
                    {x.text}
                  </Text>
                  <View style={styles.cite}>
                    <Text style={styles.citeText}>
                      {x.source_title} · {x.jurisdiction} · {x.publication_date} · v{x.version}
                    </Text>
                    <Text style={styles.muted}>
                      Page {x.page}
                      {x.section ? ` · ${x.section}` : ""} · {x.document_title}
                    </Text>
                  </View>
                </Card>
              </Pressable>
            ))}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  c: { flex: 1, backgroundColor: colors.surfaceSecondary },
  h: { color: colors.onSurface, fontSize: fs.base, fontWeight: "700" },
  body: { color: colors.onSurface, fontSize: fs.sm, lineHeight: 20 },
  muted: { color: colors.muted, fontSize: fs.sm },
  warn: { color: colors.warning, fontSize: fs.sm, fontWeight: "700" },
  link: { color: colors.info, fontSize: fs.base, fontWeight: "600", paddingVertical: 4 },
  method: { color: colors.info, fontSize: fs.sm, fontWeight: "700" },
  cite: { backgroundColor: colors.surfaceTertiary, padding: spacing.sm, borderRadius: radius.sm, gap: 2 },
  citeText: { color: colors.onSurface, fontSize: fs.sm, fontWeight: "700" },
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
}));
