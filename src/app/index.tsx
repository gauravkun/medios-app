import { View, ActivityIndicator, StyleSheet } from "react-native";

// Entry route. The AuthGate in _layout redirects to /login, /onboarding, or
// /(tabs) once auth state resolves — this just shows a neutral splash.
export default function Index() {
  return (
    <View style={styles.container}>
      <ActivityIndicator color="#0A192F" size="large" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
});
