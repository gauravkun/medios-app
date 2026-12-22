// CNS examination as a step-by-step checklist (Harrison Ch 422 scheme). Each section offers the matching
// proforma findings; tapping one appends it to the shared case text.
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { makeStyles, useTheme } from "@/theme";
import { fs, radius, spacing } from "@/theme/tokens";
import { AppHeader, EmptyState, Loading } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { useEncounterCase, useKnowledgeBase } from "@/features/neuro/hooks";
import type { KbSection, Proforma, TableBlock } from "@/features/neuro/engine/types";
import { backOrHub, Disclaimer, PrivacyNote, Tappable } from "@/features/neuro/ui/common";
import { KbBlockView } from "@/features/neuro/ui/kb";
import { PhrasePicker } from "@/features/neuro/ui/PhrasePicker";
import proformaJson from "@/features/neuro/data/proforma.json";

const proforma = proformaJson as Proforma;

// Exam section (by title prefix) -> proforma sections with the matching findings.
const FINDINGS: [RegExp, string[]][] = [
  [/^Mental status/, ["MENTAL STATE"]],
  [/^Cranial nerves/, ["CRANIAL NERVES"]],
  [/^Motor/, ["MOTOR INSPECTION AND TONE", "MOTOR POWER AND PATTERN"]],
  [/^Reflexes/, ["TENDON JERKS"]],
  [/^Sensory/, ["SENSIBILITY"]],
  [/^Coordination and gait/, ["COORDINATION", "STANCE AND WALKING"]],
];

/** One checklist step per table row: the first column names the step, the rest describe it. */
function steps(s: KbSection) {
  return s.blocks
    .filter((b): b is TableBlock => b.type === "table")
    .flatMap((t, ti) =>
      t.rows.map((row, ri) => {
        const [first, ...rest] = t.columns;
        return {
          key: `${s.id}-${ti}-${ri}`,
          title: row[first] ?? "",
          detail: rest
            .map((c) => (row[c] ? `${c}: ${row[c]}` : ""))
            .filter(Boolean)
            .join("\n"),
        };
      }),
    );
}

export default function CnsExam() {
  const styles = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const kb = useKnowledgeBase();
  const { encounter } = useLocalSearchParams<{ encounter?: string }>();
  const { ready, label, text } = useEncounterCase(encounter);
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [open, setOpen] = useState<string | null>(null);

  if (!encounter) {
    return (
      <View style={styles.container}>
        <AppHeader title="CNS examination" onBack={() => backOrHub(router)} />
        <EmptyState
          icon="user"
          title="Open this from a patient's encounter"
          subtitle="Findings are added to one encounter's neurology case. Open the patient, then the encounter, then Neurology."
        />
      </View>
    );
  }
  if (kb.isLoading || !ready) {
    return (
      <View style={styles.container}>
        <AppHeader title="CNS examination" onBack={() => backOrHub(router, encounter)} />
        <Loading label="Loading the examination scheme…" />
      </View>
    );
  }
  if (!kb.data) {
    return (
      <View style={styles.container}>
        <AppHeader title="CNS examination" onBack={() => backOrHub(router, encounter)} />
        <EmptyState icon="alert-triangle" title="Could not load the examination scheme" />
      </View>
    );
  }

  const exam = kb.data.exam;
  return (
    <View style={styles.container}>
      <AppHeader title="CNS examination" subtitle={label || undefined} onBack={() => backOrHub(router, encounter)} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}>
        <Text style={styles.summary}>{exam.summary}</Text>
        <Text style={styles.provenance}>Source: {exam.provenance}</Text>
        <Disclaimer />
        <PrivacyNote />
        <Tappable
          onPress={() => router.push({ pathname: "/neuro/case", params: { encounter } })}
          accessibilityRole="button"
          style={styles.caseBtn}
        >
          <Icon name="edit-3" size={18} color={colors.onBrandPrimary} />
          <Text style={styles.caseBtnText}>
            Open case workspace{text ? ` (${text.split(/(?<=\.)\s+/).filter(Boolean).length} findings)` : ""}
          </Text>
        </Tappable>

        {exam.sections.map((s) => {
          const isOpen = open === s.id;
          const list = steps(s);
          const doneCount = list.filter((x) => done[x.key]).length;
          const findingSections = FINDINGS.find(([rx]) => rx.test(s.title))?.[1];
          const other = s.blocks.filter((b) => b.type !== "table");
          return (
            <View key={s.id} style={styles.section}>
              <Tappable
                onPress={() => setOpen(isOpen ? null : s.id)}
                accessibilityRole="button"
                accessibilityState={{ expanded: isOpen }}
                style={styles.sectionHead}
              >
                <Text style={styles.sectionTitle}>{s.title}</Text>
                {list.length ? (
                  <Text style={styles.progress}>
                    {doneCount}/{list.length}
                  </Text>
                ) : null}
                <Icon name={isOpen ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
              </Tappable>
              {isOpen ? (
                <View style={styles.sectionBody}>
                  {list.map((step) => (
                    <Tappable
                      key={step.key}
                      onPress={() => setDone((d) => ({ ...d, [step.key]: !d[step.key] }))}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: !!done[step.key] }}
                      accessibilityLabel={`${step.title} examined`}
                      style={styles.step}
                    >
                      <Icon name={done[step.key] ? "check-square" : "square"} size={20} color={colors.brandPrimary} />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.stepTitle, done[step.key] && styles.stepDone]}>{step.title}</Text>
                        {step.detail ? <Text style={styles.stepDetail}>{step.detail}</Text> : null}
                      </View>
                    </Tappable>
                  ))}
                  {other.map((b, i) => (
                    <KbBlockView key={i} b={b} />
                  ))}
                  {findingSections ? (
                    <View style={styles.findings}>
                      <Text style={styles.findingsTitle}>Abnormal findings: tap to add to the case</Text>
                      <PhrasePicker proforma={proforma} only={findingSections} />
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  content: { padding: spacing.lg, gap: spacing.md, maxWidth: 960, width: "100%", alignSelf: "center" },
  summary: { color: colors.onSurface, fontSize: fs.base, lineHeight: 22 },
  provenance: { color: colors.muted, fontSize: fs.sm, fontStyle: "italic" },
  caseBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: colors.brandPrimary,
    alignSelf: "flex-start",
  },
  caseBtnText: { color: colors.onBrandPrimary, fontSize: fs.base, fontWeight: "700" },
  section: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 52,
    paddingHorizontal: spacing.lg,
  },
  sectionTitle: { flex: 1, color: colors.onSurface, fontSize: fs.base, fontWeight: "700" },
  progress: { color: colors.muted, fontSize: fs.sm },
  sectionBody: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, gap: spacing.sm },
  step: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start", paddingVertical: spacing.sm, minHeight: 44 },
  stepTitle: { color: colors.onSurface, fontSize: fs.base, fontWeight: "600" },
  stepDone: { color: colors.muted },
  stepDetail: { color: colors.onSurfaceSecondary, fontSize: fs.sm, lineHeight: 19, marginTop: 2 },
  findings: { gap: spacing.sm, marginTop: spacing.sm },
  findingsTitle: { color: colors.onSurfaceSecondary, fontSize: fs.sm, fontWeight: "700" },
}));
