import { useEffect, useState } from "react";
import { View, Text, Pressable } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import DraggableFlatList, { ScaleDecorator, RenderItemParams } from "react-native-draggable-flatlist";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch, type ApiBody } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { AppHeader, Loading, EmptyState } from "@/components/ui";
import { useToast } from "@/components/toast";

type Item = { id: string; name: string };

export default function PinnedComplaints() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();

  const { data: lib } = useQuery({ queryKey: ["complaints"], queryFn: () => apiFetch<any[]>("/complaints") });
  const { data: favs, isLoading } = useQuery({
    queryKey: ["complaint-favs"],
    queryFn: () => apiFetch<{ complaint_ids: string[] }>("/complaints/favourites"),
  });

  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => {
    if (favs && lib) {
      const resolved = (favs.complaint_ids || [])
        .map((id) => {
          const c = lib.find((x: any) => x.id === id);
          return c ? { id, name: c.display_name } : null;
        })
        .filter(Boolean) as Item[];
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sync editable draft from server data
      setItems(resolved);
    }
  }, [favs, lib]);

  const persist = async (next: Item[]) => {
    try {
      await apiFetch("/complaints/favourites/order", {
        method: "PUT",
        body: { complaint_ids: next.map((i) => i.id) } satisfies ApiBody<"FavouriteOrderBody">,
      });
    } catch {
      toast.show("Couldn't save order.", "error");
    }
  };

  const unpin = async (id: string) => {
    const next = items.filter((i) => i.id !== id);
    setItems(next);
    try {
      await apiFetch("/complaints/favourites", {
        method: "POST",
        body: { complaint_id: id } satisfies ApiBody<"FavouriteBody">,
      });
    } catch {
      toast.show("Couldn't unpin.", "error");
    }
  };

  const renderItem = ({ item, drag, isActive }: RenderItemParams<Item>) => (
    <ScaleDecorator>
      <View style={[styles.row, isActive && styles.rowActive]}>
        <Pressable onLongPress={drag} delayLongPress={120} hitSlop={10} testID={`drag-${item.id}`}>
          <Icon name="menu" size={22} color={colors.muted} />
        </Pressable>
        <Text style={styles.name}>{item.name}</Text>
        <Pressable
          onPress={() => unpin(item.id)}
          hitSlop={12}
          accessibilityLabel={`Unpin ${item.name}`}
          testID={`unpin-${item.id}`}
        >
          <Icon name="star" size={22} color={colors.warning} />
        </Pressable>
      </View>
    </ScaleDecorator>
  );

  return (
    <GestureHandlerRootView style={styles.container}>
      <AppHeader title="Reorder pinned" onBack={() => router.back()} />
      {isLoading ? (
        <Loading label="Loading pinned complaints…" />
      ) : items.length === 0 ? (
        <EmptyState
          icon="star"
          title="No pinned complaints"
          subtitle="Pin complaints from the picker to arrange them here."
        />
      ) : (
        <>
          <Text style={styles.hint}>Hold the handle and drag to reorder. Tap the star to unpin.</Text>
          <DraggableFlatList
            data={items}
            keyExtractor={(i) => i.id}
            renderItem={renderItem}
            onDragEnd={({ data }) => {
              setItems(data);
              persist(data);
            }}
            contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 40, gap: spacing.sm }}
          />
        </>
      )}
    </GestureHandlerRootView>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surface },
  hint: { color: colors.muted, fontSize: fs.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.sm,
  },
  rowActive: { borderColor: colors.brandPrimary, backgroundColor: colors.surfaceSecondary },
  name: { flex: 1, color: colors.onSurface, fontSize: fs.lg, fontWeight: "500" },
}));
