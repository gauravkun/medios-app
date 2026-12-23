import { useState, type ReactNode } from "react";
import { View, Text, ScrollView, RefreshControl, Modal, KeyboardAvoidingView, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams, type Href } from "expo-router";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { Icon, type IconName } from "@/components/Icon";
import { AppHeader, Badge, Button, Card, Field, Loading } from "@/components/ui";
import { useToast } from "@/components/toast";
import { ProgressBar, STATUS_LABEL, statusTone } from "@/features/history";
import { errorText, formatDateTime } from "@/features/encounters/format";
import { neuroStatus, prescriptionStatus, who } from "@/features/history/addenda";
import { backOrHub } from "@/features/history/back";
import { isLockedStatus, LockNotice, type Addendum } from "@/features/history/lock";
import { dropUnsaved, saveSections, useFailedSaves } from "@/features/history/saves";
import { flushNeuroCase } from "@/features/neuro/caseSync";

// Encounter hub: the one encounter form. Every section opens from here, and it is locked and reopened here.
function Row({
  icon,
  title,
  sub,
  right,
  onPress,
  testID,
}: {
  icon: IconName;
  title: string;
  sub?: string;
  right?: ReactNode;
  onPress: () => void;
  testID: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Card testID={testID} onPress={onPress}>
      <View style={styles.row}>
        <View style={styles.rowIcon}>
          <Icon name={icon} size={18} color={colors.brandPrimary} />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={styles.rowTitle}>{title}</Text>
          {sub ? <Text style={styles.muted}>{sub}</Text> : null}
          {right}
        </View>
        <Icon name="chevron-right" size={18} color={colors.muted} />
      </View>
    </Card>
  );
}

/** Errors are shown inside the sheet: a toast would be hidden behind it. */
function Sheet({
  title,
  body,
  error,
  children,
  confirmTitle,
  danger,
  disabled,
  busy,
  onConfirm,
  onClose,
  testID,
}: {
  title: string;
  body: string;
  error?: string;
  children?: ReactNode;
  confirmTitle: string;
  danger?: boolean;
  disabled?: boolean;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
  testID: string;
}) {
  const styles = useStyles();
  return (
    <Modal visible transparent animationType="fade" onRequestClose={busy ? undefined : onClose}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={styles.modal} accessibilityViewIsModal testID={testID}>
          <Text style={styles.rowTitle} accessibilityRole="header">
            {title}
          </Text>
          <Text style={styles.body}>{body}</Text>
          {error ? (
            <Text style={styles.sheetError} accessibilityRole="alert" testID={`${testID}-error`}>
              {error}
            </Text>
          ) : null}
          {children}
          <View style={styles.sheetButtons}>
            <Button title="Cancel" variant="ghost" onPress={onClose} disabled={busy} style={{ flex: 1 }} />
            <Button
              title={confirmTitle}
              variant={danger ? "danger" : "primary"}
              onPress={onConfirm}
              disabled={disabled}
              loading={busy}
              style={{ flex: 1 }}
              testID={`${testID}-confirm`}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export default function HistoryHub() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [sheet, setSheet] = useState<"lock" | "addendum" | "remove" | "discard" | null>(null);
  const [reason, setReason] = useState("");

  const q = useQuery({
    queryKey: ["clinical-encounter", id],
    queryFn: () => apiFetch<any>(`/clinical/encounters/${id}`),
  });
  const addendum: Addendum | null = q.data?.open_addendum ?? null;
  const notSaved = useFailedSaves(id);
  const refused = notSaved.find((x) => x.refused); // never sent again by itself, so the doctor can let go of it

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["clinical-encounter", id] });
    qc.invalidateQueries({ queryKey: ["clinical-encounters"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  };
  // Section screens still open below this one must see the new lock state too.
  const lockChanged = () => {
    refresh();
    for (const key of ["encounter", "ecg-study", "document", "documents"]) qc.invalidateQueries({ queryKey: [key] });
    for (const key of ["clinical-checklists", "clinical-summary", "clinical-addenda"])
      qc.invalidateQueries({ queryKey: [key, id] });
  };

  const cardio = useMutation({
    mutationFn: () => apiFetch<any>(`/clinical/encounters/${id}/cardio-link`, { method: "POST" }),
    onSuccess: (r) => router.push(`/cardio/${r.encounter_id}`),
    onError: (e) => toast.show(errorText(e), "error"),
  });
  const historyDone = useMutation({
    mutationFn: () =>
      apiFetch(`/clinical/encounters/${id}`, { method: "PATCH", body: { history_status: "completed" } }),
    onSuccess: refresh,
    onError: (e) => toast.show(errorText(e), "error"),
  });
  const lock = useMutation({
    mutationFn: async () => {
      // Neurology text still on this device would be refused once the encounter is locked, so it goes first.
      try {
        await flushNeuroCase(id);
      } catch (e: any) {
        throw Object.assign(new Error(e.message), { fix: "neurology" });
      }
      const [left] = await saveSections(id);
      if (left)
        throw Object.assign(new Error(`${left.label}: your last change is not saved. Open it and check it first.`), {
          fix: "section",
          href: left.href,
        });
      if (addendum) return apiFetch(`/clinical/encounters/${id}/addenda/${addendum.id}/finalise`, { method: "POST" });
      return apiFetch(`/clinical/encounters/${id}`, { method: "PATCH", body: { status: "completed" } });
    },
    onSuccess: () => {
      setSheet(null);
      toast.show(addendum ? `Addendum ${addendum.seq} finalised` : "Encounter completed", "success");
    },
    onSettled: lockChanged,
  });
  const startAddendum = useMutation({
    mutationFn: () =>
      apiFetch(`/clinical/encounters/${id}/reopen`, { method: "POST", body: { reason: reason.trim() } }),
    onSuccess: () => {
      setSheet(null);
      setReason("");
      toast.show("Addendum started", "success");
    },
    onSettled: lockChanged,
  });
  const remove = useMutation({
    mutationFn: () => apiFetch<{ removed: "erased" | "hidden" }>(`/clinical/encounters/${id}`, { method: "DELETE" }),
    onSuccess: (r) => {
      setSheet(null);
      router.replace("/(tabs)");
      for (const key of ["dashboard", "clinical-encounters", "patient", "documents"])
        qc.invalidateQueries({ queryKey: [key] });
      toast.show(r.removed === "erased" ? "Blank draft erased" : "Draft removed from your lists", "success");
    },
  });

  const openSheet = (name: "lock" | "addendum" | "remove" | "discard") => {
    lock.reset();
    startAddendum.reset();
    remove.reset();
    setSheet(name);
  };
  const closeSheet = () => setSheet(null);

  if (q.isLoading || !q.data) {
    return (
      <View style={styles.container}>
        <AppHeader title="Encounter" onBack={() => backOrHub(router)} />
        {q.isError ? <Text style={styles.err}>{(q.error as any)?.message}</Text> : <Loading />}
      </View>
    );
  }
  const { encounter: e, patient: p, checklists, counts } = q.data;
  const locked = isLockedStatus(e.status);
  const canRemove = !locked && !counts.addenda;
  const reqLeft = checklists.reduce(
    (a: number, c: any) => a + (c.progress.required_total - c.progress.required_answered),
    0,
  );
  const name = p ? `${p.first_name} ${p.last_name || ""}`.trim() : "";
  // The neurology case is kept per encounter; its screens take the encounter from the route.
  const openNeuro = (pathname: "/neuro/case" | "/neuro/exam") => router.push({ pathname, params: { encounter: id } });

  const lockError = lock.error as (Error & { status?: number; fix?: string; href?: Href }) | null;
  // Completing is refused (422) for a missing patient or a missing prescription.
  const fix = lockError?.fix ?? (lockError?.status === 422 ? (p ? "prescription" : "patient") : null);
  const goFix = () => {
    setSheet(null);
    if (fix === "neurology") openNeuro("/neuro/case");
    else if (fix === "patient") router.push(`/history/${id}/patient`);
    else if (lockError?.href) router.push(lockError.href);
    else router.push(`/history/${id}/prescription`);
  };

  return (
    <View style={styles.container}>
      <AppHeader
        title={name || "Encounter"}
        subtitle={`${e.setting} · ${formatDateTime(e.encounter_at)}`}
        onBack={() => backOrHub(router)}
        right={<Badge label={STATUS_LABEL[e.status]} tone={statusTone(e.status)} />}
        testID="history-hub-header"
      />
      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: insets.bottom + 120 }}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} />}
      >
        {locked ? <LockNotice status={e.status} /> : null}
        {addendum ? (
          <View style={styles.addendumBanner} testID="hub-addendum-open" accessibilityRole="alert">
            <Icon name="edit-3" size={18} color={colors.warning} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.bannerTitle}>
                Addendum {addendum.seq} open: {addendum.reason}
              </Text>
              <Text style={styles.noteText}>
                Started by {who(addendum.started_by_name)}, {formatDateTime(addendum.started_at)}. Finalise it when you
                have made your changes.
              </Text>
            </View>
          </View>
        ) : null}
        {q.data.after_lock_pending ? (
          <View style={{ gap: spacing.sm }} testID="hub-after-lock-pending">
            <Text style={styles.muted}>The prescription document is still being prepared.</Text>
            <Button
              title="Check again"
              icon="refresh-cw"
              variant="secondary"
              loading={q.isRefetching}
              onPress={() => q.refetch()}
              testID="hub-check-again"
            />
          </View>
        ) : null}
        {notSaved.length ? (
          <View style={styles.addendumBanner} testID="hub-not-saved" accessibilityRole="alert">
            <Icon name="alert-circle" size={18} color={colors.error} />
            <View style={{ flex: 1, gap: spacing.sm }}>
              <Text style={styles.bannerTitle}>Not saved: {notSaved.map((x) => x.label).join("; ")}</Text>
              <Button
                title={notSaved.length > 1 ? "Open the first one" : "Open it"}
                variant="secondary"
                onPress={() => router.push(notSaved[0].href)}
                testID="hub-not-saved-open"
              />
              {refused ? (
                <Button
                  title={notSaved.length > 1 ? "Discard one" : "Discard it"}
                  variant="ghost"
                  onPress={() => openSheet("discard")}
                  testID="hub-not-saved-discard"
                />
              ) : null}
            </View>
          </View>
        ) : null}
        <View style={styles.noteBox}>
          <Text style={styles.noteText}>
            Completing history collection is not a clinical assessment — no diagnosis is generated.
          </Text>
        </View>
        {e.context ? (
          <Card>
            <Text style={styles.muted}>Context</Text>
            <Text style={styles.body}>{e.context}</Text>
          </Card>
        ) : null}

        {!p && !locked ? (
          <Row
            icon="user-plus"
            title="Link a patient"
            sub="Needed before this encounter can be completed"
            onPress={() => router.push(`/history/${id}/patient`)}
            testID="hub-link-patient"
          />
        ) : null}

        <Text style={styles.section}>Presenting complaints</Text>
        {checklists.map((c: any) => (
          <Row
            key={c.complaint_id}
            icon="list"
            title={c.complaint}
            sub={`${c.progress.answered}/${c.progress.total} answered · required ${c.progress.required_answered}/${c.progress.required_total} · template v${c.template_version}`}
            right={<ProgressBar value={c.progress.answered} total={c.progress.total} />}
            onPress={() => router.push(`/history/${id}/checklist?template=${encodeURIComponent(c.template_id)}`)}
            testID={`hub-checklist-${c.template_id}`}
          />
        ))}
        {e.complaints
          .filter((c: any) => c.free_text)
          .map((c: any) => (
            <Card key={c.id} testID={`hub-free-${c.id}`}>
              <Text style={styles.rowTitle}>{c.label}</Text>
              <Text style={styles.muted}>Free-text complaint — kept as written, no structured template.</Text>
            </Card>
          ))}

        <Text style={styles.section}>Encounter data</Text>
        <Row
          icon="activity"
          title="Vital signs"
          sub={
            counts.vitals
              ? `${counts.vitals} measurement(s) recorded`
              : "None recorded — missing values are never assumed normal"
          }
          onPress={() => router.push(`/history/${id}/vitals`)}
          testID="hub-vitals"
        />
        <Row
          icon="heart"
          title="Pulse & blood pressure examination"
          sub="Live PP, MAP, inter-arm, orthostatic & paradoxus + editable note"
          onPress={() => router.push(`/history/${id}/pulse-bp`)}
          testID="hub-pulse-bp"
        />
        <Row
          icon="book-open"
          title="Background history"
          sub={
            counts.history_entries
              ? `${counts.history_entries} entr${counts.history_entries === 1 ? "y" : "ies"} recorded`
              : "PMH, meds, allergies, family, social, pregnancy…"
          }
          onPress={() => router.push(`/history/${id}/background`)}
          testID="hub-background"
        />
        <Row
          icon="search"
          title="Examination findings"
          sub={counts.exam_findings ? `${counts.exam_findings} finding(s)` : "None recorded"}
          onPress={() => router.push(`/history/${id}/exam`)}
          testID="hub-exam"
        />
        <Row
          icon="file-text"
          title="History summary"
          sub={counts.summaries ? `${counts.summaries} version(s)` : "Not generated yet"}
          onPress={() => router.push(`/history/${id}/summary`)}
          testID="hub-summary"
        />
        <Row
          icon="clipboard"
          title="Treatment guidelines"
          sub="ICMR / hospital guideline for this presentation — doctor decides"
          onPress={() =>
            router.push({
              pathname: "/guidelines",
              params: { presentation: e.complaints.find((c: any) => c.presentation_key)?.presentation_key || "" },
            })
          }
          testID="hub-guidelines"
        />

        <Text style={styles.section}>Cardiovascular & ECG</Text>
        {p ? (
          <>
            <Row
              icon="heart"
              title="Cardiovascular workup & ECG analyser"
              sub="Your existing cardio forms, ECG upload, review and lead map"
              onPress={() => cardio.mutate()}
              testID="hub-cardio"
            />
            <Row
              icon="trending-up"
              title="Serial ECG timeline"
              sub="Compare this patient's confirmed ECGs over time"
              onPress={() => router.push(`/ecg/timeline/${p.id}`)}
              testID="hub-ecg-timeline"
            />
          </>
        ) : (
          <Text style={styles.muted}>Link a patient to use the cardiovascular tools.</Text>
        )}

        <Text style={styles.section}>Neurology</Text>
        <Row
          icon="crosshair"
          title="Neurological workup & localisation engine"
          sub="Lesion level and sub-site, eight diagnostic logics and next tests — decision support, not a diagnosis"
          right={
            <Text style={styles.status} testID="hub-neuro-status">
              {neuroStatus(q.data.neuro)}
            </Text>
          }
          onPress={() => openNeuro("/neuro/case")}
          testID="hub-neuro-case"
        />
        <Row
          icon="check-square"
          title="CNS examination checklist"
          sub="Step-by-step scheme; abnormal findings go into this encounter's neurology case"
          onPress={() => openNeuro("/neuro/exam")}
          testID="hub-neuro-exam"
        />
        <Row
          icon="book"
          title="Neurology knowledge base"
          sub="Harrison 21e, chapters 422 to 457 — tables, search and quick revision"
          onPress={() => router.push("/neuro/kb")}
          testID="hub-neuro-kb"
        />

        <Text style={styles.section}>Prescription & documents</Text>
        <Row
          icon="package"
          title="Prescription"
          sub={prescriptionStatus(counts.prescription_items || 0, !!e.prescription?.no_medicines, locked)}
          onPress={() => router.push(`/history/${id}/prescription`)}
          testID="hub-prescription"
        />
        <Row
          icon="folder"
          title="Documents"
          sub={counts.documents ? `${counts.documents} document${counts.documents === 1 ? "" : "s"}` : "None yet"}
          onPress={() => router.push(`/history/${id}/documents`)}
          testID="hub-documents"
        />
        {counts.addenda > 0 ? (
          <Row
            icon="edit-3"
            title={`Addenda (${counts.addenda})`}
            sub="What was changed after completion, by whom and when"
            onPress={() => router.push(`/history/${id}/addenda`)}
            testID="hub-addenda"
          />
        ) : null}

        <Text style={styles.muted}>
          History: {(e.history_status || "").replace("_", " ")}
          {reqLeft > 0 && !locked ? ` · ${reqLeft} required question(s) unanswered` : ""}
        </Text>
        {!locked && e.history_status !== "completed" ? (
          <Button
            title={reqLeft ? `Mark history complete (${reqLeft} required open)` : "Mark history collection complete"}
            icon="check"
            variant="secondary"
            onPress={() => historyDone.mutate()}
            loading={historyDone.isPending}
            testID="hub-history-complete"
          />
        ) : null}
        {canRemove ? (
          <Button
            title="Remove draft"
            icon="trash-2"
            variant="ghost"
            onPress={() => openSheet("remove")}
            testID="hub-remove"
          />
        ) : null}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        {locked ? (
          <Button
            title="Start addendum"
            icon="unlock"
            variant="secondary"
            onPress={() => openSheet("addendum")}
            testID="hub-start-addendum"
          />
        ) : (
          <Button
            title={addendum ? `Finalise addendum ${addendum.seq}` : "Complete encounter"}
            icon="check-circle"
            onPress={() => openSheet("lock")}
            testID={addendum ? "hub-finalise" : "hub-complete"}
          />
        )}
      </View>

      {sheet === "lock" ? (
        <Sheet
          title={addendum ? `Finalise addendum ${addendum.seq}?` : "Complete this encounter?"}
          body={
            addendum
              ? "After finalising, every section is locked again. Further changes need a new addendum."
              : "After completing, every section is locked. Changes then need an addendum."
          }
          error={lockError ? (lockError.fix ? lockError.message : errorText(lockError)) : undefined}
          confirmTitle={addendum ? "Finalise" : "Complete"}
          busy={lock.isPending}
          onConfirm={() => lock.mutate()}
          onClose={closeSheet}
          testID="lock-sheet"
        >
          {reqLeft > 0 ? (
            <Text style={styles.muted}>{reqLeft} required history question(s) are still unanswered.</Text>
          ) : null}
          {fix ? (
            <Button
              title={
                { neurology: "Open neurology", patient: "Link a patient", section: "Open that section" }[fix] ??
                "Open prescription"
              }
              icon="arrow-right"
              variant="secondary"
              onPress={goFix}
              testID="lock-sheet-fix"
            />
          ) : null}
        </Sheet>
      ) : null}
      {sheet === "addendum" ? (
        <Sheet
          title="Start addendum"
          body="Every section can be edited until you finalise it. The reason, your name, the time and each change are kept."
          error={startAddendum.error ? errorText(startAddendum.error) : undefined}
          confirmTitle="Start"
          disabled={reason.trim().length < 5}
          busy={startAddendum.isPending}
          onConfirm={() => startAddendum.mutate()}
          onClose={closeSheet}
          testID="addendum-sheet"
        >
          <Field
            label="Reason"
            value={reason}
            onChangeText={setReason}
            placeholder="At least 5 characters"
            accessibilityLabel="Reason for the addendum"
            maxLength={500}
            multiline
            autoFocus
            testID="addendum-reason"
          />
        </Sheet>
      ) : null}
      {sheet === "discard" && refused ? (
        <Sheet
          title="Discard the change that is not saved?"
          body={`${refused.label}: what you typed there is removed and cannot be brought back. The saved version stays as it is.`}
          confirmTitle="Discard"
          danger
          busy={false}
          onConfirm={() => {
            dropUnsaved(refused);
            closeSheet();
          }}
          onClose={closeSheet}
          testID="discard-sheet"
        />
      ) : null}
      {sheet === "remove" ? (
        <Sheet
          title="Remove this draft?"
          body="A blank draft is erased. A draft with anything recorded is hidden from your lists and kept for audit. You cannot bring it back in the app."
          error={remove.error ? errorText(remove.error) : undefined}
          confirmTitle="Remove"
          danger
          busy={remove.isPending}
          onConfirm={() => remove.mutate()}
          onClose={closeSheet}
          testID="remove-sheet"
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surfaceSecondary },
  err: { color: colors.error, padding: spacing.lg },
  section: {
    color: colors.muted,
    fontSize: fs.sm,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginTop: spacing.sm,
  },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    backgroundColor: colors.brandSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  rowTitle: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },
  body: { color: colors.onSurface, fontSize: fs.base, marginTop: 2 },
  muted: { color: colors.muted, fontSize: fs.sm },
  status: { color: colors.onSurface, fontSize: fs.sm, fontWeight: "700" },
  noteBox: { padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.brandSecondary },
  addendumBanner: {
    flexDirection: "row",
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.warning,
    backgroundColor: colors.brandSecondary,
  },
  bannerTitle: { color: colors.onBrandSecondary, fontSize: fs.base, fontWeight: "700" },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    backgroundColor: colors.surface,
  },
  backdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.45)", justifyContent: "center", padding: spacing.lg },
  modal: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
    maxWidth: 560,
    width: "100%",
    alignSelf: "center",
  },
  sheetError: { color: colors.error, fontSize: fs.base, fontWeight: "600" },
  sheetButtons: { flexDirection: "row", gap: spacing.sm },
  noteText: { color: colors.onBrandSecondary, fontSize: fs.sm, lineHeight: 18 },
}));
