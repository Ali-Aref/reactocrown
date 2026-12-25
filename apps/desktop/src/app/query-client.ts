import { QueryClient } from "@tanstack/react-query";

/**
 * Compact, bounded client cache. Full history and full payloads never live
 * here: list pages are metadata only (capped in the Logs window) and details
 * expire shortly after their inspector closes.
 */
export function createDesktopQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 5_000,
        gcTime: 30_000,
        retry: 1,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
      mutations: {
        retry: 0,
      },
    },
  });
}

export const desktopQueryClient = createDesktopQueryClient();

/**
 * Cancels and removes bounded session-scoped cache entries when leaving a
 * session or switching devices so stale responses cannot bleed into the next
 * context or accumulate unbounded memory.
 */
export function releaseSessionQueries(
  queryClient: QueryClient,
  sessionId: string,
  roots: readonly string[],
): void {
  if (!sessionId || sessionId === "demo-fixture" || roots.length === 0) {
    return;
  }
  const rootSet = new Set(roots);
  const predicate = (query: { queryKey: readonly unknown[] }) =>
    query.queryKey.length > 0 &&
    rootSet.has(String(query.queryKey[0])) &&
    query.queryKey.includes(sessionId);
  void queryClient.cancelQueries({ predicate });
  queryClient.removeQueries({ predicate });
}

/** Removes every cached query scoped to a deleted session id. */
export function purgeSessionQueries(queryClient: QueryClient, sessionId: string): void {
  if (!sessionId) {
    return;
  }
  const predicate = (query: { queryKey: readonly unknown[] }) => query.queryKey.includes(sessionId);
  void queryClient.cancelQueries({ predicate });
  queryClient.removeQueries({ predicate });
}
