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
