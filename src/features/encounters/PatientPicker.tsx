// Searchable list of the doctor's patients: used to start an encounter and to link a patient to one that has none.
import { memo, useCallback, useState } from "react";
import { Pressable, RefreshControl, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { FlashList, type ListRenderItem } from "@shopify/flash-list";
import { useQuery } from "@tanstack/react-query";

import { Icon } from "@/components/Icon";
import { Avatar, Button, EmptyState, Field, Loading } from "@/components/ui";
import { useDebounced } from "@/features/neuro/hooks";
import { apiFetch } from "@/lib/api";
import { makeStyles, useTheme } from "@/theme";
import { fs, radius, spacing } from "@/theme/tokens";
import { patientDetail, patientName, type PatientName } from "./format";
import { useRefresh } from "./hooks";
import { LoadError } from "./LoadError";
import { RowGap } from "./rows";

export type Patient = PatientName & { id: string; age?: number | null; sex?: string | null; mrn?: string | null };

type Choose = (patient: Patient) => void;

const PatientChoice = memo(function PatientChoice({
  patient: p,
  hint,
  onChoose,
}: {
  patient: Patient;
  hint: string;
  onChoose: Choose;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const name = patientName(p);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={hint}
      onPress={() => onChoose(p)}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      testID={`enc-patient-${p.id}`}
    >
      <Avatar name={name} size={40} />
      <View style={styles.rowText}>
        <Text style={styles.name}>{name}</Text>
        <Text style={styles.meta}>{patientDetail(p)}</Text>
      </View>
      <Icon name="chevron-right" size={20} color={colors.muted} />
    </Pressable>
  );
});

/** `onChoose` must keep its identity between renders: every row receives it. */
export function PatientPicker({ hint, onChoose }: { hint: string; onChoose: Choose }) {
  const styles = useStyles();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const term = useDebounced(search.trim(), 300);
  const q = useQuery({
    queryKey: ["patients", term],
    queryFn: () => apiFetch<Patient[]>(`/patients${term ? `?search=${encodeURIComponent(term)}` : ""}`),
  });
  const { refreshing, onRefresh } = useRefresh(q.refetch);
  const renderItem = useCallback<ListRenderItem<Patient>>(
    ({ item }) => <PatientChoice patient={item} hint={hint} onChoose={onChoose} />,
    [hint, onChoose],
  );

  return (
    <>
      <View style={styles.top}>
        <Field
          placeholder="Search name, MRN or phone"
          accessibilityLabel="Search patients"
          value={search}
          onChangeText={setSearch}
          autoCorrect={false}
          testID="enc-patient-search"
        />
        <Button
          title="Add new patient"
          icon="user-plus"
          variant="secondary"
          onPress={() => router.push("/patient/new")}
          testID="enc-new-patient"
        />
      </View>
      {q.isLoading ? (
        <Loading label="Loading patients…" />
      ) : !q.data ? (
        <LoadError what="your patients" error={q.error} onRetry={q.refetch} retrying={q.isFetching} />
      ) : (
        <FlashList
          data={q.data}
          keyExtractor={(p) => p.id}
          renderItem={renderItem}
          ItemSeparatorComponent={RowGap}
          contentContainerStyle={listPadding}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          ListEmptyComponent={
            <EmptyState
              icon="users"
              title={term ? "No patient found" : "No patients yet"}
              subtitle={term ? "Check the spelling, or add a new patient." : "Add your first patient to start."}
              testID="enc-patients-empty"
            />
          }
        />
      )}
    </>
  );
}

const listPadding = { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxxl };

const useStyles = makeStyles((colors) => ({
  top: { padding: spacing.lg, gap: spacing.sm },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pressed: { opacity: 0.7 },
  rowText: { flex: 1 },
  name: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "600" },
  meta: { color: colors.muted, fontSize: fs.base, marginTop: 1 },
}));
