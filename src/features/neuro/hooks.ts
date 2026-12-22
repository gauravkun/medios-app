import { useCallback, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";

import { apiFetch } from "@/lib/api";
import { caseStore, useCase } from "./caseStore";
import { loadEngines } from "./engine";
import type { KnowledgeBase } from "./engine/types";

/** Engines and their data (about 750 KB), loaded on first use and kept for the session. */
export function useNeuroEngines() {
  return useQuery({ queryKey: ["neuro-engines"], queryFn: loadEngines, staleTime: Infinity, gcTime: Infinity });
}

/** The 1.4 MB knowledge base, loaded only when a knowledge-base or examination screen opens. */
export function useKnowledgeBase() {
  return useQuery({
    queryKey: ["neuro-kb"],
    queryFn: async () => {
      const m = await import("./data/kb.json");
      return ((m as { default?: KnowledgeBase }).default ?? m) as KnowledgeBase;
    },
    staleTime: Infinity,
    gcTime: Infinity,
  });
}

export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/**
 * The neurology case of one encounter. The screen opens it each time it gains focus, so a reload, a
 * direct link or a return from another encounter always shows this encounter's case and no other.
 * `ready` stays false until it is open; render no case text before then.
 */
export function useEncounterCase(encounterId: string | undefined) {
  // Same query as the encounter hub, so the patient's name is usually already cached.
  const enc = useQuery({
    queryKey: ["clinical-encounter", encounterId],
    queryFn: () => apiFetch<any>(`/clinical/encounters/${encounterId}`),
    enabled: !!encounterId,
  });
  const p = enc.data?.patient;
  const name = p ? `${p.first_name} ${p.last_name || ""}`.trim() : "";
  useFocusEffect(
    useCallback(() => {
      if (encounterId) caseStore.open(encounterId, name);
    }, [encounterId, name]),
  );
  const c = useCase();
  return { ...c, ready: !!encounterId && c.encounterId === encounterId };
}
