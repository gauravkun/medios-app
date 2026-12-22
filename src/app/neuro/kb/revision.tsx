// Quick-revision flashcards from each chapter's quick_revision list (one chapter, or all of them).
import { useMemo, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { makeStyles, useTheme } from "@/theme";
import { fs, radius, spacing } from "@/theme/tokens";
import { AppHeader, EmptyState, Loading } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { useKnowledgeBase } from "@/features/neuro/hooks";
import { backOrHub, Disclaimer, Tappable } from "@/features/neuro/ui/common";

export default function Revision() {
  const styles = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { chapter } = useLocalSearchParams<{ chapter?: string }>();
  const kb = useKnowledgeBase();
  const [i, setI] = useState(0);
  const [shown, setShown] = useState(false);

  const cards = useMemo(
    () =>
      (kb.data?.chapters ?? [])
        .filter((c) => !chapter || String(c.chapter) === chapter)
        .flatMap((c) => c.quick_revision.map((q) => ({ ...q, chapter: c.chapter, title: c.title }))),
    [kb.data, chapter],
  );

  const go = (d: number) => {
    setI((v) => (v + d + cards.length) % cards.length);
    setShown(false);
  };

  const subtitle = chapter ? `Chapter ${chapter}` : "All chapters";
  if (kb.isLoading) {
    return (
      <View style={styles.container}>
        <AppHeader title="Quick revision" subtitle={subtitle} onBack={() => backOrHub(router)} />
        <Loading />
      </View>
    );
  }
  if (!cards.length) {
    return (
      <View style={styles.container}>
        <AppHeader title="Quick revision" subtitle={subtitle} onBack={() => backOrHub(router)} />
        <EmptyState icon="layers" title="No revision cards" />
      </View>
    );
  }

  const card = cards[i];
  return (
    <View style={styles.container}>
      <AppHeader title="Quick revision" subtitle={subtitle} onBack={() => backOrHub(router)} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}>
        <Disclaimer compact />
        <Text style={styles.counter} accessibilityLiveRegion="polite">
          Card {i + 1} of {cards.length} · Chapter {card.chapter}: {card.title}
        </Text>
        <View style={styles.card}>
          <Text style={styles.q} accessibilityRole="header">
            {card.question}
          </Text>
          {shown ? (
            <Text style={styles.a} accessibilityLiveRegion="polite">
              {card.answer}
            </Text>
          ) : (
            <Tappable
              onPress={() => setShown(true)}
              accessibilityRole="button"
              style={styles.reveal}
              testID="neuro-reveal"
            >
              <Icon name="eye" size={18} color={colors.onBrandPrimary} />
              <Text style={styles.revealText}>Show answer</Text>
            </Tappable>
          )}
        </View>
        <View style={styles.nav}>
          <Tappable
            onPress={() => go(-1)}
            accessibilityRole="button"
            accessibilityLabel="Previous card"
            style={styles.navBtn}
          >
            <Icon name="chevron-left" size={20} color={colors.onSurface} />
            <Text style={styles.navText}>Previous</Text>
          </Tappable>
          <Tappable
            onPress={() => go(1)}
            accessibilityRole="button"
            accessibilityLabel="Next card"
            style={styles.navBtn}
          >
            <Text style={styles.navText}>Next</Text>
            <Icon name="chevron-right" size={20} color={colors.onSurface} />
          </Tappable>
        </View>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  content: { padding: spacing.lg, gap: spacing.lg, maxWidth: 720, width: "100%", alignSelf: "center" },
  counter: { color: colors.muted, fontSize: fs.sm },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    gap: spacing.lg,
    minHeight: 220,
    justifyContent: "center",
  },
  q: { color: colors.onSurface, fontSize: fs.xl, fontWeight: "700", lineHeight: 28 },
  a: { color: colors.onSurface, fontSize: fs.lg, lineHeight: 26 },
  reveal: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    minHeight: 48,
    borderRadius: radius.md,
    backgroundColor: colors.brandPrimary,
  },
  revealText: { color: colors.onBrandPrimary, fontSize: fs.base, fontWeight: "700" },
  nav: { flexDirection: "row", justifyContent: "space-between", gap: spacing.md },
  navBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  navText: { color: colors.onSurface, fontSize: fs.base, fontWeight: "600" },
}));
