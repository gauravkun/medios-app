import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { useInfiniteQuery, type RefetchOptions } from "@tanstack/react-query";

import { useToast } from "@/components/toast";
import { apiFetch } from "@/lib/api";
import { errorText } from "./format";
import { mergePages, nextSkip, type EncounterPage } from "./list";

const PAGE_SIZE = 30;

export function useEncounters(filter: "status=pending" | `patient_id=${string}`) {
  return useInfiniteQuery({
    queryKey: ["clinical-encounters", "list", filter],
    queryFn: ({ pageParam }) =>
      apiFetch<EncounterPage>(`/clinical/encounters?${filter}&limit=${PAGE_SIZE}&skip=${pageParam}`),
    initialPageParam: 0,
    getNextPageParam: nextSkip,
    select: mergePages,
  });
}

/** Refetch when the screen gains focus (tabs stay mounted), and pull-to-refresh that reports a failure. */
export function useRefresh(refetch: (options?: RefetchOptions) => Promise<unknown>) {
  const { show } = useToast();
  const [refreshing, setRefreshing] = useState(false);
  useFocusEffect(
    useCallback(() => {
      refetch({ cancelRefetch: false });
    }, [refetch]),
  );
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refetch({ throwOnError: true });
    } catch (e) {
      show(errorText(e), "error");
    }
    setRefreshing(false);
  }, [refetch, show]);
  return { refreshing, onRefresh };
}
