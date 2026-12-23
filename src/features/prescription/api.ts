// Prescription requests. The query key sits under ["clinical-encounter", id], so every write (and an addendum started
// on the encounter screen) refreshes the encounter and the prescription together.
import { useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { AI_TIMEOUT_MS, ApiError, apiFetch } from "@/lib/api";
import { uploadForm, type UploadFile } from "@/lib/upload";
import { toBody, type MedicineForm } from "./medicine";
import type { InstructionBundle, InstructionLine, Prescription, PrescriptionItem, ReadResult } from "./types";

export const prescriptionKey = (encounterId: string) => ["clinical-encounter", encounterId, "prescription"];

export const usePrescription = (encounterId: string) =>
  useQuery({
    queryKey: prescriptionKey(encounterId),
    queryFn: () => apiFetch<Prescription>(`/clinical/encounters/${encounterId}/prescription`),
  });

export const useInstructionBundles = () =>
  useQuery({
    queryKey: ["instruction-bundles"],
    queryFn: () => apiFetch<{ bundles: InstructionBundle[] }>("/clinical/instruction-bundles"),
  });

/** The prescription on screen is out of date: changed elsewhere, already listed, or locked. */
export const isStale = (e: unknown) => e instanceof ApiError && (e.status === 409 || e.status === 404);

/**
 * A write puts its answer in the cache at once, so the screen and the next edit have the saved revision even when the
 * reload that follows is slow or fails. A failed write may be stored all the same, or fail because the screen is out of
 * date, so it reloads too. After a conflict it stays pending until the fresh prescription is loaded.
 */
export function usePrescriptionWrites(encounterId: string) {
  const qc = useQueryClient();
  const base = `/clinical/encounters/${encounterId}/prescription`;
  const reload = () => qc.invalidateQueries({ queryKey: ["clinical-encounter", encounterId] });
  const saved = (change: (now: Prescription) => Partial<Prescription>) => {
    qc.setQueryData<Prescription>(prescriptionKey(encounterId), (now) => now && { ...now, ...change(now) });
    reload();
  };
  const onError = (e: Error) => {
    const reloaded = reload();
    return isStale(e) ? reloaded : undefined;
  };
  const add = useMutation({
    mutationFn: (items: ReturnType<typeof toBody>[]) =>
      apiFetch<Pick<Prescription, "items">>(`${base}/items`, { method: "POST", body: { items } }),
    onSuccess: ({ items }) => saved(() => ({ items, no_medicines: false })),
    onError,
  });
  const edit = useMutation({
    mutationFn: ({ item, form }: { item: PrescriptionItem; form: MedicineForm }) =>
      apiFetch<PrescriptionItem>(`${base}/items/${item.item_key}`, {
        method: "PUT",
        body: { ...toBody(form, item), expected_revision: item.revision },
      }),
    onSuccess: (edited, { item }) =>
      saved(({ items }) => ({ items: items.map((i) => (i.item_key === item.item_key ? edited : i)) })),
    onError,
  });
  const remove = useMutation({
    mutationFn: (item: PrescriptionItem) =>
      apiFetch(`${base}/items/${item.item_key}/remove`, {
        method: "POST",
        body: { expected_revision: item.revision },
      }),
    onSuccess: (_removed, item) => saved(({ items }) => ({ items: items.filter((i) => i.item_key !== item.item_key) })),
    onError,
  });
  const savePlan = useMutation({
    mutationFn: (plan: { no_medicines: boolean; general_instructions: InstructionLine[] }) =>
      apiFetch<Pick<Prescription, "no_medicines" | "general_instructions">>(`${base}/plan`, {
        method: "PUT",
        body: plan,
      }),
    onSuccess: ({ no_medicines, general_instructions }) => saved(() => ({ no_medicines, general_instructions })),
    onError,
  });
  return { add, edit, remove, savePlan };
}

/** Upload a prescription and read it. Retrying the same file does not upload it again. */
export function useReadPrescription(encounterId: string, patientId?: string) {
  const uploaded = useRef(new WeakMap<UploadFile, string>());
  return useMutation({
    mutationFn: async (file: UploadFile): Promise<ReadResult & { attachmentId: string }> => {
      let attachmentId = uploaded.current.get(file);
      if (!attachmentId) {
        const patient = patientId ? `&patient_id=${patientId}` : "";
        const attachment = await uploadForm<{ id: string }>(`/upload?encounter_id=${encounterId}${patient}`, file);
        attachmentId = attachment.id;
        uploaded.current.set(file, attachmentId);
      }
      const read = await apiFetch<ReadResult>("/medications/extract", {
        method: "POST",
        body: { attachment_id: attachmentId },
        timeoutMs: AI_TIMEOUT_MS,
      });
      return { ...read, attachmentId };
    },
  });
}
