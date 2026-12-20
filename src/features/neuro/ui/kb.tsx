// Knowledge-base blocks: tables (scroll sideways inside their own container), paragraphs and lists.
import { ScrollView, Text, View } from "react-native";

import { makeStyles } from "@/theme";
import { fs, radius, spacing } from "@/theme/tokens";
import type { KbBlock, KbSection, TableBlock } from "../engine/types";

const PARTLY = "harrison_text_partly_completed_from_standard_sources";

/** Width of a table column: wider when there are fewer columns, so short tables still fill the row. */
const colWidth = (n: number) => (n <= 2 ? 260 : n <= 4 ? 220 : 180);

export function KbTable({ t, highlight }: { t: TableBlock; highlight?: string }) {
  const styles = useStyles();
  const w = colWidth(t.columns.length);
  const q = highlight?.trim().toLowerCase();
  return (
    <View style={styles.tableWrap}>
      {t.title ? (
        <Text style={styles.tableTitle} accessibilityRole="header">
          {t.title}
        </Text>
      ) : null}
      <ScrollView
        horizontal
        nestedScrollEnabled
        contentContainerStyle={{ flexGrow: 1 }}
        accessibilityLabel={t.title ?? "Table"}
      >
        <View style={styles.table}>
          <View style={[styles.tr, styles.thRow]}>
            {t.columns.map((c) => (
              <Text key={c} style={[styles.th, { width: w }]}>
                {c}
              </Text>
            ))}
          </View>
          {t.rows.map((row, i) => (
            <View key={i} style={[styles.tr, i % 2 === 1 && styles.zebra]}>
              {t.columns.map((c) => {
                const cell = row[c] ?? "";
                const hit = !!q && cell.toLowerCase().includes(q);
                return (
                  <Text key={c} style={[styles.td, { width: w }, hit && styles.hit]}>
                    {cell}
                  </Text>
                );
              })}
            </View>
          ))}
        </View>
      </ScrollView>
      {t.provenance === PARTLY ? (
        <Text style={styles.provenance}>
          Partly completed from standard sources (not all of this table could be taken from Harrison); lower citation
          confidence.
        </Text>
      ) : null}
      {t.note ? <Text style={styles.provenance}>{t.note}</Text> : null}
    </View>
  );
}

export function KbBlockView({ b, highlight }: { b: KbBlock; highlight?: string }) {
  const styles = useStyles();
  if (b.type === "table") return <KbTable t={b} highlight={highlight} />;
  if (b.type === "paragraph") return <Text style={styles.para}>{b.text}</Text>;
  return (
    <View style={{ gap: 4 }}>
      {b.items.map((item, i) => (
        <Text key={i} style={styles.para}>
          {b.ordered ? `${i + 1}.` : "\u2022"} {item}
        </Text>
      ))}
    </View>
  );
}

export function KbSectionView({ s, highlight }: { s: KbSection; highlight?: string }) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle} accessibilityRole="header">
        {s.title}
      </Text>
      {s.harrison_refs?.length ? <Text style={styles.refs}>Harrison {s.harrison_refs.join(", ")}</Text> : null}
      {s.blocks.map((b, i) => (
        <KbBlockView key={i} b={b} highlight={highlight} />
      ))}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  section: { gap: spacing.md, paddingBottom: spacing.lg },
  sectionTitle: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },
  refs: { color: colors.muted, fontSize: fs.sm, marginTop: -spacing.sm },
  para: { color: colors.onSurface, fontSize: fs.base, lineHeight: 22 },
  tableWrap: { gap: spacing.xs },
  tableTitle: { color: colors.onSurfaceSecondary, fontSize: fs.base, fontWeight: "700" },
  table: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    overflow: "hidden",
    backgroundColor: colors.surface,
  },
  tr: { flexDirection: "row", borderTopWidth: 1, borderTopColor: colors.border },
  thRow: { borderTopWidth: 0, backgroundColor: colors.surfaceTertiary },
  zebra: { backgroundColor: colors.surfaceSecondary },
  th: { color: colors.onSurface, fontSize: fs.sm, fontWeight: "700", padding: spacing.sm },
  td: { color: colors.onSurface, fontSize: fs.sm, lineHeight: 19, padding: spacing.sm },
  hit: { backgroundColor: colors.brandSecondary, fontWeight: "700" },
  provenance: { color: colors.onSurfaceSecondary, fontSize: fs.sm, fontStyle: "italic" },
}));
