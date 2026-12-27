// Knowledge base: chapter list (422 to 457) and full-text search across table cells.
import { useMemo, useState } from "react";
import { Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { FlashList } from "@shopify/flash-list";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { makeStyles, useTheme } from "@/theme";
import { fs, radius, spacing } from "@/theme/tokens";
import { AppHeader, EmptyState, Loading } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { useDebounced, useKnowledgeBase } from "@/features/neuro/hooks";
import { searchKb, type KbHit } from "@/features/neuro/engine/kbSearch";
import type { KbChapter } from "@/features/neuro/engine/types";
import { backOrHub, Disclaimer, Tappable } from "@/features/neuro/ui/common";

export default function KnowledgeBaseHome() {
  const styles = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const kb = useKnowledgeBase();
  const [query, setQuery] = useState("");
  const q = useDebounced(query, 250);
  const hits = useMemo(() => (kb.data ? searchKb(kb.data, q) : []), [kb.data, q]);
  const searching = q.trim().length >= 2;

  const openChapter = (chapter: number, section?: number, highlight?: string) =>
    router.push({
      pathname: "/neuro/kb/[chapter]",
      params: {
        chapter: String(chapter),
        ...(section != null ? { section: String(section) } : {}),
        ...(highlight ? { q: highlight } : {}),
      },
    });

  const header = (
    <View style={styles.headerBlock}>
      <View style={styles.search}>
        <Icon name="search" size={18} color={colors.muted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search all tables, e.g. Horner, papilloedema, CK"
          placeholderTextColor={colors.muted}
          accessibilityLabel="Search the knowledge base"
          style={styles.searchInput}
          autoCorrect={false}
          testID="neuro-kb-search"
        />
      </View>
      <Disclaimer compact />
      <Tappable onPress={() => router.push("/neuro/kb/revision")} accessibilityRole="button" style={styles.revision}>
        <Icon name="layers" size={18} color={colors.brandPrimary} />
        <Text style={styles.revisionText}>Quick revision flashcards (all chapters)</Text>
      </Tappable>
      {searching ? (
        <Text style={styles.count} accessibilityLiveRegion="polite">
          {hits.length >= 200
            ? "200+ matches (showing the first 200)"
            : `${hits.length} match${hits.length === 1 ? "" : "es"}`}
        </Text>
      ) : null}
    </View>
  );

  if (kb.isLoading) {
    return (
      <View style={styles.container}>
        <AppHeader title="Knowledge base" onBack={() => backOrHub(router)} />
        <Loading label="Loading the knowledge base…" />
      </View>
    );
  }
  if (!kb.data) {
    return (
      <View style={styles.container}>
        <AppHeader title="Knowledge base" onBack={() => backOrHub(router)} />
        <EmptyState icon="alert-triangle" title="Could not load the knowledge base" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <AppHeader title="Knowledge base" subtitle="Harrison 21e, chapters 422 to 457" onBack={() => backOrHub(router)} />
      {searching ? (
        <FlashList<KbHit>
          data={hits}
          keyExtractor={(h, i) => `${h.chapter}-${h.sectionIndex}-${i}`}
          ListHeaderComponent={header}
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 40 }}
          ListEmptyComponent={
            <EmptyState icon="search" title="No matches" subtitle="Try a shorter or different word." />
          }
          renderItem={({ item }) => (
            <Tappable
              onPress={() => openChapter(item.chapter, item.sectionIndex, q)}
              accessibilityRole="button"
              style={styles.hit}
            >
              <Text style={styles.hitWhere}>
                Ch {item.chapter} · {item.sectionTitle}
                {item.tableTitle ? ` · ${item.tableTitle}` : ""}
              </Text>
              <Text style={styles.hitText}>
                {item.column ? <Text style={styles.hitCol}>{item.column}: </Text> : null}
                {item.excerpt}
              </Text>
            </Tappable>
          )}
        />
      ) : (
        <FlashList<KbChapter>
          data={kb.data.chapters}
          keyExtractor={(c) => c.id}
          ListHeaderComponent={header}
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 40 }}
          renderItem={({ item }) => (
            <Tappable onPress={() => openChapter(item.chapter)} accessibilityRole="button" style={styles.chapter}>
              <Text style={styles.chapterNo}>{item.chapter}</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.chapterTitle}>{item.title}</Text>
                <Text style={styles.chapterMeta}>
                  {item.stats.tables} tables · {item.stats.quick_revision_items} revision cards
                </Text>
              </View>
              <Icon name="chevron-right" size={18} color={colors.muted} />
            </Tappable>
          )}
        />
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  headerBlock: { gap: spacing.md, marginBottom: spacing.md },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
  },
  searchInput: { flex: 1, minHeight: 48, fontSize: fs.base, color: colors.onSurface },
  revision: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.brandSecondary,
  },
  revisionText: { color: colors.onBrandSecondary, fontSize: fs.base, fontWeight: "600" },
  count: { color: colors.muted, fontSize: fs.sm },
  chapter: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
    minHeight: 56,
  },
  chapterNo: { width: 40, color: colors.brandPrimary, fontSize: fs.lg, fontWeight: "800" },
  chapterTitle: { color: colors.onSurface, fontSize: fs.base, fontWeight: "600" },
  chapterMeta: { color: colors.muted, fontSize: fs.sm, marginTop: 2 },
  hit: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
    gap: 4,
  },
  hitWhere: { color: colors.muted, fontSize: fs.sm },
  hitText: { color: colors.onSurface, fontSize: fs.base, lineHeight: 21 },
  hitCol: { fontWeight: "700" },
}));
