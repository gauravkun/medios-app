import React from "react";
import { View, Text } from "react-native";
import Svg, { Path, Circle, Line } from "react-native-svg";
import { makeStyles, useTheme } from "@/theme";
import { spacing, fs, radius } from "@/theme/tokens";

type Status = "STE" | "STD" | "TINV" | "ISO";
export type StGrid = Record<string, Status | string>;

const TERRITORIES: { key: string; label: string; leads: string[] }[] = [
  { key: "septal", label: "Septal", leads: ["V1", "V2"] },
  { key: "anterior", label: "Anterior", leads: ["V3", "V4"] },
  { key: "lateral", label: "Lateral", leads: ["I", "aVL", "V5", "V6"] },
  { key: "inferior", label: "Inferior", leads: ["II", "III", "aVF"] },
];
const ALL_LEADS = ["I", "II", "III", "aVR", "aVL", "aVF", "V1", "V2", "V3", "V4", "V5", "V6"];

const CHANGE: Record<string, string> = { STE: "ST elevation", STD: "ST depression", TINV: "T inversion" };

/** What the AI read reports. A key can also be its own words, such as "inferior leads", when it named no lead. */
export function aiStGrid(ischemia: any): StGrid {
  const grid: StGrid = {};
  const add = (leads: string[] | undefined, status: Status) => leads?.forEach((l) => (grid[l] ??= status));
  add(ischemia?.st_elevation_leads, "STE");
  add(ischemia?.st_depression_leads, "STD");
  add(ischemia?.t_inversion_leads, "TINV");
  return grid;
}

function territoryStatus(grid: StGrid, leads: string[]): Status {
  const vals = leads.map((l) => grid[l]);
  if (vals.includes("STE")) return "STE";
  if (vals.includes("STD")) return "STD";
  if (vals.includes("TINV")) return "TINV";
  return "ISO";
}

export function EcgLeadMap({ stGrid, title = "ST / T territory map" }: { stGrid: StGrid; title?: string }) {
  const styles = useStyles();
  const { colors } = useTheme();

  const tone = (s: Status) =>
    s === "STE" ? colors.error : s === "STD" ? colors.warning : s === "TINV" ? colors.info : colors.surfaceSecondary;
  const fill = (s: Status) =>
    s === "STE" ? colors.error : s === "STD" ? colors.warning : s === "TINV" ? colors.info : "transparent";

  const terrStatus: Record<string, Status> = {};
  TERRITORIES.forEach((t) => (terrStatus[t.key] = territoryStatus(stGrid, t.leads)));
  const marked = Object.entries(stGrid).filter(([, s]) => s && s !== "ISO");
  const inWords = marked.filter(([lead]) => !ALL_LEADS.includes(lead));

  // heart region centres on a 160x150 viewbox
  const regions: Record<string, { cx: number; cy: number }> = {
    anterior: { cx: 80, cy: 46 },
    septal: { cx: 52, cy: 76 },
    lateral: { cx: 112, cy: 72 },
    inferior: { cx: 80, cy: 112 },
  };

  return (
    <View style={styles.wrap} testID="ecg-lead-map">
      <Text style={styles.title}>{title}</Text>
      <View style={styles.row}>
        {/* Heart schematic */}
        <Svg width={150} height={140} viewBox="0 0 160 150">
          {/* stylised heart silhouette */}
          <Path
            d="M80 138 C 20 96, 20 40, 54 30 C 70 25, 80 36, 80 46 C 80 36, 90 25, 106 30 C 140 40, 140 96, 80 138 Z"
            fill={colors.surfaceSecondary}
            stroke={colors.border}
            strokeWidth={2}
          />
          {/* dividing hints */}
          <Line x1="80" y1="46" x2="80" y2="128" stroke={colors.border} strokeWidth={1} opacity={0.5} />
          {TERRITORIES.map((t) => {
            const s = terrStatus[t.key];
            const r = regions[t.key];
            return (
              <Circle
                key={t.key}
                cx={r.cx}
                cy={r.cy}
                r={15}
                fill={fill(s)}
                fillOpacity={s === "ISO" ? 0 : 0.85}
                stroke={s === "ISO" ? colors.border : fill(s)}
                strokeWidth={s === "ISO" ? 1.5 : 0}
              />
            );
          })}
        </Svg>

        {/* Territory legend */}
        <View style={styles.terrList}>
          {TERRITORIES.map((t) => {
            const s = terrStatus[t.key];
            return (
              <View key={t.key} style={styles.terrRow}>
                <View style={[styles.dot, { backgroundColor: s === "ISO" ? colors.border : tone(s) }]} />
                <Text style={styles.terrLabel}>{t.label}</Text>
                <Text style={[styles.terrStatus, s !== "ISO" ? { color: tone(s) } : null]}>
                  {s === "STE" ? "ST↑" : s === "STD" ? "ST↓" : s === "TINV" ? "T inv" : "—"}
                </Text>
              </View>
            );
          })}
        </View>
      </View>

      {/* 12-lead grid */}
      <View style={styles.grid}>
        {ALL_LEADS.map((l) => {
          const s = (stGrid[l] as Status) || "ISO";
          const on = s !== "ISO";
          return (
            <View
              key={l}
              style={[
                styles.leadCell,
                { backgroundColor: on ? tone(s) : colors.surfaceSecondary, borderColor: on ? tone(s) : colors.border },
              ]}
            >
              <Text style={[styles.leadName, on ? { color: colors.onBrandPrimary } : null]}>{l}</Text>
              {on ? <Text style={styles.leadTag}>{s === "STE" ? "↑" : s === "STD" ? "↓" : "T"}</Text> : null}
            </View>
          );
        })}
      </View>

      {inWords.map(([where, s]) => (
        <Text key={where} style={[styles.inWords, { color: tone(s as Status) }]}>
          {`${CHANGE[s]}: ${where}`}
        </Text>
      ))}
      {!marked.length ? <Text style={styles.none}>No lead marked. This does not mean the ECG is normal.</Text> : null}
      <View style={styles.legend}>
        <LegendDot color={colors.error} label="ST elevation" />
        <LegendDot color={colors.warning} label="ST depression" />
        <LegendDot color={colors.info} label="T inversion" />
      </View>
    </View>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  const styles = useStyles();
  return (
    <View style={styles.legendItem}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  wrap: { gap: spacing.md },
  title: { color: colors.onSurface, fontSize: fs.lg, fontWeight: "700" },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  terrList: { flex: 1, gap: spacing.xs },
  terrRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  dot: { width: 12, height: 12, borderRadius: 6 },
  terrLabel: { flex: 1, color: colors.onSurfaceSecondary, fontSize: fs.base },
  terrStatus: { color: colors.muted, fontSize: fs.base, fontWeight: "700" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  leadCell: {
    width: "15%",
    flexGrow: 1,
    borderRadius: radius.sm,
    borderWidth: 1,
    paddingVertical: spacing.xs,
    alignItems: "center",
  },
  leadName: { color: colors.onSurface, fontSize: fs.sm, fontWeight: "800" },
  leadTag: { color: colors.onBrandPrimary, fontSize: fs.sm, fontWeight: "800" },
  none: { color: colors.muted, fontSize: fs.base },
  inWords: { fontSize: fs.base, fontWeight: "700" },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  legendText: { color: colors.muted, fontSize: fs.sm },
}));
