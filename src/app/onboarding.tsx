import { useState } from "react";
import { View, Text, ScrollView, KeyboardAvoidingView, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useMutation } from "@tanstack/react-query";
import { makeStyles } from "@/theme";
import { spacing, fs } from "@/theme/tokens";
import { useAuth } from "@/features/auth";
import { apiFetch } from "@/lib/api";
import { Button, Chip, Field } from "@/components/ui";
import { useToast } from "@/components/toast";

const SPECIALTIES = [
  "General Medicine",
  "Surgery",
  "Pediatrics",
  "Obstetrics & Gynecology",
  "Orthopedics",
  "Cardiology",
  "Neurology",
  "Pulmonology",
  "Dermatology",
  "Psychiatry",
  "ENT",
  "Other",
];
const STYLES = ["Formal", "Concise", "Detailed"];

export default function Onboarding() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { user, setUser } = useAuth();
  const toast = useToast();

  const [name, setName] = useState(user?.name || "");
  const [specialization, setSpecialization] = useState<string>("General Medicine");
  const [regNo, setRegNo] = useState("");
  const [clinic, setClinic] = useState("");
  const [docStyle, setDocStyle] = useState("Formal");

  const mut = useMutation({
    mutationFn: () =>
      apiFetch("/profile", {
        method: "PATCH",
        body: {
          name,
          specialization,
          registration_number: regNo,
          clinic,
          documentation_style: docStyle,
          onboarded: true,
        },
      }),
    onSuccess: (u: any) => {
      setUser(u);
    },
    onError: () => toast.show("Couldn't save. Try again.", "error"),
  });

  const canSave = name.trim().length > 1;

  return (
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView
        contentContainerStyle={{ padding: spacing.xl, paddingTop: insets.top + spacing.xxl, gap: spacing.xl }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View>
          <Text style={styles.title}>Welcome to MediOS</Text>
          <Text style={styles.sub}>Let&apos;s set up your workspace.</Text>
        </View>

        <Field label="Your name" value={name} onChangeText={setName} placeholder="Dr. Rahul Sharma" testID="onb-name" />

        <View style={{ gap: spacing.sm }}>
          <Text style={styles.label}>Specialization</Text>
          <View style={styles.chips}>
            {SPECIALTIES.map((s) => (
              <Chip
                key={s}
                label={s}
                selected={specialization === s}
                onPress={() => setSpecialization(s)}
                testID={`onb-spec-${s}`}
              />
            ))}
          </View>
        </View>

        <Field
          label="Registration number"
          value={regNo}
          onChangeText={setRegNo}
          placeholder="e.g. MCI-123456"
          testID="onb-reg"
        />
        <Field
          label="Clinic / Hospital"
          value={clinic}
          onChangeText={setClinic}
          placeholder="City Care Hospital"
          testID="onb-clinic"
        />

        <View style={{ gap: spacing.sm }}>
          <Text style={styles.label}>Preferred documentation style</Text>
          <View style={styles.chips}>
            {STYLES.map((s) => (
              <Chip
                key={s}
                label={s}
                selected={docStyle === s}
                onPress={() => setDocStyle(s)}
                testID={`onb-style-${s}`}
              />
            ))}
          </View>
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Button
          title="Enter workspace"
          icon="arrow-right"
          onPress={() => mut.mutate()}
          loading={mut.isPending}
          disabled={!canSave}
          testID="onb-submit"
        />
      </View>
    </KeyboardAvoidingView>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surface },
  title: { color: colors.onSurface, fontSize: fs.xxxl, fontWeight: "800", letterSpacing: -0.5 },
  sub: { color: colors.muted, fontSize: fs.lg, marginTop: spacing.xs },
  label: { color: colors.onSurfaceSecondary, fontSize: fs.base, fontWeight: "600" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  footer: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    backgroundColor: colors.surface,
  },
}));
