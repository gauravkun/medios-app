// Rows shared by the encounter and document lists.
import { memo } from "react";
import { Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";

import { Icon } from "@/components/Icon";
import { Badge, Card } from "@/components/ui";
import { statusTone } from "@/features/history";
import { makeStyles, useTheme } from "@/theme";
import { fs, radius, spacing } from "@/theme/tokens";
import { amendedLabel, documentDetail, documentOrigin, type DocumentItem } from "./documents";
import { formatDate, formatDateTime, patientName, statusKey, statusLabel } from "./format";
import type { EarlierEncounter, HubEncounter } from "./list";

/** With `onRemove` the row offers removal, except while an addendum is open: that encounter was completed once. */
export const EncounterRow = memo(function EncounterRow({
  encounter: e,
  showPatient,
  onRemove,
}: {
  encounter: HubEncounter;
  showPatient?: boolean;
  onRemove?: (e: HubEncounter) => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const complaint = e.presenting_complaint || "No complaint recorded";
  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push(`/history/${e.id}`)}
        style={({ pressed }) => [styles.main, pressed && styles.pressed]}
        testID={`encounter-${e.id}`}
      >
        <Text style={styles.title}>{showPatient ? patientName(e.patient) : complaint}</Text>
        {showPatient ? <Text style={styles.text}>{complaint}</Text> : null}
        <Text style={styles.muted}>{[formatDateTime(e.encounter_at), e.setting].filter(Boolean).join(" · ")}</Text>
        <View style={styles.badges}>
          <Badge label={statusLabel(e.status)} tone={statusTone(e.status)} />
          {e.open_addendum ? <Badge label="Addendum open" tone="danger" /> : null}
        </View>
      </Pressable>
      {onRemove && !e.open_addendum ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Remove encounter: ${patientName(e.patient)}, ${complaint}`}
          onPress={() => onRemove(e)}
          style={({ pressed }) => [styles.remove, pressed && styles.pressed]}
          testID={`encounter-remove-${e.id}`}
        >
          <Icon name="trash-2" size={18} color={colors.muted} />
        </Pressable>
      ) : null}
    </View>
  );
});

/** An encounter written in the form used before the encounter hub. */
export const EarlierEncounterRow = memo(function EarlierEncounterRow({
  encounter: e,
}: {
  encounter: EarlierEncounter;
}) {
  const styles = useStyles();
  const router = useRouter();
  const complaints = e.complaints?.length ?? 0;
  return (
    <Card onPress={() => router.push(`/encounter/${e.id}`)} testID={`earlier-encounter-${e.id}`}>
      <Text style={styles.title}>{[e.encounter_type, e.department].filter(Boolean).join(" · ") || "Encounter"}</Text>
      <Text style={styles.muted}>
        {formatDate(e.encounter_date)} · {complaints} complaint{complaints === 1 ? "" : "s"} recorded
      </Text>
      <View style={styles.badges}>
        <Badge label="Earlier form" />
        <Badge label={statusLabel(e.status)} tone={statusTone(statusKey(e.status))} />
      </View>
    </Card>
  );
});

export const DocumentRow = memo(function DocumentRow({ document: d }: { document: DocumentItem }) {
  const styles = useStyles();
  const router = useRouter();
  const origin = documentOrigin(d);
  const amended = amendedLabel(d);
  return (
    <Card onPress={() => router.push(`/document/${d.id}`)} testID={`document-${d.id}`}>
      <Text style={styles.title}>{d.title}</Text>
      <Text style={styles.muted}>{documentDetail(d)}</Text>
      {origin || amended ? (
        <View style={styles.badges}>
          {origin ? <Badge label={origin} tone={origin === "AI draft" ? "warning" : "info"} /> : null}
          {amended ? <Badge label={amended} /> : null}
        </View>
      ) : null}
    </Card>
  );
});

export function RowGap() {
  return <View style={gap} />;
}
const gap = { height: spacing.sm };

const useStyles = makeStyles((colors) => ({
  card: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  main: { flex: 1, padding: spacing.lg },
  pressed: { opacity: 0.7 },
  remove: { width: 48, minHeight: 48, alignItems: "center", justifyContent: "center", marginRight: spacing.xs },
  title: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "600" },
  text: { color: colors.onSurface, fontSize: fs.base, marginTop: 2 },
  muted: { color: colors.muted, fontSize: fs.base, marginTop: 2 },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.sm },
}));
