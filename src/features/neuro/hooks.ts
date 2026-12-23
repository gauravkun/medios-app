import { useCallback, useEffect, useState } from "react";
import { AppState, Platform } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";

import { useToast } from "@/components/toast";
import { isLockedStatus } from "@/features/history/lock";
import { apiFetch } from "@/lib/api";
import { isUnsaved, useCase } from "./caseStore";
import { flushNeuroCase, openNeuroCase } from "./caseSync";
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
 * `ready` stays false until the saved case and the encounter's lock are known; render no case text before
 * then. Leaving the screen or the app saves what is still unsaved.
 */
export function useEncounterCase(encounterId: string | undefined) {
  const { show } = useToast(); // stable, unlike the object around it
  // Same query as the encounter hub, so the patient's name is usually already cached.
  const enc = useQuery({
    queryKey: ["clinical-encounter", encounterId],
    queryFn: () => apiFetch<any>(`/clinical/encounters/${encounterId}`),
    enabled: !!encounterId,
  });
  const p = enc.data?.patient;
  const name = p ? `${p.first_name} ${p.last_name || ""}`.trim() : "";
  const known = !!enc.data;
  const status: string | undefined = enc.data?.encounter?.status;
  const locked = isLockedStatus(status);
  useFocusEffect(
    useCallback(() => {
      if (encounterId && known) void openNeuroCase(encounterId, name, locked);
    }, [encounterId, known, name, locked]),
  );
  useFocusEffect(
    useCallback(() => {
      if (!encounterId) return;
      return () => {
        flushNeuroCase(encounterId).catch((e: Error) => show(e.message, "error"));
      };
    }, [encounterId, show]),
  );
  useEffect(() => {
    if (!encounterId) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") flushNeuroCase(encounterId).catch(() => {}); // shown as "Not saved" on return
    });
    return () => sub.remove();
  }, [encounterId]);

  const c = useCase();
  const mine = !!encounterId && c.encounterId === encounterId;
  const unsaved = mine && isUnsaved(c);
  useEffect(() => {
    if (Platform.OS !== "web" || !unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault(); // the browser asks before it closes the page
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  return {
    c,
    status,
    ready: mine && known && c.loaded,
    loadError: !known && enc.isError ? enc.error.message : mine && !c.loaded ? c.error : null,
    reload: () => {
      if (encounterId && known) void openNeuroCase(encounterId, name, locked);
      else void enc.refetch();
    },
  };
}
