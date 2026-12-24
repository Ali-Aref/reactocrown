import type { JsonValue } from "@reactocrown/protocol";

export type QueryStatus = "pending" | "error" | "success";
export type QueryFetchStatus = "fetching" | "paused" | "idle";
export type QueryMutationStatus = "idle" | "pending" | "success" | "error";
export type QueryCacheAction = "refetch" | "invalidate" | "reset" | "remove";

export interface QueryIntegrationSummary {
  sessionId: string;
  actions: QueryCacheAction[];
  queriesTruncated: boolean;
  mutationsTruncated: boolean;
  capturedQueries: number;
  capturedMutations: number;
  updatedAtMs: number;
}

export interface QuerySummary {
  sessionId: string;
  queryId: string;
  queryKey: JsonValue;
  status: QueryStatus;
  fetchStatus: QueryFetchStatus;
  stale: boolean;
  invalidated: boolean;
  active: boolean;
  observerCount: number;
  dataUpdatedAt: number;
  errorUpdatedAt: number;
  fetchFailureCount: number;
  hasData: boolean;
  hasError: boolean;
  updatedAtMs: number;
  hasDetail: boolean;
  detailCapturedAtMs?: number;
}

export interface MutationSummary {
  sessionId: string;
  mutationId: string;
  mutationKey?: JsonValue;
  status: QueryMutationStatus;
  paused: boolean;
  submittedAt: number;
  failureCount: number;
  hasVariables: boolean;
  hasData: boolean;
  hasError: boolean;
  updatedAtMs: number;
  hasDetail: boolean;
  detailCapturedAtMs?: number;
}

export interface QueryConfigSummary {
  staleTimeMs?: number;
  gcTimeMs?: number;
  retry?: number;
  refetchOnWindowFocus?: boolean;
  networkMode?: "online" | "always" | "offlineFirst";
}

export interface QueryDetailRecord {
  sessionId: string;
  queryId: string;
  queryKey: JsonValue;
  status: QueryStatus;
  fetchStatus: QueryFetchStatus;
  stale: boolean;
  invalidated: boolean;
  active: boolean;
  observerCount: number;
  dataUpdatedAt: number;
  errorUpdatedAt: number;
  fetchFailureCount: number;
  hasData: boolean;
  hasError: boolean;
  data: JsonValue;
  dataTruncated: boolean;
  dataBytes: number;
  error: JsonValue;
  errorTruncated: boolean;
  config: QueryConfigSummary;
  capturedAtMs: number;
  updatedAtMs: number;
}

export interface MutationDetailRecord {
  sessionId: string;
  mutationId: string;
  mutationKey?: JsonValue;
  status: QueryMutationStatus;
  paused: boolean;
  submittedAt: number;
  failureCount: number;
  hasVariables: boolean;
  hasData: boolean;
  hasError: boolean;
  variables: JsonValue;
  variablesTruncated: boolean;
  variablesBytes: number;
  data: JsonValue;
  dataTruncated: boolean;
  dataBytes: number;
  error: JsonValue;
  errorTruncated: boolean;
  capturedAtMs: number;
  updatedAtMs: number;
}

export interface QueryActionResult {
  queryId: string;
  action: QueryCacheAction;
  changed: boolean;
}

export interface QueryInspectorSnapshot {
  integration: QueryIntegrationSummary | null;
  queries: QuerySummary[];
  mutations: MutationSummary[];
}

export type QueryStateTone =
  "fresh" | "stale" | "inactive" | "fetching" | "paused" | "error" | "pending";

export function queryStateKind(query: {
  status: QueryStatus;
  fetchStatus: QueryFetchStatus;
  stale: boolean;
  invalidated: boolean;
  active: boolean;
  hasError: boolean;
}): QueryStateTone {
  if (query.status === "error" || query.hasError) {
    return "error";
  }
  if (query.fetchStatus === "paused") {
    return "paused";
  }
  if (query.fetchStatus === "fetching") {
    return "fetching";
  }
  if (!query.active) {
    return "inactive";
  }
  if (query.invalidated || query.stale) {
    return "stale";
  }
  if (query.status === "success") {
    return "fresh";
  }
  return "pending";
}

export function formatQueryKey(key: JsonValue | undefined): string {
  if (key === undefined) {
    return "(no key)";
  }
  if (typeof key === "string") {
    return key;
  }
  try {
    return JSON.stringify(key) ?? String(key);
  } catch {
    return String(key);
  }
}
