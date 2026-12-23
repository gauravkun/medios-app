// The + tab: choose the patient, then start the encounter on /history/new.
import { useCallback } from "react";
import { KeyboardAvoidingView, Platform } from "react-native";
import { useRouter } from "expo-router";

import { AppHeader } from "@/components/ui";
import { PatientPicker, type Patient } from "@/features/encounters/PatientPicker";
import { makeStyles } from "@/theme";

export default function NewEncounter() {
  const styles = useStyles();
  const router = useRouter();
  const start = useCallback(
    (p: Patient) => router.push({ pathname: "/history/new", params: { patientId: p.id } }),
    [router],
  );
  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <AppHeader title="New encounter" subtitle="Choose the patient" testID="new-encounter-header" />
      <PatientPicker hint="Starts a new encounter for this patient" onChoose={start} />
    </KeyboardAvoidingView>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surface },
}));
