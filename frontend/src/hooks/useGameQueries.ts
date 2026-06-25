import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { crimesAPI } from "../services/crimes";
import { getLiveStats } from "../services/stats";
import { useAuth } from "./useAuth";
import { toast } from "../utils/toast";


export const QUERY_KEYS = {
  crimes: ["crimes"]     as const,
  user:   ["user"]       as const,
  stats:  ["stats-live"] as const,
  admin:  ["admin"]      as const,
} as const;

export function useCurrentUser() {
  const { user, loading, error } = useAuth();
  return { data: user, isLoading: loading, error };
}

export function useCrimes() {
  return useQuery({
    queryKey:             QUERY_KEYS.crimes,
    queryFn:              () => crimesAPI.getCrimes(),
    staleTime:            30 * 1000,
    refetchOnWindowFocus: true,
  });
}

export function useAttemptCrime() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: (crimeKey: string) => crimesAPI.attemptCrime(crimeKey),
    onSuccess: (data) => {
      qc.setQueryData(
        QUERY_KEYS.crimes,
        (old: Awaited<ReturnType<typeof crimesAPI.getCrimes>> | undefined) => {
          if (!old) return old;
          return {
            ...old,
            user:   { ...old.user, ...data.user },
            crimes: old.crimes.map((c) =>
              c.key === data.crime.key
                ? { ...c, progress: { ...c.progress, ...data.progress } }
                : c
            ),
          };
        }
      );
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Something went wrong");
    },
  });
}

export function useLiveStats() {
  return useQuery({
    queryKey:        QUERY_KEYS.stats,
    queryFn:         getLiveStats,
    staleTime:       30 * 1000,
    refetchInterval: 30 * 1000,
  });
}
