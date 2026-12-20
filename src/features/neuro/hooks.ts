import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";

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
