import { useState } from "react";
import { View, Text, FlatList, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { AppHeader, Card, Chip, EmptyState, Loading, Badge } from "@/components/ui";
import { formatDate } from "@/features/encounters/format";
import { LoadError } from "@/features/encounters/LoadError";

const FILTERS = [
  { label: "All", type: "All" },
  { label: "HOPI", type: "hopi" },
  { label: "Examination", type: "examination" },
  { label: "Full History", type: "full_history" },
  { label: "Prescription", type: "prescription" },
  { label: "Progress", type: "progress_note" },
  { label: "Discharge", type: "discharge_summary" },
  { label: "Complaints", type: "chief_complaints" },
  { label: "Cardio", type: "cardiovascular_history" },
];

const ICONS: Record<string, string> = {
  hopi: "activity",
  examination: "thermometer",
  full_history: "book-open",
  prescription: "clipboard",
  cardiovascular_history: "heart",
  progress_note: "trending-up",
  discharge_summary: "log-out",
  chief_complaints: "list",
};

export default function Documents() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [filter, setFilter] = useState("All");

  const { data, error, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["documents", filter],
    queryFn: () => apiFetch(`/documents${filter !== "All" ? `?doc_type=${filter}` : ""}`),
  });

  return (
    <View style={styles.container}>
      <AppHeader title="Documents" testID="documents-header" />
      <View style={styles.chipRow}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}
        >
          {FILTERS.map((f) => (
            <Chip
              key={f.type}
              label={f.label}
              selected={filter === f.type}
              onPress={() => setFilter(f.type)}
              testID={`doc-filter-${f.type}`}
            />
          ))}
        </ScrollView>
      </View>

      {isLoading ? (
        <Loading />
      ) : !data ? (
        <LoadError what="your documents" error={error} onRetry={refetch} retrying={isFetching} />
      ) : (
        <FlatList
          data={data}
          keyExtractor={(d: any) => d.id}
          contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.sm, paddingBottom: insets.bottom + 40 }}
          ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
          ListEmptyComponent={
            <EmptyState
              icon="file-text"
              title="No documents yet"
              subtitle="Open an encounter and choose Documents to make a full history or discharge summary."
              testID="documents-empty"
            />
          }
          renderItem={({ item: d }) => (
            <Card key={d.id} onPress={() => router.push(`/document/${d.id}`)} testID={`document-${d.id}`}>
              <View style={styles.row}>
                <View style={styles.docIcon}>
                  <Icon name={(ICONS[d.type] as any) || "file-text"} size={20} color={colors.brandPrimary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.title}>{d.title}</Text>
                  <Text style={styles.meta}>
                    {d.patient_name || "Patient"} · {formatDate(d.created_at)}
                  </Text>
                </View>
                {d.ai_generated ? <Badge label="AI draft" tone="warning" /> : null}
              </View>
            </Card>
          )}
        />
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surface },
  chipRow: { height: 56, justifyContent: "center", borderBottomWidth: 1, borderBottomColor: colors.divider },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  docIcon: {
    width: 42,
    height: 42,
    borderRadius: radius.md,
    backgroundColor: colors.brandSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },
  meta: { color: colors.muted, fontSize: fs.base, marginTop: 1 },
}));
