import "@/lib/browser-back"; // first: its Back listener must be there before the router's
import { useEffect } from "react";
import { View, ActivityIndicator, Text } from "react-native";
import { Stack, useRouter, useSegments } from "expo-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { BottomSheetModalProvider } from "@gorhom/bottom-sheet";
import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";

import { ErrorBoundary } from "@/components/error-boundary";
import { queryClient } from "@/lib/query-client";
import { AuthProvider, useAuth } from "@/features/auth";
import { forgetUnsaved } from "@/features/history/saves";
import { caseStore } from "@/features/neuro/caseStore";
import { ToastProvider } from "@/components/toast";
import { WakeBanner } from "@/components/WakeBanner";
import { makeStyles, useTheme } from "@/theme";

function Splash() {
  const splashStyles = useSplashStyles();
  const { colors } = useTheme();
  return (
    <View style={splashStyles.container}>
      <View style={splashStyles.logo}>
        <Text style={splashStyles.logoText}>M</Text>
      </View>
      <Text style={splashStyles.brand}>MediOS</Text>
      <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: 24 }} />
    </View>
  );
}

/** Every page behind the sign-in. A page that is missing here opens without a session; signOut.test.tsx checks that. */
const SIGNED_IN_PAGES = [
  "(tabs)",
  "patient/[id]",
  "encounter/[id]",
  "cardio/[id]",
  "ecg/[id]",
  "ecg/timeline/[patientId]",
  "document/[id]",
  "history/index",
  "history/new",
  "history/[id]/index",
  "history/[id]/addenda",
  "history/[id]/background",
  "history/[id]/checklist",
  "history/[id]/documents",
  "history/[id]/exam",
  "history/[id]/patient",
  "history/[id]/prescription",
  "history/[id]/pulse-bp",
  "history/[id]/summary",
  "history/[id]/vitals",
  "neuro/case",
  "neuro/exam",
  "neuro/evidence/[engine]",
  "neuro/kb/index",
  "neuro/kb/[chapter]",
  "neuro/kb/revision",
  "complaints/pinned",
  "guidelines/index",
  "guidelines/[key]",
  "guidelines/diff/[id]",
  "knowledge/index",
  "knowledge/documents",
  "knowledge/document/[id]",
  "knowledge/list/[entity]",
  "knowledge/record/[entity]/[id]",
  "knowledge/search",
  "knowledge/source-new",
  "admin",
];

function AuthGate() {
  const { user, loading } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const { colors } = useTheme();

  useEffect(() => {
    if (loading) return;
    const root = segments[0];
    const inAuth = root === "login";
    const inOnboard = root === "onboarding";
    if (!user) {
      if (!inAuth) router.replace("/login");
    } else if (!user.onboarded) {
      if (!inOnboard) router.replace("/onboarding");
    } else if (inAuth || inOnboard || !root) {
      router.replace("/(tabs)");
    }
  }, [user, loading, segments, router]);

  // Patient data lives in memory: the neurology cases, changes that are not saved yet and everything read from the API.
  // Drop it when the session ends. The screens are gone by then, so none of them can put it back.
  useEffect(() => {
    if (user) return;
    caseStore.reset();
    forgetUnsaved();
    queryClient.clear();
  }, [user]);

  if (loading) return <Splash />;

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bar } }}>
      {/* First, so it is what remains when a guard changes; the effect above then opens the right page. */}
      <Stack.Screen name="index" />
      {/* A closed guard removes its pages from the history, so Back never leads into the session before. */}
      <Stack.Protected guard={!user}>
        <Stack.Screen name="login" />
      </Stack.Protected>
      <Stack.Protected guard={!!user && !user.onboarded}>
        <Stack.Screen name="onboarding" />
      </Stack.Protected>
      <Stack.Protected guard={!!user?.onboarded}>
        <Stack.Screen name="patient/new" options={{ presentation: "modal" }} />
        {SIGNED_IN_PAGES.map((name) => (
          <Stack.Screen key={name} name={name} />
        ))}
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Feather: require("@react-native-vector-icons/feather/fonts/Feather.ttf"),
  });

  return (
    <ErrorBoundary>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider>
          <QueryClientProvider client={queryClient}>
            <AuthProvider>
              <ToastProvider>
                <BottomSheetModalProvider>
                  <StatusBar style="dark" />
                  {fontsLoaded ? <AuthGate /> : <Splash />}
                  <WakeBanner />
                </BottomSheetModalProvider>
              </ToastProvider>
            </AuthProvider>
          </QueryClientProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </ErrorBoundary>
  );
}

const useSplashStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.bar, alignItems: "center", justifyContent: "center" },
  logo: {
    width: 76,
    height: 76,
    borderRadius: 20,
    backgroundColor: colors.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
  },
  logoText: { color: colors.onBrandPrimary, fontSize: 40, fontWeight: "800" },
  brand: { marginTop: 16, fontSize: 26, fontWeight: "800", color: colors.brandPrimary, letterSpacing: -0.5 },
}));
