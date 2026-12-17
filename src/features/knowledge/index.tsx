import { useQuery } from "@tanstack/react-query";
import { View, Text } from "react-native";
import { apiFetch } from "@/lib/api";
import { Badge } from "@/components/ui";
import { useTheme } from "@/theme";

export const K_STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  processing: "Processing",
  awaiting_review: "Awaiting review",
  approved: "Approved",
  rejected: "Rejected",
  superseded: "Superseded",
  archived: "Archived",
};
const TONE: Record<string, any> = {
  draft: "neutral",
  processing: "info",
  awaiting_review: "warning",
  approved: "success",
  rejected: "danger",
  superseded: "neutral",
  archived: "neutral",
};

export function KStatus({ status, testID }: { status: string; testID?: string }) {
  return (
    <View testID={testID || `kstatus-${status}`}>
      <Badge
        label={`${status === "approved" ? "✓ " : status === "superseded" ? "⟲ " : ""}${K_STATUS_LABEL[status] || status}`}
        tone={TONE[status] || "neutral"}
      />
    </View>
  );
}

export const ENTITY_LABEL: Record<string, string> = {
  sources: "Evidence sources",
  diseases: "Diseases",
  manifestations: "Manifestations",
  relationships: "Disease–manifestation links",
  rules: "Clinical rules",
  investigations: "Investigations",
  pathways: "Management pathways",
  "red-flags": "Red flags",
  contraindications: "Contraindications & precautions",
};
export const LABEL_FIELD: Record<string, string> = {
  sources: "title",
  diseases: "name",
  manifestations: "name",
  relationships: "key",
  rules: "name",
  investigations: "name",
  pathways: "title",
  "red-flags": "title",
  contraindications: "subject",
};

export function useKMeta() {
  return useQuery({ queryKey: ["k-meta"], queryFn: () => apiFetch<any>("/clinical/knowledge/meta"), staleTime: 60000 });
}

/** Banner shown wherever unapproved knowledge is visible. */
export function NotActiveNote({ status }: { status: string }) {
  const { colors } = useTheme();
  if (status === "approved") return null;
  return (
    <Text style={{ fontSize: 13, fontWeight: "700", color: colors.warning }} testID="k-not-active">
      Not active clinical knowledge — {K_STATUS_LABEL[status] || status}. Never use for patient care until approved.
    </Text>
  );
}
