import { invoke } from "@tauri-apps/api/core";
import type {
  MutationDetailRecord,
  MutationSummary,
  QueryActionResult,
  QueryCacheAction,
  QueryDetailRecord,
  QueryIntegrationSummary,
  QuerySummary,
} from "@/features/queries/query-types";

/**
 * Typed adapter over local TanStack Query inspector commands. No raw SQL,
 * arbitrary filesystem path or untrusted code crosses the webview boundary.
 */
export async function fetchQueryIntegration(
  sessionId: string,
): Promise<QueryIntegrationSummary | null> {
  return invoke<QueryIntegrationSummary | null>("get_query_integration", { sessionId });
}

export async function fetchQueries(sessionId: string): Promise<QuerySummary[]> {
  return invoke<QuerySummary[]>("list_queries", { sessionId });
}

export async function fetchMutations(sessionId: string): Promise<MutationSummary[]> {
  return invoke<MutationSummary[]>("list_mutations", { sessionId });
}

export async function fetchStoredQueryDetail(
  sessionId: string,
  queryId: string,
): Promise<QueryDetailRecord | null> {
  return invoke<QueryDetailRecord | null>("get_query_detail", { sessionId, queryId });
}

export async function fetchStoredMutationDetail(
  sessionId: string,
  mutationId: string,
): Promise<MutationDetailRecord | null> {
  return invoke<MutationDetailRecord | null>("get_mutation_detail", { sessionId, mutationId });
}

export async function fetchLiveQueryDetail(
  sessionId: string,
  queryId: string,
): Promise<QueryDetailRecord> {
  return invoke<QueryDetailRecord>("fetch_query_detail", { sessionId, queryId });
}

export async function fetchLiveMutationDetail(
  sessionId: string,
  mutationId: string,
): Promise<MutationDetailRecord> {
  return invoke<MutationDetailRecord>("fetch_mutation_detail", { sessionId, mutationId });
}

export async function requestQueryResync(sessionId: string): Promise<void> {
  return invoke<void>("request_query_resync", { sessionId });
}

export async function performQueryAction(params: {
  sessionId: string;
  queryId: string;
  action: QueryCacheAction;
}): Promise<QueryActionResult> {
  return invoke<QueryActionResult>("perform_query_action", {
    sessionId: params.sessionId,
    queryId: params.queryId,
    action: params.action,
  });
}
