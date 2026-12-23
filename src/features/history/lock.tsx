// The lock rule of the encounter form, shared by every section (medios-api ADR-027): a completed or closed
// encounter is read-only, and changing it needs an addendum started from the encounter screen.
import { Text, View } from "react-native";
import { useRouter } from "expo-router";

import { Icon } from "@/components/Icon";
import { Button } from "@/components/ui";
import { makeStyles, useTheme } from "@/theme";
import { fs, radius, spacing } from "@/theme/tokens";

/** `lock` on GET /encounters/{id}, /ecg/{id} and /documents/{id}; null when no hub encounter owns the record. */
export type RecordLock = {
  encounter_id: string;
  locked: boolean;
  status: string;
  addendum_id: string | null;
} | null;

export type Addendum = {
  id: string;
  seq: number | null;
  reason: string | null;
  reopened_from: string | null;
  started_at: string | null;
  started_by: string | null;
  started_by_name: string | null;
  by_admin: boolean | null;
  finalised_at: string | null;
  finalised_by: string | null;
  finalised_by_name: string | null;
  /** Reopened before addenda existed, so there is no change log. */
  legacy?: boolean;
};

export const isLockedStatus = (status?: string | null) => status === "completed" || status === "closed";

/** Shown at the top of a locked section. With `encounterId` it links to the encounter, where an addendum starts. */
export function LockNotice({ status, encounterId }: { status?: string | null; encounterId?: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  return (
    <View style={styles.box} testID="lock-notice" accessibilityRole="alert">
      <Icon name="lock" size={16} color={colors.onSurfaceTertiary} />
      <View style={styles.body}>
        <Text style={styles.text}>
          This encounter is {status || "completed"}, so it is read-only. Start an addendum to make changes.
        </Text>
        {encounterId ? (
          <Button
            title="Go to encounter"
            variant="secondary"
            onPress={() => router.push(`/history/${encounterId}`)}
            testID="lock-notice-open"
          />
        ) : null}
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  box: {
    flexDirection: "row",
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceTertiary,
  },
  body: { flex: 1, gap: spacing.sm },
  text: { color: colors.onSurfaceTertiary, fontSize: fs.sm, lineHeight: 19, fontWeight: "600" },
}));
