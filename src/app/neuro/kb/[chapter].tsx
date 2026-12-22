// One knowledge-base chapter: summary, then each section's tables, paragraphs and lists.
import { useEffect, useRef } from "react";
import { Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { makeStyles, useTheme } from "@/theme";
import { fs, radius, spacing } from "@/theme/tokens";
import { AppHeader, EmptyState, Loading } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { useKnowledgeBase } from "@/features/neuro/hooks";
import type { KbSection } from "@/features/neuro/engine/types";
import { backOrHub, Disclaimer, Tappable } from "@/features/neuro/ui/common";
import { KbSectionView } from "@/features/neuro/ui/kb";

export default function KbChapterScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ chapter: string; section?: string; q?: string }>();
  const kb = useKnowledgeBase();
  const list = useRef<FlashListRef<KbSection>>(null);
  const ch = kb.data?.chapters.find((c) => String(c.chapter) === params.chapter);
  const section = params.section != null ? Number(params.section) : null;

  // Jump to the section a search result pointed at.
  useEffect(() => {
    if (!ch || section == null || section < 0 || section >= ch.sections.length) return;
    const t = setTimeout(() => list.current?.scrollToIndex({ index: section, animated: false }), 50);
    return () => clearTimeout(t);
  }, [ch, section]);

  if (kb.isLoading) {
    return (
      <View style={styles.container}>
        <AppHeader title="Knowledge base" onBack={() => backOrHub(router)} />
        <Loading label="Loading the knowledge base…" />
      </View>
    );
  }
  if (!ch) {
    return (
      <View style={styles.container}>
        <AppHeader title="Knowledge base" onBack={() => backOrHub(router)} />
        <EmptyState icon="book" title="Chapter not found" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <AppHeader title={`Chapter ${ch.chapter}`} subtitle={ch.title} onBack={() => backOrHub(router)} />
      <FlashList<KbSection>
        ref={list}
        data={ch.sections}
        keyExtractor={(s) => s.id}
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 40 }}
        ListHeaderComponent={
          <View style={styles.head}>
            <Text style={styles.title} accessibilityRole="header">
              {ch.title}
            </Text>
            <Text style={styles.source}>
              {ch.source.book}, {ch.source.part}, pages {ch.source.book_pages}
            </Text>
            <Text style={styles.summary}>{ch.summary}</Text>
            <Disclaimer compact />
            {ch.quick_revision.length ? (
              <Tappable
                onPress={() => router.push({ pathname: "/neuro/kb/revision", params: { chapter: String(ch.chapter) } })}
                accessibilityRole="button"
                style={styles.revision}
              >
                <Icon name="layers" size={18} color={colors.brandPrimary} />
                <Text style={styles.revisionText}>Quick revision: {ch.quick_revision.length} cards</Text>
              </Tappable>
            ) : null}
          </View>
        }
        renderItem={({ item }) => <KbSectionView s={item} highlight={params.q} />}
      />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  head: { gap: spacing.sm, marginBottom: spacing.lg },
  title: { color: colors.onSurface, fontSize: fs.xxl, fontWeight: "800" },
  source: { color: colors.muted, fontSize: fs.sm },
  summary: { color: colors.onSurface, fontSize: fs.base, lineHeight: 22 },
  revision: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.brandSecondary,
    alignSelf: "flex-start",
  },
  revisionText: { color: colors.onBrandSecondary, fontSize: fs.base, fontWeight: "600" },
}));
