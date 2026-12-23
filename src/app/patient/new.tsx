import { useState } from "react";
import { View, Text, ScrollView, KeyboardAvoidingView, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation, useRouter } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { makeStyles } from "@/theme";
import { spacing, fs } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { AppHeader, Button, Field, Segmented } from "@/components/ui";
import { useToast } from "@/components/toast";
import { errorText, mayBeStored } from "@/features/encounters/format";
import { backOrHub } from "@/features/history/back";

const BLOOD = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-", "Unknown"];

export default function NewPatient() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const navigation = useNavigation();
  const qc = useQueryClient();
  const toast = useToast();

  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [age, setAge] = useState("");
  const [sex, setSex] = useState("Male");
  const [phone, setPhone] = useState("");
  const [blood, setBlood] = useState("Unknown");
  const [allergies, setAllergies] = useState("");

  const mut = useMutation({
    mutationFn: () =>
      apiFetch("/patients", {
        method: "POST",
        body: {
          first_name: first.trim(),
          last_name: last.trim() || null,
          age: age ? parseInt(age, 10) : null,
          sex,
          phone: phone.trim() || null,
          blood_group: blood,
          allergies: allergies
            ? allergies
                .split(",")
                .map((a) => a.trim())
                .filter(Boolean)
            : [],
        },
      }),
    onSuccess: (p: any) => {
      toast.show("Patient created", "success");
      // Left with the browser's or phone's own back: do not swap the screen the doctor is on by now.
      if (navigation.isFocused()) router.replace(`/patient/${p.id}`);
    },
    // Also after an error: a request without an answer may still have made the patient.
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["patients"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
  const problem =
    mut.error &&
    (mayBeStored(mut.error)
      ? "No clear answer from the server. The patient may be saved already. Look in Patients before you save again."
      : errorText(mut.error));
  const back = () => {
    if (mut.isPending) return; // the patient is being made; their page opens in a moment
    backOrHub(router);
  };

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <AppHeader title="New Patient" onBack={back} testID="new-patient-header" />
      <ScrollView
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 120, gap: spacing.lg }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.rowGap}>
          <View style={{ flex: 1 }}>
            <Field label="First name" value={first} onChangeText={setFirst} placeholder="Rahul" testID="np-first" />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Last name" value={last} onChangeText={setLast} placeholder="Kumar" testID="np-last" />
          </View>
        </View>

        <View style={styles.rowGap}>
          <View style={{ width: 110 }}>
            <Field
              label="Age"
              value={age}
              onChangeText={(t) => setAge(t.replace(/[^0-9]/g, ""))}
              keyboardType="number-pad"
              placeholder="35"
              testID="np-age"
            />
          </View>
          <View style={{ flex: 1, gap: spacing.xs }}>
            <Text style={styles.label}>Sex</Text>
            <Segmented options={["Male", "Female", "Other"]} value={sex} onChange={setSex} testID="np-sex" />
          </View>
        </View>

        <Field
          label="Phone"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          placeholder="+91…"
          testID="np-phone"
        />

        <View style={{ gap: spacing.xs }}>
          <Text style={styles.label}>Blood group</Text>
          <Segmented options={BLOOD.slice(0, 4)} value={blood} onChange={setBlood} />
          <View style={{ height: spacing.sm }} />
          <Segmented options={BLOOD.slice(4, 8)} value={blood} onChange={setBlood} />
          <View style={{ height: spacing.sm }} />
          <Segmented options={BLOOD.slice(8)} value={blood} onChange={setBlood} />
        </View>

        <Field
          label="Allergies (comma separated)"
          value={allergies}
          onChangeText={setAllergies}
          placeholder="Penicillin, Sulfa"
          testID="np-allergies"
        />
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        {problem ? (
          <Text style={styles.error} accessibilityRole="alert" testID="np-error">
            {problem}
          </Text>
        ) : null}
        <Button
          title="Save patient"
          icon="check"
          onPress={() => mut.mutate()}
          loading={mut.isPending}
          disabled={first.trim().length < 2}
          testID="np-save"
        />
      </View>
    </KeyboardAvoidingView>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surface },
  rowGap: { flexDirection: "row", gap: spacing.md },
  label: { color: colors.onSurfaceSecondary, fontSize: fs.base, fontWeight: "600" },
  error: { color: colors.error, fontSize: fs.base, fontWeight: "600", marginBottom: spacing.md },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    backgroundColor: colors.surface,
  },
}));
