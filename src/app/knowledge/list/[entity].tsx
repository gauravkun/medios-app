import { useState } from "react";
import { View, Text, Pressable, FlatList } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { AppHeader, Card, Chip, Field, Loading, EmptyState } from "@/components/ui";
import { ENTITY_LABEL, KStatus, K_STATUS_LABEL, LABEL_FIELD, useKMeta } from "@/features/knowledge";

export default function KList() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { entity } = useLocalSearchParams<{ entity: string }>();
  const meta = useKMeta();
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const list = useQuery({
    queryKey: ["k-list", entity, status, q],
    queryFn: () =>
      apiFetch<any>(
        `/clinical/knowledge/${entity}?${new URLSearchParams({ ...(status ? { status } : {}), ...(q ? { q } : {}) })}`,
      ),
  });
  const lf = LABEL_FIELD[entity] || "key";
  return (
    <View style={styles.c}>
      <AppHeader
        title={ENTITY_LABEL[entity] || entity}
        subtitle={meta.data?.can_review ? "All statuses" : "Approved only"}
        onBack={() => router.back()}
        testID="k-list-header"
      />
      <View style={{ padding: spacing.lg, gap: spacing.sm }}>
        <Field placeholder="Search by name" value={q} onChangeText={setQ} testID="k-list-search" />
        {meta.data?.can_review ? (
          <View style={styles.wrap}>
            <Chip label="Latest" selected={!status} onPress={() => setStatus("")} testID="k-filter-all" />
            {["awaiting_review", "approved", "draft", "rejected", "superseded", "archived"].map((s) => (
              <Chip
                key={s}
                label={K_STATUS_LABEL[s]}
                selected={status === s}
                onPress={() => setStatus(status === s ? "" : s)}
                testID={`k-filter-${s}`}
              />
            ))}
          </View>
        ) : null}
      </View>
      {list.isLoading ? (
        <Loading />
      ) : (
        <FlatList
          data={list.data?.items || []}
          keyExtractor={(x) => x.id}
          contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.sm, paddingBottom: insets.bottom + 40 }}
          ListEmptyComponent={
            <EmptyState
              icon="inbox"
              title="Nothing here"
              subtitle={meta.data?.can_review ? "No records with this status." : "No approved records yet."}
            />
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() =>
                router.push({ pathname: "/knowledge/record/[entity]/[id]", params: { entity, id: item.id } })
              }
              testID={`k-item-${item.key}`}
            >
              <Card style={{ gap: 6 }}>
                <View style={styles.row}>
                  <Text style={styles.title} numberOfLines={2}>
                    {entity === "relationships" ? `${item.disease_key} → ${item.manifestation_key}` : item[lf]}
                  </Text>
                  <Icon name="chevron-right" size={18} color={colors.muted} />
                </View>
                <View style={styles.wrap}>
                  <KStatus status={item.status} />
                  <Text style={styles.muted}>v{item.version}</Text>
                  {item.created_by_kind === "ai_compiled" ? <Text style={styles.ai}>AI-compiled</Text> : null}
                  {item.conflict ? <Text style={styles.conflict}>Sources disagree</Text> : null}
                  {entity === "sources" ? (
                    <Text style={styles.muted}>
                      {item.jurisdiction} · {item.published_date}
                    </Text>
                  ) : null}
                  {entity === "relationships" ? (
                    <Text style={styles.muted}>{item.relation_type.replace(/_/g, " ")}</Text>
                  ) : null}
                </View>
              </Card>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  c: { flex: 1, backgroundColor: colors.surfaceSecondary },
  title: { flex: 1, color: colors.onSurface, fontSize: fs.base, fontWeight: "700" },
  muted: { color: colors.muted, fontSize: fs.sm },
  ai: { color: colors.info, fontSize: fs.sm, fontWeight: "700" },
  conflict: { color: colors.warning, fontSize: fs.sm, fontWeight: "700" },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  wrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
}));
