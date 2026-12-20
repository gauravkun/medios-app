import { Tabs } from "expo-router";
import { View, Pressable, Platform } from "react-native";
import { useTheme, makeStyles } from "@/theme";
import { Icon } from "@/components/Icon";

function CenterButton({ onPress, accessibilityState }: any) {
  const styles = useStyles();
  const { colors } = useTheme();
  const focused = accessibilityState?.selected;
  return (
    <Pressable onPress={onPress} style={styles.centerWrap} testID="tab-new-encounter">
      <View style={[styles.centerBtn, focused && { backgroundColor: colors.brand }]}>
        <Icon name="plus" size={28} color={colors.onBrandPrimary} />
      </View>
    </Pressable>
  );
}

export default function TabsLayout() {
  const { colors } = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.brandPrimary,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.divider,
          ...(Platform.OS === "web" ? { height: 64 } : {}),
        },
        tabBarItemStyle: { alignSelf: "center" },
        tabBarLabelStyle: { fontSize: 11, fontWeight: "600" },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: "Home", tabBarIcon: ({ color }) => <Icon name="home" size={22} color={color} /> }}
      />
      <Tabs.Screen
        name="patients"
        options={{ title: "Patients", tabBarIcon: ({ color }) => <Icon name="users" size={22} color={color} /> }}
      />
      <Tabs.Screen
        name="new-encounter"
        options={{
          title: "",
          tabBarButton: (props) => <CenterButton {...props} />,
        }}
      />
      <Tabs.Screen
        name="documents"
        options={{ title: "Documents", tabBarIcon: ({ color }) => <Icon name="file-text" size={22} color={color} /> }}
      />
      <Tabs.Screen
        name="neuro"
        options={{ title: "Neuro", tabBarIcon: ({ color }) => <Icon name="activity" size={22} color={color} /> }}
      />
      <Tabs.Screen
        name="profile"
        options={{ title: "Profile", tabBarIcon: ({ color }) => <Icon name="user" size={22} color={color} /> }}
      />
    </Tabs>
  );
}

const useStyles = makeStyles((colors) => ({
  centerWrap: { flex: 1, alignItems: "center", justifyContent: "center" },
  centerBtn: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: colors.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
    marginTop: Platform.OS === "web" ? 0 : -16,
    shadowColor: "#0A192F",
    shadowOpacity: 0.3,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
}));
