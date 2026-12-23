import { useState } from "react";
import { View, Text, FlatList, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { Icon } from "@/components/Icon";
import { AppHeader, Avatar, EmptyState, Field, Button, Loading } from "@/components/ui";
import { LoadError } from "@/features/encounters/LoadError";

export default function Patients() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [search, setSearch] = useState("");

  const { data, error, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["patients", search],
    queryFn: () => apiFetch(`/patients${search ? `?search=${encodeURIComponent(search)}` : ""}`),
  });

  return (
    <View style={styles.container}>
      <AppHeader title="Patients" testID="patients-header" />
      <View style={styles.searchWrap}>
        <View style={styles.searchBox}>
          <Icon name="search" size={18} color={colors.muted} />
          <Field
            placeholder="Search name, MRN or phone"
            value={search}
            onChangeText={setSearch}
            style={styles.searchInput}
            testID="patient-search"
          />
        </View>
      </View>

      {isLoading ? (
        <Loading />
      ) : !data ? (
        <LoadError what="your patients" error={error} onRetry={refetch} retrying={isFetching} />
      ) : (
        <FlatList
          data={data}
          keyExtractor={(p: any) => p.id}
          contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: insets.bottom + 90 }}
          ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
          ListEmptyComponent={
            <EmptyState
              icon="users"
              title={search ? "No patients found" : "No patients yet"}
              subtitle={
                search ? "Try a different search term." : "Create your first patient to start documenting faster."
              }
              testID="patients-empty"
              cta={
                !search ? (
                  <Button title="New Patient" icon="user-plus" onPress={() => router.push("/patient/new")} />
                ) : undefined
              }
            />
          }
          renderItem={({ item: p }) => (
            <Pressable
              testID={`patient-${p.id}`}
              onPress={() => router.push(`/patient/${p.id}`)}
              style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]}
            >
              <Avatar name={`${p.first_name} ${p.last_name || ""}`} />
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>
                  {p.first_name} {p.last_name || ""}
                </Text>
                <Text style={styles.meta}>
                  {p.age ? `${p.age}y` : ""} {p.sex || ""} · {p.mrn}
                </Text>
              </View>
              <Icon name="chevron-right" size={20} color={colors.muted} />
            </Pressable>
          )}
        />
      )}

      <Pressable
        testID="patients-fab"
        onPress={() => router.push("/patient/new")}
        style={[styles.fab, { bottom: insets.bottom + spacing.lg }]}
      >
        <Icon name="user-plus" size={22} color={colors.onBrandPrimary} />
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surface },
  searchWrap: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.surfaceTertiary,
    borderRadius: radius.md,
    paddingLeft: spacing.md,
  },
  searchInput: { flex: 1, backgroundColor: "transparent", borderWidth: 0, paddingHorizontal: 0 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  name: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "600" },
  meta: { color: colors.muted, fontSize: fs.base, marginTop: 1 },
  fab: {
    position: "absolute",
    right: spacing.lg,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#0A192F",
    shadowOpacity: 0.3,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
}));
