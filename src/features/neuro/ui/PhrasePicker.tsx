// Pick-list from localisation_proforma_v2_1.txt: tapping a phrase appends it to the case text.
// Every phrase is a positive finding (the localisation engine has no negation handling).
import { useState } from "react";
import { Text, TextInput, View } from "react-native";

import { makeStyles, useTheme } from "@/theme";
import { fs, radius, spacing } from "@/theme/tokens";
import { Icon } from "@/components/Icon";
import { caseStore } from "../caseStore";
import type { Proforma } from "../engine/types";
import { Tappable } from "./common";

const PLACEHOLDER = /\[(SIDE|OTHER SIDE|LEVEL|ROOT|AGE)\]/;

/** Title-case a proforma section heading for display: "CRANIAL NERVES" -> "Cranial nerves". */
export const sectionLabel = (t: string) => t.charAt(0) + t.slice(1).toLowerCase();

function fill(phrase: string, values: { side: "right" | "left"; level: string; root: string; age: string }) {
  const other = values.side === "right" ? "left" : "right";
  const out = phrase
    .replaceAll("[OTHER SIDE]", other)
    .replaceAll("[SIDE]", values.side)
    .replaceAll("[LEVEL]", values.level.trim())
    .replaceAll("[ROOT]", values.root.trim())
    .replaceAll("[AGE]", values.age.trim());
  return out.charAt(0).toUpperCase() + out.slice(1);
}

function PlaceholderForm({ phrase, onDone }: { phrase: string; onDone: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [side, setSide] = useState<"right" | "left">("right");
  const [level, setLevel] = useState("");
  const [root, setRoot] = useState("");
  const [age, setAge] = useState("");
  const needs = (p: string) => phrase.includes(p);
  const missing =
    (needs("[LEVEL]") && !level.trim()) || (needs("[ROOT]") && !root.trim()) || (needs("[AGE]") && !age.trim());
  const preview = fill(phrase, { side, level: level || "…", root: root || "…", age: age || "…" });

  return (
    <View style={styles.form}>
      {needs("[SIDE]") ? (
        <View style={styles.formRow} accessibilityRole="radiogroup" accessibilityLabel="Side">
          {(["right", "left"] as const).map((s) => (
            <Tappable
              key={s}
              onPress={() => setSide(s)}
              accessibilityRole="radio"
              accessibilityState={{ checked: side === s }}
              style={[styles.sideBtn, side === s && styles.sideBtnOn]}
            >
              <Text style={[styles.sideText, side === s && styles.sideTextOn]}>{s === "right" ? "Right" : "Left"}</Text>
            </Tappable>
          ))}
        </View>
      ) : null}
      {needs("[LEVEL]") ? (
        <TextInput
          value={level}
          onChangeText={setLevel}
          placeholder="Level, e.g. T10"
          placeholderTextColor={colors.muted}
          accessibilityLabel="Sensory level"
          style={styles.input}
        />
      ) : null}
      {needs("[ROOT]") ? (
        <TextInput
          value={root}
          onChangeText={setRoot}
          placeholder="Root, e.g. L5"
          placeholderTextColor={colors.muted}
          accessibilityLabel="Root"
          style={styles.input}
        />
      ) : null}
      {needs("[AGE]") ? (
        <TextInput
          value={age}
          onChangeText={(t) => setAge(t.replace(/[^0-9]/g, ""))}
          placeholder="Age in years"
          placeholderTextColor={colors.muted}
          keyboardType="number-pad"
          accessibilityLabel="Age in years"
          style={styles.input}
        />
      ) : null}
      <Text style={styles.preview}>{preview}</Text>
      <View style={styles.formRow}>
        <Tappable
          onPress={() => {
            caseStore.append(fill(phrase, { side, level, root, age }));
            onDone();
          }}
          disabled={missing}
          accessibilityRole="button"
          accessibilityState={{ disabled: missing }}
          style={[styles.addBtn, missing && { opacity: 0.5 }]}
        >
          <Icon name="plus" size={16} color={colors.onBrandPrimary} />
          <Text style={styles.addText}>Add</Text>
        </Tappable>
        <Tappable onPress={onDone} accessibilityRole="button" style={styles.cancelBtn}>
          <Text style={styles.cancelText}>Cancel</Text>
        </Tappable>
      </View>
    </View>
  );
}

export function PhraseList({ phrases }: { phrases: string[] }) {
  const styles = useStyles();
  const [pending, setPending] = useState<string | null>(null);
  return (
    <View style={{ gap: spacing.sm }}>
      <View style={styles.phrases}>
        {phrases.map((p) => (
          <Tappable
            key={p}
            onPress={() => (PLACEHOLDER.test(p) ? setPending(p) : caseStore.append(p))}
            accessibilityRole="button"
            accessibilityLabel={`Add finding: ${p.replace(/\[|\]/g, "")}`}
            style={[styles.phrase, pending === p && styles.phraseOn]}
          >
            <Text style={styles.phraseText}>{p}</Text>
          </Tappable>
        ))}
      </View>
      {pending ? <PlaceholderForm phrase={pending} onDone={() => setPending(null)} /> : null}
    </View>
  );
}

/** Collapsible proforma sections. */
export function PhrasePicker({ proforma, only }: { proforma: Proforma; only?: string[] }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [open, setOpen] = useState<string | null>(null);
  const sections = proforma.sections.filter((s) => s.phrases.length && (!only || only.includes(s.title)));
  return (
    <View style={{ gap: spacing.xs }}>
      {sections.map((s) => {
        const isOpen = open === s.title || sections.length === 1;
        return (
          <View key={s.title} style={styles.section}>
            {sections.length > 1 ? (
              <Tappable
                onPress={() => setOpen(isOpen ? null : s.title)}
                accessibilityRole="button"
                accessibilityState={{ expanded: isOpen }}
                style={styles.sectionHead}
              >
                <Text style={styles.sectionTitle}>{sectionLabel(s.title)}</Text>
                <Text style={styles.count}>{s.phrases.length}</Text>
                <Icon name={isOpen ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
              </Tappable>
            ) : null}
            {isOpen ? (
              <View style={styles.sectionBody}>
                <PhraseList phrases={s.phrases} />
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  section: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surface },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 44,
    paddingHorizontal: spacing.md,
  },
  sectionTitle: { flex: 1, color: colors.onSurface, fontSize: fs.base, fontWeight: "600" },
  count: { color: colors.muted, fontSize: fs.sm },
  sectionBody: { padding: spacing.md, paddingTop: spacing.xs },
  phrases: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  phrase: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceTertiary,
    maxWidth: "100%",
  },
  phraseOn: { borderColor: colors.brandPrimary },
  phraseText: { color: colors.onSurfaceTertiary, fontSize: fs.sm },
  form: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.surfaceSecondary },
  formRow: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" },
  sideBtn: {
    minHeight: 44,
    minWidth: 88,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  sideBtnOn: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  sideText: { color: colors.onSurface, fontSize: fs.base, fontWeight: "600" },
  sideTextOn: { color: colors.onBrandPrimary },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    color: colors.onSurface,
    backgroundColor: colors.surface,
    fontSize: fs.base,
  },
  preview: { color: colors.onSurfaceSecondary, fontSize: fs.sm, fontStyle: "italic" },
  addBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: colors.brandPrimary,
  },
  addText: { color: colors.onBrandPrimary, fontSize: fs.base, fontWeight: "700" },
  cancelBtn: { minHeight: 44, justifyContent: "center", paddingHorizontal: spacing.md },
  cancelText: { color: colors.onSurfaceSecondary, fontSize: fs.base, fontWeight: "600" },
}));
