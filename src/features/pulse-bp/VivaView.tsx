import { useMemo, useState } from "react";
import { View, Text, Pressable } from "react-native";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs } from "@/theme/tokens";
import { Icon } from "@/components/Icon";
import { Button, Card, Chip } from "@/components/ui";

type Q = { section: string; q: string; a: string };

/** Viva mode: self-test questions, tap to reveal the answer, mark known/review. */
export function VivaView({ viva, sections }: { viva: Q[]; sections: any[] }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [filter, setFilter] = useState("all");
  const [shown, setShown] = useState<Record<number, boolean>>({});
  const [known, setKnown] = useState<Record<number, boolean>>({});
  const items = useMemo(
    () => viva.map((q, i) => ({ ...q, i })).filter((q) => filter === "all" || q.section === filter),
    [viva, filter],
  );
  const used = sections.filter((s) => viva.some((q) => q.section === s.id));
  const knownCount = items.filter((q) => known[q.i]).length;

  return (
    <View style={{ gap: spacing.md }} testID="pbp-viva">
      <View style={styles.wrap}>
        <Chip label="All" selected={filter === "all"} onPress={() => setFilter("all")} testID="viva-filter-all" />
        {used.map((s) => (
          <Chip
            key={s.id}
            label={s.title}
            selected={filter === s.id}
            onPress={() => setFilter(s.id)}
            testID={`viva-filter-${s.id}`}
          />
        ))}
      </View>
      <View style={styles.rowBetween}>
        <Text style={styles.muted} testID="viva-score">
          {knownCount}/{items.length} marked as known
        </Text>
        <Button
          title="Reset"
          variant="ghost"
          icon="refresh-cw"
          onPress={() => {
            setShown({});
            setKnown({});
          }}
          testID="viva-reset"
        />
      </View>
      {items.map((q, n) => (
        <Card key={q.i} style={{ gap: spacing.sm }} testID={`viva-q-${q.i}`}>
          <Pressable
            onPress={() => setShown((s) => ({ ...s, [q.i]: !s[q.i] }))}
            style={styles.qRow}
            testID={`viva-toggle-${q.i}`}
          >
            <Text style={styles.q}>
              Q{n + 1}. {q.q}
            </Text>
            <Icon name={shown[q.i] ? "eye-off" : "eye"} size={18} color={colors.muted} />
          </Pressable>
          {shown[q.i] ? (
            <>
              <Text style={styles.a} testID={`viva-answer-${q.i}`}>
                {q.a}
              </Text>
              <View style={styles.wrap}>
                <Chip
                  label="✓ I knew this"
                  selected={!!known[q.i]}
                  onPress={() => setKnown((k) => ({ ...k, [q.i]: !k[q.i] }))}
                  testID={`viva-known-${q.i}`}
                />
              </View>
            </>
          ) : (
            <Text style={styles.muted}>Tap to reveal the answer</Text>
          )}
        </Card>
      ))}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  qRow: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start", minHeight: 44 },
  q: { flex: 1, color: colors.onSurface, fontSize: fs.base, fontWeight: "700", lineHeight: 21 },
  a: { color: colors.onSurfaceSecondary, fontSize: fs.base, lineHeight: 21 },
  muted: { color: colors.muted, fontSize: fs.sm },
}));
