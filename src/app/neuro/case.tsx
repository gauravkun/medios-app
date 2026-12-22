// Case workspace: one case text shared by every neurology engine, results update as you type.
import { useMemo } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View, useWindowDimensions } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { makeStyles, useTheme } from "@/theme";
import { fs, radius, spacing } from "@/theme/tokens";
import { AppHeader, Loading, EmptyState } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { caseStore } from "@/features/neuro/caseStore";
import { useDebounced, useEncounterCase, useNeuroEngines } from "@/features/neuro/hooks";
import {
  LOGIC_IDS,
  localise,
  mergeNextTests,
  runLogics,
  suggestLogics,
  type LogicId,
  type Proforma,
} from "@/features/neuro/engine";
import { LOGIC_NAMES } from "@/features/neuro/engine/labels";
import { backOrHub, Disclaimer, PrivacyNote, Tappable } from "@/features/neuro/ui/common";
import { PhrasePicker } from "@/features/neuro/ui/PhrasePicker";
import { LocalisationPanel, LogicPanel, NextTestsPanel } from "@/features/neuro/ui/results";
import proformaJson from "@/features/neuro/data/proforma.json";

const proforma = proformaJson as Proforma;
const WIDE = 900;

export default function CaseWorkspace() {
  const styles = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;
  const { encounter } = useLocalSearchParams<{ encounter?: string }>();
  const { ready, label, text, manual } = useEncounterCase(encounter);
  const engines = useNeuroEngines();
  const debounced = useDebounced(text, 300);

  const suggested = useMemo(() => new Set(suggestLogics(debounced)), [debounced]);
  const selected = useMemo(() => LOGIC_IDS.filter((id) => manual[id] ?? suggested.has(id)), [manual, suggested]);

  const results = useMemo(() => {
    if (!engines.data || !debounced.trim()) return null;
    const loc = localise(engines.data, debounced);
    const logics = runLogics(engines.data, selected, debounced);
    const tests = mergeNextTests(
      { level: loc.probs[0].level, tests: loc.lowConfidence ? [] : loc.tests },
      logics
        .filter((l) => !l.lowConfidence)
        .map((l) => ({
          logic: l.id,
          dx: l.ranked[0].dx,
          tests: engines.data.logics[l.id as LogicId].logic.classes[l.ranked[0].dx]?.next_tests ?? [],
        })),
    );
    return { loc, logics, tests };
  }, [engines.data, debounced, selected]);

  const input = (
    <View style={styles.col}>
      <Disclaimer />
      <Text style={styles.h2} accessibilityRole="header">
        Case
      </Text>
      <View style={styles.hint}>
        <Icon name="alert-circle" size={16} color={colors.warning} />
        <Text style={styles.hintText}>
          Write only findings that are present. The localisation engine reads &quot;no diplopia&quot; as diplopia.
        </Text>
      </View>
      <TextInput
        value={text}
        onChangeText={caseStore.setText}
        multiline
        textAlignVertical="top"
        placeholder="e.g. 62-year-old with sudden right facial droop and right arm weakness, difficulty speaking"
        placeholderTextColor={colors.muted}
        accessibilityLabel="Case text"
        style={styles.textArea}
        testID="neuro-case-text"
      />
      <View style={styles.row}>
        <Tappable
          onPress={caseStore.clear}
          accessibilityRole="button"
          style={styles.ghostBtn}
          disabled={!text}
          accessibilityState={{ disabled: !text }}
        >
          <Icon name="x" size={16} color={colors.onSurfaceSecondary} />
          <Text style={styles.ghostText}>Clear case</Text>
        </Tappable>
        <Tappable
          onPress={() => router.push({ pathname: "/neuro/exam", params: { encounter } })}
          accessibilityRole="button"
          style={styles.ghostBtn}
        >
          <Icon name="clipboard" size={16} color={colors.onSurfaceSecondary} />
          <Text style={styles.ghostText}>Examination checklist</Text>
        </Tappable>
      </View>
      <PrivacyNote />

      <Text style={styles.h2} accessibilityRole="header">
        Diagnostic logics
      </Text>
      <Text style={styles.muted}>Suggested from the case text; tap to switch any logic on or off.</Text>
      <View style={styles.logicChips}>
        {LOGIC_IDS.map((id) => {
          const on = selected.includes(id);
          return (
            <Tappable
              key={id}
              onPress={() => caseStore.setLogic(id, !on)}
              accessibilityRole="switch"
              accessibilityState={{ checked: on }}
              accessibilityLabel={`${LOGIC_NAMES[id].title}${suggested.has(id) ? ", suggested" : ""}`}
              style={[styles.logicChip, on && styles.logicChipOn]}
            >
              <Icon
                name={on ? "check" : "plus"}
                size={14}
                color={on ? colors.onBrandPrimary : colors.onSurfaceTertiary}
              />
              <Text style={[styles.logicChipText, on && styles.logicChipTextOn]}>{LOGIC_NAMES[id].title}</Text>
              {suggested.has(id) ? (
                <Text style={[styles.suggested, on && styles.logicChipTextOn]}>suggested</Text>
              ) : null}
            </Tappable>
          );
        })}
      </View>

      <Text style={styles.h2} accessibilityRole="header">
        Add findings
      </Text>
      <PhrasePicker proforma={proforma} />
    </View>
  );

  const output = (
    <View style={styles.col} accessibilityLiveRegion="polite">
      {engines.isLoading ? (
        <Loading label="Loading the neurology engines…" />
      ) : engines.isError ? (
        <EmptyState
          icon="alert-triangle"
          title="Could not load the engines"
          subtitle="Check the connection and reopen this screen."
        />
      ) : !results ? (
        <EmptyState
          icon="edit-3"
          title="Describe the case"
          subtitle="Type findings or tap them in the pick-list. Results update as you write."
        />
      ) : (
        <>
          <LocalisationPanel r={results.loc} />
          {results.logics.map((r) => (
            <LogicPanel key={r.id} r={r} />
          ))}
          <NextTestsPanel groups={results.tests} stroke={selected.includes("stroke_type")} />
          <Disclaimer compact />
        </>
      )}
    </View>
  );

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <AppHeader
        title="Neurology case"
        subtitle={label || "Decision support, not a diagnosis"}
        onBack={() => backOrHub(router, encounter)}
      />
      {!encounter ? (
        <EmptyState
          icon="user"
          title="Open this from a patient's encounter"
          subtitle="The neurology case belongs to one encounter. Open the patient, then the encounter, then Neurology."
        />
      ) : !ready ? (
        <Loading />
      ) : wide ? (
        <View style={styles.wide}>
          <ScrollView
            style={styles.pane}
            contentContainerStyle={[styles.paneContent, { paddingBottom: insets.bottom + 40 }]}
          >
            {input}
          </ScrollView>
          <ScrollView
            style={styles.pane}
            contentContainerStyle={[styles.paneContent, { paddingBottom: insets.bottom + 40 }]}
          >
            {output}
          </ScrollView>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[styles.paneContent, { paddingBottom: insets.bottom + 40 }]}
          keyboardShouldPersistTaps="handled"
        >
          {input}
          <Text style={[styles.h2, { marginTop: spacing.lg }]} accessibilityRole="header">
            Results
          </Text>
          {output}
        </ScrollView>
      )}
    </KeyboardAvoidingView>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  wide: { flex: 1, flexDirection: "row" },
  pane: { flex: 1 },
  paneContent: { padding: spacing.lg, gap: spacing.md },
  col: { gap: spacing.md },
  h2: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },
  muted: { color: colors.muted, fontSize: fs.sm },
  hint: {
    flexDirection: "row",
    gap: spacing.sm,
    alignItems: "center",
    borderLeftWidth: 3,
    borderLeftColor: colors.warning,
    backgroundColor: colors.surface,
    padding: spacing.sm,
    borderRadius: radius.sm,
  },
  hintText: { flex: 1, color: colors.onSurface, fontSize: fs.sm, fontWeight: "600" },
  textArea: {
    minHeight: 160,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    fontSize: fs.base,
    lineHeight: 22,
    color: colors.onSurface,
  },
  row: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" },
  ghostBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  ghostText: { color: colors.onSurfaceSecondary, fontSize: fs.sm, fontWeight: "600" },
  logicChips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  logicChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceTertiary,
  },
  logicChipOn: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  logicChipText: { color: colors.onSurfaceTertiary, fontSize: fs.sm, fontWeight: "600" },
  logicChipTextOn: { color: colors.onBrandPrimary },
  suggested: { color: colors.onSurfaceTertiary, fontSize: 11, fontStyle: "italic" },
}));
