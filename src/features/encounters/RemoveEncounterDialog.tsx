import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useToast } from "@/components/toast";
import { apiFetch } from "@/lib/api";
import { ConfirmDialog } from "./ConfirmDialog";
import { errorText, formatDate, patientName } from "./format";
import type { HubEncounter } from "./list";

/** Removes an unfinished encounter after asking. The API decides whether it is erased or hidden (ADR-031). */
export function RemoveEncounterDialog({ encounter, onClose }: { encounter: HubEncounter | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { show } = useToast();
  const remove = useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ id: string; removed: "erased" | "hidden" }>(`/clinical/encounters/${id}`, { method: "DELETE" }),
    onSuccess: (r) => {
      qc.removeQueries({ queryKey: ["clinical-encounter", r.id] });
      show(r.removed === "erased" ? "Blank encounter erased" : "Encounter removed. It is kept for audit.", "success");
    },
    onError: (e) => show(errorText(e), "error"),
    onSettled: () => {
      onClose();
      for (const key of ["dashboard", "clinical-encounters", "patient", "documents"])
        qc.invalidateQueries({ queryKey: [key] });
    },
  });
  const about = encounter
    ? [patientName(encounter.patient), encounter.presenting_complaint, formatDate(encounter.encounter_at)]
        .filter(Boolean)
        .join(", ") + "\n\n"
    : "";
  return (
    <ConfirmDialog
      visible={!!encounter}
      title="Remove this unfinished encounter?"
      body={`${about}If nothing was recorded in it, it is erased. Otherwise it is hidden from your lists and kept for audit. You cannot bring it back from the app.`}
      confirmLabel="Remove"
      busy={remove.isPending}
      onConfirm={() => encounter && remove.mutate(encounter.id)}
      onCancel={onClose}
    />
  );
}
