import { View, ActivityIndicator } from "react-native";
import { makeStyles, useTheme } from "@/theme";

// Entry route. The AuthGate in _layout redirects to /login, /onboarding, or
// /(tabs) once auth state resolves — this just shows a neutral splash.
export default function Index() {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.container}>
      <ActivityIndicator color={colors.brandPrimary} size="large" />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.bar, alignItems: "center", justifyContent: "center" },
}));
