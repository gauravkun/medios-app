import { View, Text, ScrollView, Pressable } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";
import { apiFetch } from "@/lib/api";
import { AppHeader, Loading, Badge, EmptyState } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { formatDate, formatDateTime } from "@/features/encounters/format";

const LEADS = ["I", "II", "III", "aVR", "aVL", "aVF", "V1", "V2", "V3", "V4", "V5", "V6"];

function leadsWith(study: any, status: string): string[] {
  const cs = study.clinician_structured;
  if (cs?.st_grid && Object.keys(cs.st_grid).length) {
    return LEADS.filter((l) => cs.st_grid[l] === status);
  }
  const isch = study.ai_interpretation?.ischemia || {};
  if (status === "STE") return isch.st_elevation_leads || [];
  if (status === "STD") return isch.st_depression_leads || [];
  return isch.t_inversion_leads || [];
}

function fieldOf(study: any, key: string) {
  const cs = study.clinician_structured || {};
  const ai = study.ai_interpretation || {};
  const v = cs[key] ?? ai[key];
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "number" && Number.isInteger(v)) return String(v);
  if (typeof v === "number") return String(Math.round(v));
  return String(v);
}

const ROWS: [string, (s: any) => string][] = [
  ["Rate (bpm)", (s) => fieldOf(s, "rate_bpm")],
  ["Rhythm", (s) => fieldOf(s, "rhythm")],
  ["Axis", (s) => fieldOf(s, "axis")],
  ["PR (ms)", (s) => fieldOf(s, "pr_ms")],
  ["QRS (ms)", (s) => fieldOf(s, "qrs_ms")],
  ["QTc (ms)", (s) => fieldOf(s, "qtc_ms")],
  ["ST \u2191", (s) => leadsWith(s, "STE").join(", ") || "—"],
  ["ST \u2193", (s) => leadsWith(s, "STD").join(", ") || "—"],
  ["T inv", (s) => leadsWith(s, "TINV").join(", ") || "—"],
];

// Notable-change thresholds for trend arrows.
const TREND: Record<string, { key: string; delta: number }> = {
  "Rate (bpm)": { key: "rate_bpm", delta: 15 },
  "QTc (ms)": { key: "qtc_ms", delta: 20 },
};

function numVal(study: any, key: string): number | null {
  const cs = study.clinician_structured || {};
  const ai = study.ai_interpretation || {};
  const v = cs[key] ?? ai[key];
  return typeof v === "number" ? v : null;
}

// Returns "up" | "down" | null when the value moved notably vs the previous study.
function trendFor(label: string, cur: any, prev: any): "up" | "down" | null {
  const t = TREND[label];
  if (!t || !prev) return null;
  const a = numVal(prev, t.key);
  const b = numVal(cur, t.key);
  if (a === null || b === null) return null;
  if (b - a >= t.delta) return "up";
  if (a - b >= t.delta) return "down";
  return null;
}

export default function EcgTimeline() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { patientId } = useLocalSearchParams<{ patientId: string }>();
  const { data, isLoading } = useQuery({
    queryKey: ["ecg", patientId],
    queryFn: () => apiFetch<any[]>(`/ecg?patient_id=${patientId}`),
  });

  if (isLoading || !data) {
    return (
      <View style={styles.container}>
        <AppHeader title="ECG timeline" onBack={() => router.back()} />
        <Loading label="Loading ECGs…" />
      </View>
    );
  }

  // oldest -> newest
  const studies = [...data].sort((a, b) => (a.created_at || "").localeCompare(b.created_at || ""));

  const statusLabel = (s: any) =>
    s.review_status === "CLINICIAN_CONFIRMED"
      ? "Confirmed"
      : s.review_status === "CLINICIAN_EDITED"
        ? "Edited"
        : s.review_status === "CLINICIAN_REJECTED"
          ? "Rejected"
          : "AI draft";

  return (
    <View style={styles.container}>
      <AppHeader title="ECG timeline" onBack={() => router.back()} />
      {studies.length < 2 ? (
        <EmptyState
          icon="activity"
          title="Not enough ECGs"
          subtitle="Analyze at least two ECGs for this patient to compare them over time."
        />
      ) : (
        <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 40 }}>
          <Text style={styles.hint}>
            Oldest to newest. Confirmed clinician values are shown when available, otherwise the AI read.
          </Text>
          <View style={styles.table}>
            {/* fixed label column */}
            <View style={styles.labelCol}>
              <View style={[styles.headCell, styles.labelHead]}>
                <Text style={styles.headLabel}>ECG</Text>
              </View>
              {ROWS.map(([label]) => (
                <View key={label} style={styles.cell}>
                  <Text style={styles.rowLabel}>{label}</Text>
                </View>
              ))}
            </View>
            {/* scrollable study columns */}
            <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ gap: spacing.sm }}>
              {studies.map((s, i) => (
                <Pressable
                  key={s.id}
                  style={styles.col}
                  onPress={() => router.push(`/ecg/${s.id}`)}
                  testID={`timeline-ecg-${s.id}`}
                >
                  <View style={[styles.headCell, styles.colHead]}>
                    <Text style={styles.colDate}>{formatDate(s.created_at)}</Text>
                    <Text style={styles.colTime}>{formatDateTime(s.created_at).split(", ")[1]}</Text>
                    <Badge
                      label={statusLabel(s)}
                      tone={
                        s.review_status === "CLINICIAN_CONFIRMED"
                          ? "success"
                          : (s.ai_interpretation?.urgent_flags || []).length
                            ? "danger"
                            : "warning"
                      }
                    />
                  </View>
                  {ROWS.map(([label, get], ri) => {
                    const prev = i > 0 ? get(studies[i - 1]) : null;
                    const cur = get(s);
                    const changed = prev !== null && prev !== cur && cur !== "—";
                    const isSt = label.startsWith("ST") || label === "T inv";
                    const trend = i > 0 ? trendFor(label, s, studies[i - 1]) : null;
                    return (
                      <View key={label} style={[styles.cell, ri % 2 ? styles.cellAlt : null]}>
                        <View style={styles.cellInner}>
                          <Text
                            style={[
                              styles.cellText,
                              changed ? styles.changed : null,
                              isSt && cur !== "—" ? { color: colors.error, fontWeight: "700" } : null,
                            ]}
                            numberOfLines={4}
                          >
                            {cur}
                          </Text>
                          {trend ? (
                            <Icon
                              name={trend === "up" ? "arrow-up-right" : "arrow-down-right"}
                              size={15}
                              color={trend === "up" ? colors.error : colors.info}
                            />
                          ) : null}
                        </View>
                      </View>
                    );
                  })}
                </Pressable>
              ))}
            </ScrollView>
          </View>
          <Text style={styles.legend}>
            Highlighted values changed from the previous ECG. Arrows mark a notable move in rate (\u226515 bpm) or QTc
            (\u226520 ms). Tap a column to open that ECG.
          </Text>
        </ScrollView>
      )}
    </View>
  );
}

const ROW_H = 60;
const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.surface },
  hint: { color: colors.muted, fontSize: fs.sm, marginBottom: spacing.md },
  table: {
    flexDirection: "row",
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    overflow: "hidden",
  },
  labelCol: { width: 96, borderRightWidth: 1, borderRightColor: colors.border, backgroundColor: colors.surface },
  headCell: {
    height: 84,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: spacing.sm,
    gap: 2,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  labelHead: { backgroundColor: colors.surfaceSecondary },
  headLabel: { color: colors.onSurfaceSecondary, fontSize: fs.sm, fontWeight: "800" },
  colHead: { backgroundColor: colors.surfaceSecondary },
  colDate: { color: colors.onSurface, fontSize: fs.sm, fontWeight: "800" },
  colTime: { color: colors.muted, fontSize: fs.xs },
  cell: {
    height: ROW_H,
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  cellInner: { flexDirection: "row", alignItems: "center", gap: 4 },
  cellAlt: { backgroundColor: colors.surface },
  col: { width: 132, backgroundColor: colors.surface },
  rowLabel: { color: colors.onSurfaceSecondary, fontSize: fs.sm, fontWeight: "600" },
  cellText: { color: colors.onSurface, fontSize: fs.sm },
  changed: { color: colors.brandPrimary, fontWeight: "800" },
  legend: { color: colors.muted, fontSize: fs.sm, marginTop: spacing.md },
}));
