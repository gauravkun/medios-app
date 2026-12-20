// Neurology home: entry to the case workspace, the eight logics, the knowledge base and the CNS exam.
import { ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { makeStyles } from "@/theme";
import { fs, spacing } from "@/theme/tokens";
import { AppHeader } from "@/components/ui";
import { LOGIC_IDS } from "@/features/neuro/engine/types";
import { LOGIC_NAMES } from "@/features/neuro/engine/labels";
import { Disclaimer, NavCard } from "@/features/neuro/ui/common";

export default function NeurologyHome() {
  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.container}>
      <AppHeader title="Neurology" subtitle="Harrison 21e, chapters 422 to 457" />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}>
        <Disclaimer />
        <NavCard
          icon="crosshair"
          title="Localise a lesion"
          subtitle="Level and sub-site from history and examination"
          onPress={() => router.push("/neuro/case")}
          testID="neuro-open-case"
        />

        <Text style={styles.h2} accessibilityRole="header">
          Diagnostic logics
        </Text>
        <View style={styles.grid}>
          {LOGIC_IDS.map((id) => (
            <View key={id} style={styles.cell}>
              <NavCard
                icon="git-branch"
                title={LOGIC_NAMES[id].title}
                subtitle={LOGIC_NAMES[id].short}
                onPress={() => router.push({ pathname: "/neuro/case", params: { logic: id } })}
                testID={`neuro-open-${id}`}
              />
            </View>
          ))}
        </View>

        <Text style={styles.h2} accessibilityRole="header">
          Reference
        </Text>
        <NavCard
          icon="book-open"
          title="Knowledge base"
          subtitle="36 chapters, tables, search and quick revision"
          onPress={() => router.push("/neuro/kb")}
          testID="neuro-open-kb"
        />
        <NavCard
          icon="clipboard"
          title="CNS examination"
          subtitle="Step-by-step checklist; add findings to the case"
          onPress={() => router.push("/neuro/exam")}
          testID="neuro-open-exam"
        />
        <Text style={styles.privacy}>
          Everything runs on this device. The case text is never sent to a server and is cleared when the app closes.
        </Text>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  content: { padding: spacing.lg, gap: spacing.md, maxWidth: 1100, width: "100%", alignSelf: "center" },
  h2: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700", marginTop: spacing.sm },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  cell: { flexGrow: 1, flexBasis: 320 },
  privacy: { color: colors.muted, fontSize: fs.sm, lineHeight: 19 },
}));
