// Prescription of one encounter: medicines and general instructions (medios-api ADR-029).
import { useCallback, useEffect, useState } from "react";
import { Switch, Text, View } from "react-native";
import { FlashList } from "@shopify/flash-list";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/Icon";
import { useToast } from "@/components/toast";
import { AppHeader, Button, Card, EmptyState, Loading } from "@/components/ui";
import { errorText, formatDateTime, patientName } from "@/features/encounters/format";
import { SaveStatus } from "@/features/history";
import { backOrHub } from "@/features/history/back";
import { isLockedStatus, LockNotice } from "@/features/history/lock";
import { usePrescription, usePrescriptionWrites, useReadPrescription } from "@/features/prescription/api";
import { InstructionsSheet } from "@/features/prescription/InstructionsSheet";
import { toInstructionBody } from "@/features/prescription/instructions";
import { medicineTitle, neededToComplete, toForm } from "@/features/prescription/medicine";
import { MedicineRow } from "@/features/prescription/MedicineRow";
import { MedicineSheet } from "@/features/prescription/MedicineSheet";
import { PatientListSheet } from "@/features/prescription/PatientListSheet";
import { choosePdf, choosePhoto, takePhoto } from "@/features/prescription/pickFile";
import { ReviewSheet } from "@/features/prescription/ReviewSheet";
import type { PrescriptionItem } from "@/features/prescription/types";
import { apiFetch } from "@/lib/api";
import type { UploadFile } from "@/lib/upload";
import { makeStyles, useTheme } from "@/theme";
import { fs, radius, spacing } from "@/theme/tokens";

type OpenSheet = { name: "medicine"; item: PrescriptionItem | null } | { name: "patient-list" | "instructions" } | null;

const SAVE_STATE = { idle: "idle", pending: "saving", success: "saved", error: "error" } as const;

export default function PrescriptionScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = usePrescription(id);
  const enc = useQuery({
    queryKey: ["clinical-encounter", id],
    queryFn: () => apiFetch<any>(`/clinical/encounters/${id}`),
  });
  const patientId: string | undefined = enc.data?.patient?.id;
  const { remove, savePlan } = usePrescriptionWrites(id);
  const read = useReadPrescription(id, patientId);
  const [sheet, setSheet] = useState<OpenSheet>(null);
  const [askRemove, setAskRemove] = useState<string | null>(null);

  const status: string | undefined = enc.data?.encounter?.status;
  const locked = !!q.data?.locked || isLockedStatus(status);

  const editItem = useCallback((item: PrescriptionItem) => setSheet({ name: "medicine", item }), []);
  const { mutate: removeMutate } = remove;
  const removeItem = useCallback(
    (item: PrescriptionItem) =>
      removeMutate(item, {
        onSuccess: () => toast.show(`Medicine removed: ${medicineTitle(toForm(item))}`, "success"),
        onError: (e) => toast.show(errorText(e), "error"),
        onSettled: () => setAskRemove(null),
      }),
    [removeMutate, toast],
  );
  const renderItem = useCallback(
    ({ item }: { item: PrescriptionItem }) => (
      <MedicineRow
        item={item}
        locked={locked}
        confirming={askRemove === item.item_key}
        removing={remove.isPending}
        onEdit={editItem}
        onAskRemove={setAskRemove}
        onRemove={removeItem}
      />
    ),
    [locked, askRemove, remove.isPending, editItem, removeItem],
  );

  // "No medicines needed" that failed to save no longer applies once there is a medicine: the API would refuse a retry.
  const { reset: resetPlan } = savePlan;
  const planOutdated = savePlan.isError && savePlan.variables.no_medicines && !!q.data?.items.length;
  useEffect(() => {
    if (planOutdated) resetPlan();
  }, [planOutdated, resetPlan]);

  if (!q.data) {
    return (
      <View style={styles.container}>
        <AppHeader title="Prescription" onBack={() => backOrHub(router, id)} />
        {q.isError ? (
          <EmptyState
            icon="alert-triangle"
            title="Could not load the prescription"
            subtitle={errorText(q.error)}
            cta={<Button title="Try again" onPress={() => q.refetch()} testID="prescription-retry" />}
          />
        ) : (
          <Loading />
        )}
      </View>
    );
  }

  const p = q.data;
  const needed = neededToComplete(p, !enc.data || !!patientId);
  const showError = (e: Error) => toast.show(errorText(e), "error");
  const saveStatus = (
    <SaveStatus
      state={SAVE_STATE[savePlan.status]}
      onRetry={() => savePlan.mutate(savePlan.variables!, { onError: showError })}
    />
  );
  const setNoMedicines = (no_medicines: boolean) =>
    savePlan.mutate(
      { no_medicines, general_instructions: toInstructionBody(p.general_instructions) },
      { onError: showError },
    );
  const readFile = async (pick: () => Promise<UploadFile | null>) => {
    try {
      const file = await pick();
      if (file) read.mutate(file);
    } catch (e) {
      toast.show((e as Error).message, "error"); // from the picker, for example "Allow camera access"
    }
  };
  const closeInstructions = () => {
    // Otherwise "tap to retry" would later save changes the doctor discarded.
    if (savePlan.isError) savePlan.reset();
    setSheet(null);
  };

  const header = (
    <View style={styles.block}>
      {q.isError || q.isPaused ? (
        <Text style={styles.stale} accessibilityRole="alert" testID="prescription-stale">
          Could not refresh. This list may be out of date.
        </Text>
      ) : null}
      {locked ? <LockNotice status={isLockedStatus(status) ? status : null} encounterId={id} /> : null}
      {!locked && needed.length ? (
        <View style={styles.needed} role="status" testID="prescription-needed">
          <Text style={styles.neededTitle}>Needed before you can complete the encounter</Text>
          {needed.map((n) => (
            <Text key={n} style={styles.neededText}>
              {n}
            </Text>
          ))}
        </View>
      ) : null}
      {!locked && !needed.length && p.ready ? (
        <View style={styles.row} testID="prescription-ready">
          <Icon name="check-circle" size={18} color={colors.success} />
          <Text style={styles.body}>The prescription has what the encounter needs to be completed.</Text>
        </View>
      ) : null}
      {p.document ? (
        <Card onPress={() => router.push(`/document/${p.document!.id}`)} testID="prescription-document">
          <View style={styles.row}>
            <Icon name="file-text" size={20} color={colors.brandPrimary} />
            <View style={styles.grow}>
              <Text style={styles.cardTitle}>Prescription document</Text>
              <Text style={styles.muted}>
                Version {p.document.version}
                {p.document.updated_at ? ` · updated ${formatDateTime(p.document.updated_at)}` : ""}
              </Text>
            </View>
            <Icon name="chevron-right" size={18} color={colors.muted} />
          </View>
        </Card>
      ) : null}
      <Text style={styles.section}>Medicines</Text>
      {!locked && !p.items.length ? (
        <Card style={styles.row}>
          <View style={styles.grow}>
            <Text style={styles.cardTitle}>No medicines needed</Text>
            <Text style={styles.muted}>Turns off when you add a medicine.</Text>
          </View>
          {saveStatus}
          <Switch
            value={savePlan.isPending ? savePlan.variables.no_medicines : p.no_medicines}
            onValueChange={setNoMedicines}
            disabled={savePlan.isPending}
            accessibilityLabel="No medicines needed"
            testID="no-medicines"
          />
        </Card>
      ) : null}
    </View>
  );

  const footer = (
    <View style={styles.block}>
      {locked ? null : (
        <Card style={styles.group}>
          <Button
            title="Add medicine"
            icon="plus"
            onPress={() => setSheet({ name: "medicine", item: null })}
            testID="add-by-hand"
          />
          <Button
            title={`From patient's list (${p.patient_medicines.length})`}
            icon="list"
            variant="secondary"
            onPress={() => setSheet({ name: "patient-list" })}
            testID="add-from-list"
          />
          <Text style={styles.muted}>
            Read a prescription from a photo or PDF. You check every medicine before it is added.
          </Text>
          <View style={styles.wrap}>
            <Button
              title="Camera"
              icon="camera"
              variant="secondary"
              onPress={() => readFile(takePhoto)}
              style={styles.third}
              disabled={!enc.data}
              testID="read-camera"
            />
            <Button
              title="Photo"
              icon="image"
              variant="secondary"
              onPress={() => readFile(choosePhoto)}
              style={styles.third}
              disabled={!enc.data}
              testID="read-photo"
            />
            <Button
              title="PDF"
              icon="file"
              variant="secondary"
              onPress={() => readFile(choosePdf)}
              style={styles.third}
              disabled={!enc.data}
              testID="read-pdf"
            />
          </View>
        </Card>
      )}
      <View style={styles.row}>
        <Text style={[styles.section, styles.grow]}>General instructions</Text>
        {p.items.length || locked ? saveStatus : null}
      </View>
      <Card style={styles.group}>
        {p.general_instructions.length ? (
          p.general_instructions.map((line, i) => (
            <Text key={i} style={styles.body}>
              {i + 1}. {line.text}
            </Text>
          ))
        ) : (
          <Text style={styles.muted}>None added.</Text>
        )}
        {locked ? null : (
          <Button
            title={p.general_instructions.length ? "Edit instructions" : "Add instructions"}
            icon="edit-2"
            variant="secondary"
            onPress={() => setSheet({ name: "instructions" })}
            disabled={savePlan.isPending}
            testID="edit-instructions"
          />
        )}
      </Card>
    </View>
  );

  return (
    <View style={styles.container}>
      <AppHeader
        title="Prescription"
        subtitle={enc.data ? patientName(enc.data.patient) : undefined}
        onBack={() => backOrHub(router, id)}
        testID="prescription-header"
      />
      <FlashList
        data={p.items}
        keyExtractor={itemKey}
        renderItem={renderItem}
        ItemSeparatorComponent={Gap}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        ListEmptyComponent={
          p.no_medicines ? (
            <EmptyState icon="check" title="No medicines needed" subtitle="Marked by the doctor." />
          ) : (
            <EmptyState icon="inbox" title={locked ? "No prescription was recorded" : "No medicines yet"} />
          )
        }
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + spacing.xxxl }}
        refreshing={q.isRefetching}
        onRefresh={q.refetch}
      />
      {sheet?.name === "medicine" ? (
        <MedicineSheet encounterId={id} item={sheet.item} onClose={() => setSheet(null)} />
      ) : null}
      {sheet?.name === "patient-list" ? <PatientListSheet encounterId={id} onClose={() => setSheet(null)} /> : null}
      {sheet?.name === "instructions" ? (
        <InstructionsSheet prescription={p} savePlan={savePlan} onClose={closeInstructions} />
      ) : null}
      {read.status !== "idle" ? <ReviewSheet encounterId={id} read={read} onClose={read.reset} /> : null}
    </View>
  );
}

const itemKey = (item: PrescriptionItem) => item.item_key;
const Gap = () => <View style={{ height: spacing.md }} />;

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  block: { gap: spacing.md, paddingVertical: spacing.sm },
  section: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "800" },
  cardTitle: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },
  body: { flexShrink: 1, color: colors.onSurface, fontSize: fs.base, lineHeight: 20 },
  muted: { color: colors.muted, fontSize: fs.base, lineHeight: 20 },
  stale: { color: colors.error, fontSize: fs.base },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  grow: { flex: 1, gap: spacing.xs },
  third: { flexGrow: 1 },
  group: { gap: spacing.md },
  needed: { gap: spacing.xs, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.brandSecondary },
  neededTitle: { color: colors.onBrandSecondary, fontSize: fs.base, fontWeight: "700" },
  neededText: { color: colors.onBrandSecondary, fontSize: fs.base, lineHeight: 20 },
}));
