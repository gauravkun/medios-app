// Link a patient to an encounter that was started without one. It cannot be moved to someone else afterwards.
import { useState } from "react";
import { KeyboardAvoidingView, Platform } from "react-native";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useToast } from "@/components/toast";
import { AppHeader } from "@/components/ui";
import { ConfirmDialog } from "@/features/encounters/ConfirmDialog";
import { errorText, patientDetail, patientName } from "@/features/encounters/format";
import { PatientPicker, type Patient } from "@/features/encounters/PatientPicker";
import { backOrHub } from "@/features/history/back";
import { apiFetch } from "@/lib/api";
import { makeStyles } from "@/theme";

export default function LinkPatient() {
  const styles = useStyles();
  const router = useRouter();
  const navigation = useNavigation();
  const qc = useQueryClient();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [chosen, setChosen] = useState<Patient | null>(null);

  const link = useMutation({
    mutationFn: (p: Patient) => apiFetch(`/clinical/encounters/${id}`, { method: "PATCH", body: { patient_id: p.id } }),
    onSuccess: () => {
      for (const key of ["clinical-encounter", "clinical-encounters", "dashboard", "patient"])
        qc.invalidateQueries({ queryKey: [key] });
      toast.show("Patient linked", "success");
      // Left with the browser's or phone's own back: do not close the screen the doctor is on by now.
      if (navigation.isFocused()) backOrHub(router, id);
    },
    onError: (e) => {
      setChosen(null);
      toast.show(errorText(e), "error");
    },
  });

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <AppHeader
        title="Link a patient"
        subtitle="Choose who this encounter is about"
        onBack={() => backOrHub(router, id)}
      />
      <PatientPicker hint="Links this patient to the encounter" onChoose={setChosen} />
      <ConfirmDialog
        visible={!!chosen}
        title={`Link ${patientName(chosen)}?`}
        body={`${chosen ? patientDetail(chosen) : ""}\n\nCheck that this is the right person. An encounter cannot be moved to another patient later.`}
        confirmLabel="Link patient"
        destructive={false}
        busy={link.isPending}
        onConfirm={() => chosen && link.mutate(chosen)}
        onCancel={() => setChosen(null)}
      />
    </KeyboardAvoidingView>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surface },
}));
