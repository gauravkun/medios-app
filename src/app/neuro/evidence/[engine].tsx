// "How good is this?": held-out test results for one engine.
import type React from "react";
import { ScrollView, Text, View } from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { makeStyles } from "@/theme";
import { fs, radius, spacing } from "@/theme/tokens";
import { AppHeader, Loading } from "@/components/ui";
import { useNeuroEngines } from "@/features/neuro/hooks";
import { LOGIC_IDS, type ClassMetrics, type LogicId } from "@/features/neuro/engine";
import { LEVEL_NAMES, LOGIC_NAMES, prettyId } from "@/features/neuro/engine/labels";
import { backOrHub, Notice } from "@/features/neuro/ui/common";
import locMetrics from "@/features/neuro/data/localisation_metrics.json";

/** Below this many held-out cases a figure is shown with a warning badge. */
const FEW_CASES = 20;

type Row = { name: string; m: Pick<ClassMetrics, "n" | "sensitivity" | "specificity" | "PPV" | "NPV"> };

function MetricsTable({ rows }: { rows: Row[] }) {
  const styles = useStyles();
  const pct = (v: number | null) => (v == null ? "—" : `${v.toFixed(1)}%`);
  const cols = ["Cases", "Sensitivity", "Specificity", "PPV", "NPV"];
  return (
    <ScrollView horizontal contentContainerStyle={styles.tableScroll} accessibilityLabel="Test results table">
      <View style={styles.table} accessibilityRole="list">
        <View style={[styles.tr, styles.thRow]}>
          <Text style={[styles.th, styles.nameCol]}>Result</Text>
          {cols.map((c) => (
            <Text key={c} style={[styles.th, styles.numCol]}>
              {c}
            </Text>
          ))}
        </View>
        {rows.map(({ name, m }) => (
          <View key={name} style={styles.tr}>
            <View style={[styles.nameCol, styles.nameCell]}>
              <Text style={styles.td}>{name}</Text>
              {m.n < FEW_CASES ? (
                <View style={styles.badge} accessibilityLabel={`Warning: only ${m.n} test cases`}>
                  <Text style={styles.badgeText}>Few cases ({m.n})</Text>
                </View>
              ) : null}
            </View>
            <Text style={[styles.td, styles.numCol]}>{m.n}</Text>
            <Text style={[styles.td, styles.numCol]}>{pct(m.sensitivity)}</Text>
            <Text style={[styles.td, styles.numCol]}>{pct(m.specificity)}</Text>
            <Text style={[styles.td, styles.numCol]}>{pct(m.PPV)}</Text>
            <Text style={[styles.td, styles.numCol]}>{pct(m.NPV)}</Text>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

export default function Evidence() {
  const styles = useStyles();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { engine } = useLocalSearchParams<{ engine: string }>();
  const engines = useNeuroEngines();
  const isLogic = LOGIC_IDS.includes(engine as LogicId);

  let body: React.ReactNode;
  if (engine === "localisation") {
    const v = locMetrics.metrics.pmc_test.v2_1;
    const rows = Object.entries(v.levels).map(([level, m]) => ({
      name: LEVEL_NAMES[level as keyof typeof LEVEL_NAMES] ?? prettyId(level),
      m: m as Row["m"],
    }));
    body = (
      <>
        <Text style={styles.lead}>
          Localisation engine v2.1, tested on {v.n.toLocaleString("en-GB")} unseen published case reports
          (PMC-Patients). Overall accuracy {v.accuracy}%.
        </Text>
        <Notice>
          Brainstem sensitivity is only 45%: most brainstem lesions are missed. There is no separate cerebellum level,
          so cerebellar lesions are placed elsewhere.
        </Notice>
        <Notice tone="info">
          No negation handling: &quot;no diplopia&quot; counts as diplopia. Enter only findings that are present.
        </Notice>
        <MetricsTable rows={rows} />
      </>
    );
  } else if (isLogic) {
    if (!engines.data) body = <Loading label="Loading results…" />;
    else {
      const logic = engines.data.logics[engine as LogicId].logic;
      const v2 = logic.test_results.v2_data_tuned.pmc_heldout;
      body = (
        <>
          <Text style={styles.lead}>
            {logic.title}. Source: {logic.source}.
          </Text>
          <Text style={styles.lead}>
            Tested on {v2.n.toLocaleString("en-GB")} held-out published case reports (PMC-Patients); accuracy{" "}
            {v2.accuracy}%. Each diagnosis is scored one-versus-rest.
          </Text>
          {engine === "stroke_type" ? (
            <Notice tone="error">
              Bedside accuracy is only about 59%. Clinical features cannot reliably separate infarct from haemorrhage,
              so CT head always comes first; treat this logic&apos;s ranking as a prior only.
            </Notice>
          ) : null}
          <MetricsTable rows={Object.entries(v2.classes).map(([dx, m]) => ({ name: prettyId(dx), m }))} />
        </>
      );
    }
  } else {
    body = <Text style={styles.lead}>Unknown engine.</Text>;
  }

  const title =
    engine === "localisation" ? "Localisation" : isLogic ? LOGIC_NAMES[engine as LogicId].title : "Evidence";
  return (
    <View style={styles.container}>
      <Stack.Screen options={{ presentation: "modal" }} />
      <AppHeader title="How good is this?" subtitle={title} onBack={() => backOrHub(router)} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}>
        {body}
        <Text style={styles.foot}>
          PPV and NPV depend on how common each condition is in published case reports, which differs from a clinic.
          Case reports over-represent rare and dramatic presentations. Decision support, not a diagnosis.
        </Text>
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surface },
  content: { padding: spacing.lg, gap: spacing.md },
  lead: { color: colors.onSurface, fontSize: fs.base, lineHeight: 22 },
  foot: { color: colors.muted, fontSize: fs.sm, lineHeight: 19 },
  tableScroll: { paddingBottom: spacing.xs },
  table: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, overflow: "hidden" },
  tr: { flexDirection: "row", borderTopWidth: 1, borderTopColor: colors.border, minHeight: 44, alignItems: "center" },
  thRow: { borderTopWidth: 0, backgroundColor: colors.surfaceTertiary },
  th: {
    color: colors.onSurface,
    fontSize: fs.sm,
    fontWeight: "700",
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
  },
  td: { color: colors.onSurface, fontSize: fs.sm, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm },
  nameCol: { width: 200 },
  nameCell: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 4 },
  numCol: { width: 96, textAlign: "right" },
  // Dark text on a light badge with an amber border: white on amber fails WCAG AA for small text.
  badge: {
    borderWidth: 1,
    borderColor: colors.warning,
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginLeft: spacing.sm,
  },
  badgeText: { color: colors.onSurface, fontSize: 11, fontWeight: "700" },
}));
