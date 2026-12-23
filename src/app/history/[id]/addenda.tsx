import { memo, useCallback, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { FlashList, useRecyclingState, type ListRenderItemInfo } from "@shopify/flash-list";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { AppHeader, Badge, Button, EmptyState, Loading } from "@/components/ui";
import { errorText, formatDateTime } from "@/features/encounters/format";
import { LoadError } from "@/features/encounters/LoadError";
import {
  addendumRows,
  addendumTitle,
  isLongText,
  who,
  type AddendumRow,
  type Change,
} from "@/features/history/addenda";
import { backOrHub } from "@/features/history/back";
import type { Addendum } from "@/features/history/lock";

const ACTION_LABEL = { added: "Added", changed: "Changed", removed: "Removed" } as const;
const ACTION_TONE = { added: "success", changed: "info", removed: "danger" } as const;

const keyOf = (row: AddendumRow) => row.key;
const typeOf = (row: AddendumRow) => row.type;

const AddendumCard = memo(function AddendumCard({
  addendum: a,
  expanded,
  onToggle,
}: {
  addendum: Addendum;
  expanded: boolean;
  onToggle: (id: string) => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const finalised = a.finalised_at
    ? `Finalised by ${who(a.finalised_by_name)}, ${formatDateTime(a.finalised_at)}`
    : a.legacy
      ? null
      : "Not finalised yet";
  return (
    <Pressable
      onPress={() => onToggle(a.id)}
      style={styles.card}
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      accessibilityHint="Shows what was changed"
      testID={`addendum-${a.id}`}
    >
      <View style={styles.rowBetween}>
        <Text style={styles.title}>{addendumTitle(a)}</Text>
        {!a.legacy && !a.finalised_at ? <Badge label="Open" tone="warning" /> : null}
        <Icon name={expanded ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
      </View>
      <Text style={styles.body}>{a.reason || "No reason recorded"}</Text>
      <Text style={styles.muted}>
        Started by {who(a.started_by_name)}
        {a.by_admin ? " (admin)" : ""}, {formatDateTime(a.started_at)}
      </Text>
      {finalised ? <Text style={styles.muted}>{finalised}</Text> : null}
    </Pressable>
  );
});

const ChangeRow = memo(function ChangeRow({ rowKey, change: c }: { rowKey: string; change: Change }) {
  const styles = useStyles();
  // List cells are reused while scrolling, so the open state must belong to the row and not to the cell.
  const [full, setFull] = useRecyclingState(false, [rowKey]);
  const lines = full ? undefined : 4;
  const long = isLongText(c.from || "") || isLongText(c.to || "");
  return (
    <View style={styles.change}>
      <View style={styles.rowBetween}>
        <Text style={styles.label}>{c.label}</Text>
        <Badge label={ACTION_LABEL[c.action]} tone={ACTION_TONE[c.action]} />
      </View>
      {c.from ? (
        <View>
          <Text style={styles.side}>Before</Text>
          <Text style={styles.before} numberOfLines={lines} selectable>
            {c.from}
          </Text>
        </View>
      ) : null}
      {c.to ? (
        <View>
          <Text style={styles.side}>{c.from ? "After" : "New"}</Text>
          <Text style={styles.body} numberOfLines={lines} selectable>
            {c.to}
          </Text>
        </View>
      ) : null}
      {long ? (
        <Pressable
          onPress={() => setFull((x) => !x)}
          style={styles.more}
          accessibilityRole="button"
          accessibilityState={{ expanded: full }}
        >
          <Text style={styles.moreText}>{full ? "Show less" : "Show more"}</Text>
        </Pressable>
      ) : null}
      <Text style={styles.muted}>
        {who(c.by_name)}
        {c.at ? `, ${formatDateTime(c.at)}` : ""}
      </Text>
    </View>
  );
});

export default function AddendaScreen() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [openId, setOpenId] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ["clinical-addenda", id],
    queryFn: () => apiFetch<{ addenda: Addendum[] }>(`/clinical/encounters/${id}/addenda`),
  });
  const addenda = q.data?.addenda;
  const legacy = !!addenda?.find((a) => a.id === openId)?.legacy;
  const log = useQuery({
    queryKey: ["clinical-addenda", id, openId],
    queryFn: () => apiFetch<{ changes: Change[] }>(`/clinical/encounters/${id}/addenda/${openId}`),
    enabled: !!openId && !legacy,
  });
  const changes = log.data?.changes;
  const rows = useMemo(
    () => addendumRows(addenda || [], openId, { changes, failed: log.isError }),
    [addenda, openId, changes, log.isError],
  );

  const toggle = useCallback((aid: string) => setOpenId((cur) => (cur === aid ? null : aid)), []);
  const retryLog = log.refetch;
  const logError = errorText(log.error);
  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<AddendumRow>) => {
      if (item.type === "addendum")
        return <AddendumCard addendum={item.addendum} expanded={item.expanded} onToggle={toggle} />;
      if (item.type === "section") return <Text style={styles.section}>{item.title}</Text>;
      if (item.type === "change") return <ChangeRow rowKey={item.key} change={item.change} />;
      if (item.note === "loading") return <Loading label="Loading changes…" />;
      if (item.note === "error")
        return (
          <View style={styles.note}>
            <Text style={styles.err}>{logError}</Text>
            <Button title="Try again" variant="secondary" onPress={() => retryLog()} testID="addendum-log-retry" />
          </View>
        );
      return (
        <Text style={[styles.note, styles.muted]}>
          {item.note === "legacy"
            ? "This encounter was reopened before change logs existed, so there is no record of what was changed."
            : "No changes recorded in this addendum."}
        </Text>
      );
    },
    [styles, toggle, retryLog, logError],
  );

  return (
    <View style={styles.container}>
      <AppHeader
        title="Addenda"
        subtitle="Changes made after completion"
        onBack={() => backOrHub(router, id)}
        testID="addenda-header"
      />
      {q.isLoading ? (
        <Loading />
      ) : !addenda ? (
        <LoadError what="the addenda" error={q.error} onRetry={q.refetch} retrying={q.isFetching} />
      ) : (
        <FlashList<AddendumRow>
          data={rows}
          keyExtractor={keyOf}
          getItemType={typeOf}
          renderItem={renderItem}
          refreshing={q.isRefetching}
          onRefresh={() => {
            q.refetch();
            if (changes) retryLog();
          }}
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + spacing.xl }}
          ListEmptyComponent={
            <EmptyState
              icon="edit-3"
              title="No addenda"
              subtitle="An addendum is needed to change a completed encounter."
            />
          }
        />
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  card: {
    gap: spacing.xs,
    padding: spacing.lg,
    marginBottom: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  rowBetween: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  title: { flex: 1, color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },
  label: { flex: 1, color: colors.onSurface, fontSize: fs.base, fontWeight: "700" },
  body: { color: colors.onSurface, fontSize: fs.base, lineHeight: 20 },
  before: { color: colors.muted, fontSize: fs.base, lineHeight: 20 },
  side: { color: colors.muted, fontSize: fs.xs, fontWeight: "700", textTransform: "uppercase" },
  muted: { color: colors.muted, fontSize: fs.sm, lineHeight: 18 },
  err: { color: colors.error, fontSize: fs.base },
  note: { gap: spacing.md, paddingHorizontal: spacing.sm, paddingBottom: spacing.lg },
  section: {
    color: colors.muted,
    fontSize: fs.sm,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginTop: spacing.xs,
    marginBottom: spacing.sm,
    marginLeft: spacing.sm,
  },
  change: {
    gap: spacing.sm,
    padding: spacing.md,
    marginBottom: spacing.sm,
    marginLeft: spacing.sm,
    borderRadius: radius.md,
    borderLeftWidth: 3,
    borderLeftColor: colors.border,
    backgroundColor: colors.surface,
  },
  more: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  moreText: { color: colors.info, fontSize: fs.base, fontWeight: "600" },
}));
