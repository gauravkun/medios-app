// Lightweight toast (replaces Alert). Mounted once at app root.
import React, { createContext, useContext, useCallback, useRef, useState } from "react";
import { Animated, Text, View, Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { makeStyles, useTheme } from "@/theme";
import { spacing, radius, fs } from "@/theme/tokens";
import { Icon } from "@/components/Icon";

type Kind = "success" | "error" | "info";
type ToastCtx = { show: (msg: string, kind?: Kind) => void };
const Ctx = createContext<ToastCtx>({ show: () => {} });
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<{ msg: string; kind: Kind } | null>(null);
  const [opacity] = useState(() => new Animated.Value(0));
  const timer = useRef<any>(null);

  const show = useCallback(
    (msg: string, kind: Kind = "info") => {
      setState({ msg, kind });
      Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }).start();
      if (timer.current) clearTimeout(timer.current);
      const readable = Math.max(2800, msg.length * 60); // a warning of two sentences needs longer than "Saved"
      timer.current = setTimeout(() => {
        Animated.timing(opacity, { toValue: 0, duration: 220, useNativeDriver: true }).start(() => setState(null));
      }, readable);
    },
    [opacity],
  );

  const iconName = state?.kind === "success" ? "check-circle" : state?.kind === "error" ? "alert-circle" : "info";
  const tint = state?.kind === "success" ? colors.success : state?.kind === "error" ? colors.error : colors.info;

  return (
    <Ctx.Provider value={{ show }}>
      {children}
      {state && (
        <Animated.View
          pointerEvents="none"
          style={[styles.wrap, { opacity, top: insets.top + spacing.md }]}
          testID="app-toast"
        >
          <View style={styles.toast}>
            <Icon name={iconName} size={18} color={tint} />
            <Text style={styles.txt} numberOfLines={4}>
              {state.msg}
            </Text>
          </View>
        </Animated.View>
      )}
    </Ctx.Provider>
  );
}

const useStyles = makeStyles((colors) => ({
  wrap: {
    position: "absolute",
    left: spacing.lg,
    right: spacing.lg,
    alignItems: "center",
    zIndex: 9999,
  },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.surfaceInverse,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    maxWidth: 440,
    ...Platform.select({
      ios: { shadowColor: "#000", shadowOpacity: 0.2, shadowRadius: 12, shadowOffset: { width: 0, height: 6 } },
      android: { elevation: 6 },
      default: {},
    }),
  },
  txt: { color: colors.onSurfaceInverse, fontSize: fs.base, flexShrink: 1, fontWeight: "500" },
}));
