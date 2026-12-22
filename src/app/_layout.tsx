import { useEffect } from "react";
import { View, ActivityIndicator, Text, StyleSheet } from "react-native";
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
import { caseStore } from "@/features/neuro/caseStore";
import { ToastProvider } from "@/components/toast";
import { WakeBanner } from "@/components/WakeBanner";

function Splash() {
  return (
    <View style={splashStyles.container}>
      <View style={splashStyles.logo}>
        <Text style={splashStyles.logoText}>M</Text>
      </View>
      <Text style={splashStyles.brand}>MediOS</Text>
      <ActivityIndicator color="#0A192F" style={{ marginTop: 24 }} />
    </View>
  );
}

function AuthGate() {
  const { user, loading } = useAuth();
  const segments = useSegments();
  const router = useRouter();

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

  // Neurology case text is patient-identifiable and lives in memory; drop it when the session ends.
  useEffect(() => {
    if (!user) caseStore.reset();
  }, [user]);

  if (loading) return <Splash />;

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: "#FFFFFF" } }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="login" />
      <Stack.Screen name="onboarding" />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="patient/new" options={{ presentation: "modal" }} />
      <Stack.Screen name="patient/[id]" />
      <Stack.Screen name="encounter/[id]" />
      <Stack.Screen name="cardio/[id]" />
      <Stack.Screen name="ecg/[id]" />
      <Stack.Screen name="document/[id]" />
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

const splashStyles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  logo: {
    width: 76,
    height: 76,
    borderRadius: 20,
    backgroundColor: "#0A192F",
    alignItems: "center",
    justifyContent: "center",
  },
  logoText: { color: "#FFFFFF", fontSize: 40, fontWeight: "800" },
  brand: { marginTop: 16, fontSize: 26, fontWeight: "800", color: "#0A192F", letterSpacing: -0.5 },
});
