import { View, Text } from "react-native";
import { makeStyles } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { Card } from "@/components/ui";

type Edu = { tip: string; definition: string; technique: string[]; normal: string; abnormal: string[] };

/** Educational mode: definition, technique, normal and abnormal findings per section + reference table. */
export function LearnView({
  sections,
  education,
  reference,
}: {
  sections: any[];
  education: Record<string, Edu>;
  reference: any[];
}) {
  const styles = useStyles();
  return (
    <View style={{ gap: spacing.md }} testID="pbp-learn">
      <Card style={{ gap: spacing.sm }} testID="pbp-learn-ranges">
        <Text style={styles.title}>Adult reference ranges</Text>
        {reference.map((r) => (
          <View key={r.param} style={styles.row}>
            <Text style={styles.param}>{r.param}</Text>
            <Text style={styles.normal}>✓ {r.normal}</Text>
            <Text style={styles.abn}>{r.abnormal}</Text>
          </View>
        ))}
        <Text style={styles.muted}>
          Children, pregnancy and the elderly have different thresholds. One reading never establishes a diagnosis.
        </Text>
      </Card>
      {sections
        .filter((s) => education[s.id])
        .map((s) => {
          const e = education[s.id];
          return (
            <Card key={s.id} style={{ gap: spacing.sm }} testID={`pbp-learn-${s.id}`}>
              <Text style={styles.title}>{s.title}</Text>
              <Text style={styles.body}>
                <Text style={styles.h}>Definition. </Text>
                {e.definition}
              </Text>
              <Text style={styles.h}>Technique</Text>
              {e.technique.map((t, i) => (
                <Text key={i} style={styles.body}>
                  {i + 1}. {t}
                </Text>
              ))}
              <View style={styles.normalBox}>
                <Text style={styles.body}>
                  <Text style={styles.h}>Normal: </Text>
                  {e.normal}
                </Text>
              </View>
              <Text style={styles.h}>Abnormal findings & significance</Text>
              {e.abnormal.map((t, i) => (
                <Text key={i} style={styles.body}>
                  • {t}
                </Text>
              ))}
            </Card>
          );
        })}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  title: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },
  h: { color: colors.onSurface, fontSize: fs.base, fontWeight: "700" },
  body: { color: colors.onSurfaceSecondary, fontSize: fs.base, lineHeight: 21 },
  muted: { color: colors.muted, fontSize: fs.sm, lineHeight: 18 },
  row: { gap: 2, paddingVertical: spacing.xs, borderBottomWidth: 1, borderBottomColor: colors.divider },
  param: { color: colors.onSurface, fontSize: fs.base, fontWeight: "700" },
  normal: { color: colors.success, fontSize: fs.sm, fontWeight: "600" },
  abn: { color: colors.onSurfaceSecondary, fontSize: fs.sm },
  normalBox: { backgroundColor: colors.surfaceTertiary, padding: spacing.sm, borderRadius: radius.sm },
}));
