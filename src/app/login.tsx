import { useState } from "react";
import { View, Text, StyleSheet, Pressable, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { useAuth } from "@/features/auth";
import { Icon } from "@/components/Icon";
import { useToast } from "@/components/toast";
import { GoogleSignInButton } from "@/features/auth/GoogleSignInButton";

const FEATURES = [
  { icon: "check-square", title: "Tap, don't type", sub: "Structured complaints & smart follow-ups" },
  { icon: "cpu", title: "AI documentation", sub: "Turn selections into professional notes" },
  { icon: "shield", title: "Clinician in control", sub: "Every draft is reviewed & editable" },
] as const;

export default function Login() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { signInWithIdToken, sessionEnded } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const onCredential = async (idToken: string) => {
    setBusy(true);
    try {
      await signInWithIdToken(idToken);
    } catch (e: any) {
      toast.show(e?.message || "Sign in failed. Please try again.", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.container}>
      <LinearGradient colors={["#0A192F", "#12315C"]} style={StyleSheet.absoluteFill} />
      <View
        style={[styles.content, { paddingTop: insets.top + spacing.xxxl, paddingBottom: insets.bottom + spacing.xl }]}
      >
        <View>
          <View style={styles.logo}>
            <Text style={styles.logoText}>M</Text>
          </View>
          <Text style={styles.brand}>MediOS</Text>
          <Text style={styles.tagline}>The clinical documentation operating system for doctors.</Text>
        </View>

        <View style={{ gap: spacing.md }}>
          {FEATURES.map((f) => (
            <View key={f.title} style={styles.feature}>
              <View style={styles.featureIcon}>
                <Icon name={f.icon} size={20} color={colors.onBrandPrimary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.featureTitle}>{f.title}</Text>
                <Text style={styles.featureSub}>{f.sub}</Text>
              </View>
            </View>
          ))}
        </View>

        <View style={{ gap: spacing.md }}>
          {sessionEnded ? (
            <Text style={styles.ended} accessibilityRole="alert" testID="session-ended">
              Your session has ended. Please sign in again. Changes that were not saved are lost.
            </Text>
          ) : null}
          {Platform.OS === "web" ? (
            <View style={busy ? { opacity: 0.6, pointerEvents: "none" } : undefined}>
              <GoogleSignInButton onCredential={onCredential} onError={(m) => toast.show(m, "error")} />
            </View>
          ) : (
            <Pressable
              testID="google-signin-button"
              onPress={() => toast.show("Mobile sign-in is coming soon. Please use the web app.", "error")}
              style={({ pressed }) => [styles.googleBtn, pressed && { opacity: 0.9 }]}
            >
              <Icon name="log-in" size={20} color={colors.onSurface} />
              <Text style={styles.googleText}>Continue with Google</Text>
            </Pressable>
          )}
          <Text style={styles.legal}>
            By continuing you agree to document responsibly. MediOS never fabricates clinical data.
          </Text>
        </View>
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.brandPrimary },
  content: { flex: 1, paddingHorizontal: spacing.xl, justifyContent: "space-between" },
  logo: {
    width: 64,
    height: 64,
    borderRadius: 18,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  logoText: { color: "#0A192F", fontSize: 34, fontWeight: "800" },
  brand: { color: "#FFFFFF", fontSize: 40, fontWeight: "800", marginTop: spacing.lg, letterSpacing: -1 },
  tagline: { color: "#CBD5E1", fontSize: fs.lg, marginTop: spacing.sm, lineHeight: 24 },

  feature: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderRadius: radius.lg,
    padding: spacing.md,
  },
  featureIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  featureTitle: { color: "#FFFFFF", fontSize: fs.lg, fontWeight: "700" },
  featureSub: { color: "#94A3B8", fontSize: fs.base, marginTop: 1 },

  ended: { color: "#FFFFFF", fontSize: fs.base, fontWeight: "600", textAlign: "center", lineHeight: 20 },
  googleBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    backgroundColor: "#FFFFFF",
    height: 54,
    borderRadius: radius.md,
  },
  googleText: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },
  legal: { color: "#94A3B8", fontSize: fs.sm, textAlign: "center", lineHeight: 18 },
}));
