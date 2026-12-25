import {
  buildQueryErrorMessage,
  buildQueryRedactor,
  sanitizeMutationDetailPayload,
  sanitizeMutationMetadataPayload,
  sanitizeQueryDetailPayload,
  sanitizeQueryIntegrationPayload,
  sanitizeQueryKeyValue,
  sanitizeQueryMetadataPayload,
  type ExtensionActionOutcome,
  type ExtensionActionRequest,
  type ExtensionContext,
  type ExtensionRedactionPolicy,
  type QueryBoundsConfig,
  type ReactoCrownExtension,
  type RedactionConfig,
} from "@reactocrown/core";
import {
  MAX_QUERY_FAILURE_COUNT,
  MAX_QUERY_OBSERVERS,
  MAX_SAFE_INTEGER,
  QUERY_ACTIONS,
  QUERY_FETCH_STATUSES,
  QUERY_MUTATION_STATUSES,
  QUERY_STATUSES,
  type MutationDetail,
  type MutationMetadataPayload,
  type QueryAction,
  type QueryConfigSummary,
  type QueryDetail,
  type QueryFetchStatus,
  type QueryMetadataPayload,
  type QueryMutationStatus,
  type QueryStatus,
} from "@reactocrown/protocol";
import type { Mutation, Query, QueryClient } from "@tanstack/react-query";

const EXTENSION_NAME_MAX_CHARS = 64;
const MAX_TRACKED_QUERIES_DEFAULT = 100;
const MAX_TRACKED_QUERIES_FLOOR = 1;
const MAX_TRACKED_QUERIES_CEILING = 200;
const MAX_TRACKED_MUTATIONS_DEFAULT = 50;
const MAX_TRACKED_MUTATIONS_FLOOR = 1;
const MAX_TRACKED_MUTATIONS_CEILING = 100;
const MAX_VALUE_BYTES_FLOOR = 1024;
const MAX_VALUE_BYTES_CEILING = 48 * 1024;
const DEFAULT_MAX_VALUE_BYTES = 32 * 1024;
const QUERY_ID_PATTERN = /^[A-Za-z0-9._:-]{1,64}$/;

export type QueryCacheAction = QueryAction;

export interface QueryActionPermissions {
  /** Actions are disabled unless this is explicitly true. */
  enabled?: boolean;
  /** Actions the developer explicitly allows the inspector to invoke. */
  allowed?: QueryCacheAction[];
}

export interface ReactQueryExtensionConfig extends QueryBoundsConfig {
  /** Defaults to "react-query". Must be unique per client. */
  name?: string;
  /** The application's registered TanStack QueryClient. */
  client: QueryClient;
  /** Cache actions are disabled by default; allowed list is required when enabled. */
  actions?: QueryActionPermissions;
  /** Maximum tracked query metadata rows (default 100, ceiling 200). */
  maxQueries?: number;
  /** Maximum tracked mutation metadata rows (default 50, ceiling 100). */
  maxMutations?: number;
  /** Maximum serialized bytes per cached value/error (default 32 KiB, ceiling 48 KiB). */
  maxValueBytes?: number;
}

interface ResolvedConfig {
  name: string;
  client: QueryClient;
  actionsEnabled: boolean;
  allowedActions: QueryCacheAction[];
  maxQueries: number;
  maxMutations: number;
  maxValueBytes: number;
  redaction?: RedactionConfig;
}

type QueryCacheEvent = {
  type: string;
  query: Query;
};

type MutationCacheEvent = {
  type: string;
  mutation: Mutation;
};

function hasControlCharacter(value: string): boolean {
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function clampInteger(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(value)));
}

function isQueryAction(value: unknown): value is QueryCacheAction {
  return typeof value === "string" && (QUERY_ACTIONS as readonly string[]).includes(value);
}

function hash128(value: string): string {
  const seeds = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35];
  let result = "";
  for (const seed of seeds) {
    let hash = seed >>> 0;
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    hash ^= hash >>> 16;
    hash = Math.imul(hash, 0x85ebca6b) >>> 0;
    hash ^= hash >>> 13;
    hash = Math.imul(hash, 0xc2b2ae35) >>> 0;
    hash ^= hash >>> 16;
    result += (hash >>> 0).toString(16).padStart(8, "0");
  }
  return result;
}

function queryWireId(queryHash: string): string {
  return `q_${hash128(queryHash)}`;
}

function mutationWireId(mutation: Mutation): string {
  let keyText = "";
  try {
    keyText = JSON.stringify(mutation.options.mutationKey ?? null) ?? "null";
  } catch {
    keyText = "[unserializable]";
  }
  return `m_${hash128(`mutation:${String(mutation.mutationId)}:${keyText}`)}`;
}

function safeNonNegativeInteger(value: unknown, max = MAX_SAFE_INTEGER): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 0;
  }
  return Math.min(max, Math.max(0, Math.floor(value)));
}

function normalizeQueryStatus(value: unknown): QueryStatus {
  return typeof value === "string" && (QUERY_STATUSES as readonly string[]).includes(value)
    ? (value as QueryStatus)
    : "pending";
}

function normalizeFetchStatus(value: unknown): QueryFetchStatus {
  return typeof value === "string" && (QUERY_FETCH_STATUSES as readonly string[]).includes(value)
    ? (value as QueryFetchStatus)
    : "idle";
}

function normalizeMutationStatus(value: unknown): QueryMutationStatus {
  return typeof value === "string" && (QUERY_MUTATION_STATUSES as readonly string[]).includes(value)
    ? (value as QueryMutationStatus)
    : "idle";
}

function validateConfig(config: ReactQueryExtensionConfig): ResolvedConfig {
  const name =
    typeof config.name === "string" && config.name.trim().length > 0
      ? config.name.trim()
      : "react-query";
  if (name.length > EXTENSION_NAME_MAX_CHARS || hasControlCharacter(name)) {
    throw new Error("A TanStack Query extension name must be 1–64 printable characters.");
  }
  if (
    !config.client ||
    typeof config.client.getQueryCache !== "function" ||
    typeof config.client.getMutationCache !== "function"
  ) {
    throw new Error("A TanStack Query extension requires a registered QueryClient.");
  }
  const rawAllowed = config.actions?.allowed;
  const allowed: QueryCacheAction[] = [];
  if (rawAllowed !== undefined) {
    if (!Array.isArray(rawAllowed)) {
      throw new Error("TanStack Query action permissions must be an array.");
    }
    for (const candidate of rawAllowed) {
      if (!isQueryAction(candidate)) {
        throw new Error("TanStack Query action permissions contain an unknown action.");
      }
      if (!allowed.includes(candidate)) {
        allowed.push(candidate);
      }
    }
  }
  const actionsEnabled = config.actions?.enabled === true;
  if (actionsEnabled && allowed.length === 0) {
    throw new Error("TanStack Query actions are enabled without an allowed action list.");
  }
  return {
    name,
    client: config.client,
    actionsEnabled,
    allowedActions: actionsEnabled ? allowed : [],
    maxQueries: clampInteger(
      config.maxQueries,
      MAX_TRACKED_QUERIES_DEFAULT,
      MAX_TRACKED_QUERIES_FLOOR,
      MAX_TRACKED_QUERIES_CEILING,
    ),
    maxMutations: clampInteger(
      config.maxMutations,
      MAX_TRACKED_MUTATIONS_DEFAULT,
      MAX_TRACKED_MUTATIONS_FLOOR,
      MAX_TRACKED_MUTATIONS_CEILING,
    ),
    maxValueBytes: clampInteger(
      config.maxValueBytes,
      DEFAULT_MAX_VALUE_BYTES,
      MAX_VALUE_BYTES_FLOOR,
      MAX_VALUE_BYTES_CEILING,
    ),
    redaction: config.redaction,
  };
}

function extractQueryConfig(query: Query): QueryConfigSummary {
  const options = (query.options ?? {}) as Record<string, unknown>;
  const config: QueryConfigSummary = {};
  if (
    typeof options.staleTime === "number" &&
    Number.isFinite(options.staleTime) &&
    options.staleTime >= 0
  ) {
    config.staleTimeMs = Math.min(MAX_SAFE_INTEGER, Math.floor(options.staleTime));
  }
  if (
    typeof options.gcTime === "number" &&
    Number.isFinite(options.gcTime) &&
    options.gcTime >= 0
  ) {
    config.gcTimeMs = Math.min(MAX_SAFE_INTEGER, Math.floor(options.gcTime));
  }
  if (typeof options.retry === "number" && Number.isFinite(options.retry)) {
    config.retry = Math.min(100, Math.max(0, Math.floor(options.retry)));
  } else if (options.retry === false) {
    config.retry = 0;
  }
  if (typeof options.refetchOnWindowFocus === "boolean") {
    config.refetchOnWindowFocus = options.refetchOnWindowFocus;
  }
  if (
    options.networkMode === "online" ||
    options.networkMode === "always" ||
    options.networkMode === "offlineFirst"
  ) {
    config.networkMode = options.networkMode;
  }
  return config;
}

/**
 * Creates the first-party TanStack Query inspector extension. Register it with
 * `client.use(createReactQueryExtension({ client: queryClient }))`.
 *
 * Only bounded metadata is published continuously; cached data, errors and
 * mutation variables are captured lazily when requested and actions stay off
 * unless explicitly allowlisted.
 */
export function createReactQueryExtension(config: ReactQueryExtensionConfig): ReactoCrownExtension {
  const resolved = validateConfig(config);
  const redactor = buildQueryRedactor({
    redaction: resolved.redaction,
  });
  const applyRedactionPolicy = (policy: ExtensionRedactionPolicy): void => {
    redactor.configure({
      fields: [...(resolved.redaction?.fields ?? []), ...policy.fields],
      headers: [...(resolved.redaction?.headers ?? []), ...policy.headers],
      queryParams: [...(resolved.redaction?.queryParams ?? []), ...policy.queryParams],
      secrets: resolved.redaction?.secrets,
      builtInDefaults: resolved.redaction?.builtInDefaults === true || policy.builtInDefaults,
    });
  };
  let unsubscribeRedaction: (() => void) | null = null;
  const queryCache = resolved.client.getQueryCache();
  const mutationCache = resolved.client.getMutationCache();

  let disposed = false;
  let contextRef: ExtensionContext | null = null;
  let scheduled = false;
  let lastSessionId: string | null = null;
  let lastIntegrationFingerprint = "";
  const trackedQueries = new Map<string, string>(); // wireId -> queryHash
  const queryWireHashes = new Map<string, string>(); // wireId -> queryHash
  const queryFingerprints = new Map<string, string>();
  const trackedMutations = new Map<string, string>(); // wireId -> mutation key fingerprint
  const mutationFingerprints = new Map<string, string>();
  const dirtyQueries = new Set<string>();
  const dirtyMutations = new Set<string>();
  const unsubscribers: Array<() => void> = [];

  function hasError(query: Query): boolean {
    return query.state.error !== null && query.state.error !== undefined;
  }

  function queryMetadata(query: Query): QueryMetadataPayload | null {
    const wireId = queryWireId(query.queryHash);
    queryWireHashes.set(wireId, query.queryHash);
    const raw: QueryMetadataPayload = {
      queryId: wireId,
      queryKey: sanitizeQueryKeyValue(query.queryKey, redactor),
      status: normalizeQueryStatus(query.state.status),
      fetchStatus: normalizeFetchStatus(query.state.fetchStatus),
      stale: query.isStale(),
      invalidated: Boolean(query.state.isInvalidated),
      active: query.isActive(),
      observerCount: Math.min(
        MAX_QUERY_OBSERVERS,
        safeNonNegativeInteger(query.getObserversCount(), MAX_QUERY_OBSERVERS),
      ),
      dataUpdatedAt: safeNonNegativeInteger(query.state.dataUpdatedAt),
      errorUpdatedAt: safeNonNegativeInteger(query.state.errorUpdatedAt),
      fetchFailureCount: safeNonNegativeInteger(
        query.state.fetchFailureCount,
        MAX_QUERY_FAILURE_COUNT,
      ),
      hasData: query.state.data !== undefined,
      hasError: hasError(query),
    };
    return sanitizeQueryMetadataPayload(raw, redactor);
  }

  function mutationMetadata(mutation: Mutation): MutationMetadataPayload | null {
    const wireId = mutationWireId(mutation);
    const raw: MutationMetadataPayload = {
      mutationId: wireId,
      status: normalizeMutationStatus(mutation.state.status),
      paused: Boolean(mutation.state.isPaused),
      submittedAt: safeNonNegativeInteger(mutation.state.submittedAt),
      failureCount: safeNonNegativeInteger(mutation.state.failureCount, MAX_QUERY_FAILURE_COUNT),
      hasVariables: mutation.state.variables !== undefined,
      hasData: mutation.state.data !== undefined,
      hasError: mutation.state.error !== null && mutation.state.error !== undefined,
    };
    if (mutation.options.mutationKey !== undefined) {
      raw.mutationKey = sanitizeQueryKeyValue(mutation.options.mutationKey, redactor);
    }
    return sanitizeMutationMetadataPayload(raw, redactor);
  }

  function buildQueryDetail(query: Query, wireId: string): QueryDetail | null {
    const metadata = queryMetadata(query);
    if (!metadata || metadata.queryId !== wireId) {
      return null;
    }
    const raw = {
      ...metadata,
      data: query.state.data === undefined ? null : query.state.data,
      dataTruncated: false,
      dataBytes: 0,
      error: hasError(query) ? query.state.error : null,
      errorTruncated: false,
      config: extractQueryConfig(query),
      capturedAtMs: Math.max(1, Date.now()),
    } as unknown as QueryDetail;
    return sanitizeQueryDetailPayload(raw, redactor, resolved.maxValueBytes);
  }

  function buildMutationDetail(mutation: Mutation, wireId: string): MutationDetail | null {
    const metadata = mutationMetadata(mutation);
    if (!metadata || metadata.mutationId !== wireId) {
      return null;
    }
    const raw = {
      ...metadata,
      variables: mutation.state.variables === undefined ? null : mutation.state.variables,
      variablesTruncated: false,
      variablesBytes: 0,
      data: mutation.state.data === undefined ? null : mutation.state.data,
      dataTruncated: false,
      dataBytes: 0,
      error: mutation.state.error ?? null,
      errorTruncated: false,
      capturedAtMs: Math.max(1, Date.now()),
    } as unknown as MutationDetail;
    return sanitizeMutationDetailPayload(raw, redactor, resolved.maxValueBytes);
  }

  function publishIntegration(context: ExtensionContext, force: boolean): void {
    const payload = sanitizeQueryIntegrationPayload(
      {
        actions: resolved.allowedActions,
        queriesTruncated: queryCache.getAll().length > resolved.maxQueries,
        mutationsTruncated: mutationCache.getAll().length > resolved.maxMutations,
      },
      redactor,
    );
    if (!payload) {
      return;
    }
    const fingerprint = JSON.stringify(payload);
    if (!force && fingerprint === lastIntegrationFingerprint) {
      return;
    }
    lastIntegrationFingerprint = fingerprint;
    context.publish({ type: "query.integration", payload });
  }

  function publishQueryMetadata(query: Query, context: ExtensionContext, force: boolean): void {
    const payload = queryMetadata(query);
    if (!payload) {
      return;
    }
    const wireId = payload.queryId;
    const fingerprint = JSON.stringify(payload);
    if (!force && queryFingerprints.get(wireId) === fingerprint) {
      return;
    }
    const result = context.publish({ type: "query.query", payload });
    if (result !== null) {
      queryFingerprints.set(wireId, fingerprint);
    }
  }

  function publishMutationMetadata(
    mutation: Mutation,
    context: ExtensionContext,
    force: boolean,
  ): void {
    const payload = mutationMetadata(mutation);
    if (!payload) {
      return;
    }
    const wireId = payload.mutationId;
    const fingerprint = JSON.stringify(payload);
    if (!force && mutationFingerprints.get(wireId) === fingerprint) {
      return;
    }
    const result = context.publish({ type: "query.mutation", payload });
    if (result !== null) {
      mutationFingerprints.set(wireId, fingerprint);
    }
  }

  function publishRemoved(
    kind: "query" | "mutation",
    targetId: string,
    context: ExtensionContext,
  ): void {
    context.publish({ type: "query.removed", payload: { kind, targetId } });
  }

  function selectQueries(): Map<string, Query> {
    const all = queryCache.getAll();
    const sorted = [...all].sort((left, right) => {
      const activeDelta = Number(right.isActive()) - Number(left.isActive());
      if (activeDelta !== 0) {
        return activeDelta;
      }
      const leftUpdated = Math.max(left.state.dataUpdatedAt, left.state.errorUpdatedAt);
      const rightUpdated = Math.max(right.state.dataUpdatedAt, right.state.errorUpdatedAt);
      if (rightUpdated !== leftUpdated) {
        return rightUpdated - leftUpdated;
      }
      return left.queryHash.localeCompare(right.queryHash);
    });
    const selected = new Map<string, Query>();
    for (const query of sorted) {
      if (selected.size >= resolved.maxQueries) {
        break;
      }
      selected.set(queryWireId(query.queryHash), query);
    }
    return selected;
  }

  function selectMutations(): Map<string, Mutation> {
    const all = [...mutationCache.getAll()];
    all.sort((left, right) => {
      const submittedDelta = right.state.submittedAt - left.state.submittedAt;
      if (submittedDelta !== 0) {
        return submittedDelta;
      }
      return String(right.mutationId).localeCompare(String(left.mutationId));
    });
    const selected = new Map<string, Mutation>();
    for (const mutation of all) {
      if (selected.size >= resolved.maxMutations) {
        break;
      }
      const wireId = mutationWireId(mutation);
      if (!selected.has(wireId)) {
        selected.set(wireId, mutation);
      }
    }
    return selected;
  }

  function reconcileSelection(context: ExtensionContext | null, force: boolean): void {
    if (disposed || !context) {
      return;
    }
    const selectedQueries = selectQueries();
    for (const wireId of Array.from(trackedQueries.keys())) {
      if (!selectedQueries.has(wireId)) {
        publishRemoved("query", wireId, context);
        trackedQueries.delete(wireId);
        queryWireHashes.delete(wireId);
        queryFingerprints.delete(wireId);
        dirtyQueries.delete(wireId);
      }
    }
    for (const [wireId, query] of selectedQueries) {
      const isNew = !trackedQueries.has(wireId);
      trackedQueries.set(wireId, query.queryHash);
      queryWireHashes.set(wireId, query.queryHash);
      if (isNew || force) {
        publishQueryMetadata(query, context, true);
      }
    }
    const selectedMutations = selectMutations();
    for (const wireId of Array.from(trackedMutations.keys())) {
      if (!selectedMutations.has(wireId)) {
        publishRemoved("mutation", wireId, context);
        trackedMutations.delete(wireId);
        mutationFingerprints.delete(wireId);
        dirtyMutations.delete(wireId);
      }
    }
    for (const [wireId, mutation] of selectedMutations) {
      const isNew = !trackedMutations.has(wireId);
      trackedMutations.set(wireId, wireId);
      if (isNew || force) {
        publishMutationMetadata(mutation, context, true);
      }
    }
    publishIntegration(context, force);
  }

  function publishFullState(context: ExtensionContext): void {
    if (disposed) {
      return;
    }
    const sessionId = context.status().sessionId ?? null;
    const sameSession = lastSessionId !== null && lastSessionId === sessionId;
    lastSessionId = sessionId;
    const selectedQueries = selectQueries();
    const selectedMutations = selectMutations();
    if (sameSession) {
      for (const wireId of trackedQueries.keys()) {
        if (!selectedQueries.has(wireId)) {
          publishRemoved("query", wireId, context);
        }
      }
      for (const wireId of trackedMutations.keys()) {
        if (!selectedMutations.has(wireId)) {
          publishRemoved("mutation", wireId, context);
        }
      }
    }
    trackedQueries.clear();
    trackedMutations.clear();
    queryWireHashes.clear();
    queryFingerprints.clear();
    mutationFingerprints.clear();
    dirtyQueries.clear();
    dirtyMutations.clear();
    publishIntegration(context, true);
    for (const [wireId, query] of selectedQueries) {
      trackedQueries.set(wireId, query.queryHash);
      queryWireHashes.set(wireId, query.queryHash);
      publishQueryMetadata(query, context, true);
    }
    for (const [wireId, mutation] of selectedMutations) {
      trackedMutations.set(wireId, wireId);
      publishMutationMetadata(mutation, context, true);
    }
  }

  function flushDirty(): void {
    if (disposed || !contextRef) {
      return;
    }
    const context = contextRef;
    for (const wireId of Array.from(dirtyQueries)) {
      dirtyQueries.delete(wireId);
      const hash = trackedQueries.get(wireId);
      if (!hash) {
        continue;
      }
      const query = queryCache.get(hash);
      if (!query) {
        continue;
      }
      publishQueryMetadata(query, context, false);
    }
    for (const wireId of Array.from(dirtyMutations)) {
      dirtyMutations.delete(wireId);
      if (!trackedMutations.has(wireId)) {
        continue;
      }
      const mutation = findMutation(wireId);
      if (!mutation) {
        continue;
      }
      publishMutationMetadata(mutation, context, false);
    }
    publishIntegration(context, false);
  }

  function scheduleFlush(): void {
    if (disposed || scheduled) {
      return;
    }
    scheduled = true;
    void Promise.resolve().then(() => {
      scheduled = false;
      flushDirty();
    });
  }

  function markQueryDirty(query: Query): void {
    if (disposed) {
      return;
    }
    const wireId = queryWireId(query.queryHash);
    if (!trackedQueries.has(wireId)) {
      return;
    }
    dirtyQueries.add(wireId);
    scheduleFlush();
  }

  function markMutationDirty(mutation: Mutation): void {
    if (disposed) {
      return;
    }
    const wireId = mutationWireId(mutation);
    if (!trackedMutations.has(wireId)) {
      return;
    }
    dirtyMutations.add(wireId);
    scheduleFlush();
  }

  function handleQueryCacheEvent(event: QueryCacheEvent): void {
    if (disposed) {
      return;
    }
    const context = contextRef;
    if (event.type === "added") {
      reconcileSelection(context, false);
      return;
    }
    if (event.type === "removed") {
      const wireId = queryWireId(event.query.queryHash);
      if (trackedQueries.has(wireId)) {
        if (context) {
          publishRemoved("query", wireId, context);
        }
        trackedQueries.delete(wireId);
        queryWireHashes.delete(wireId);
        queryFingerprints.delete(wireId);
        dirtyQueries.delete(wireId);
      }
      reconcileSelection(context, false);
      return;
    }
    if (event.type === "observerAdded" || event.type === "observerRemoved") {
      const wireId = queryWireId(event.query.queryHash);
      if (!trackedQueries.has(wireId)) {
        // Activity changes may change which bounded rows are tracked.
        reconcileSelection(context, false);
        return;
      }
      markQueryDirty(event.query);
      return;
    }
    if (event.type === "observerOptionsUpdated" || event.type === "observerResultsUpdated") {
      markQueryDirty(event.query);
      return;
    }
    if (event.type === "updated") {
      markQueryDirty(event.query);
    }
  }

  function handleMutationCacheEvent(event: MutationCacheEvent): void {
    if (disposed) {
      return;
    }
    const context = contextRef;
    if (event.type === "added") {
      reconcileSelection(context, false);
      return;
    }
    if (event.type === "removed") {
      const wireId = mutationWireId(event.mutation);
      if (trackedMutations.has(wireId)) {
        if (context) {
          publishRemoved("mutation", wireId, context);
        }
        trackedMutations.delete(wireId);
        mutationFingerprints.delete(wireId);
        dirtyMutations.delete(wireId);
      }
      reconcileSelection(context, false);
      return;
    }
    if (event.type === "updated") {
      markMutationDirty(event.mutation);
    }
  }

  function teardown(): void {
    if (disposed) {
      return;
    }
    disposed = true;
    unsubscribeRedaction?.();
    unsubscribeRedaction = null;
    for (const unsubscribe of unsubscribers.splice(0)) {
      try {
        unsubscribe();
      } catch {
        // Continue releasing remaining cache subscriptions.
      }
    }
    trackedQueries.clear();
    trackedMutations.clear();
    queryWireHashes.clear();
    queryFingerprints.clear();
    mutationFingerprints.clear();
    dirtyQueries.clear();
    dirtyMutations.clear();
    contextRef = null;
  }

  function findQueryByWireId(wireId: string): Query | null {
    const hash = queryWireHashes.get(wireId);
    if (!hash) {
      return null;
    }
    return queryCache.get(hash) ?? null;
  }

  function findMutation(wireId: string): Mutation | null {
    for (const mutation of mutationCache.getAll()) {
      if (mutationWireId(mutation) === wireId) {
        return mutation;
      }
    }
    return null;
  }

  function queryError(error: unknown, fallback: string): ExtensionActionOutcome {
    return { ok: false, error: buildQueryErrorMessage(error, fallback, redactor) };
  }

  async function handleDetail(
    payload: Extract<ExtensionActionRequest, { type: "query.detail" }>["payload"],
  ): Promise<ExtensionActionOutcome> {
    if (disposed) {
      return { ok: false, error: "Query inspection has been disposed." };
    }
    if (!QUERY_ID_PATTERN.test(payload.targetId)) {
      return { ok: false, error: "Query target identifier is invalid." };
    }
    if (payload.target === "query") {
      const query = findQueryByWireId(payload.targetId);
      if (!query) {
        return { ok: false, error: "Query was not found in the cache." };
      }
      const detail = buildQueryDetail(query, payload.targetId);
      if (!detail) {
        return { ok: false, error: "Query detail could not be captured safely." };
      }
      return { ok: true, query: detail };
    }
    const mutation = findMutation(payload.targetId);
    if (!mutation) {
      return { ok: false, error: "Mutation was not found in the cache." };
    }
    const detail = buildMutationDetail(mutation, payload.targetId);
    if (!detail) {
      return { ok: false, error: "Mutation detail could not be captured safely." };
    }
    return { ok: true, mutation: detail };
  }

  async function handleQueryAction(
    payload: Extract<ExtensionActionRequest, { type: "query.action" }>["payload"],
    context: ExtensionContext,
  ): Promise<ExtensionActionOutcome> {
    if (disposed) {
      return { ok: false, error: "Query inspection has been disposed." };
    }
    if (!QUERY_ID_PATTERN.test(payload.queryId) || !isQueryAction(payload.action)) {
      return { ok: false, error: "Query action request is invalid." };
    }
    if (!resolved.actionsEnabled) {
      return { ok: false, error: "Query cache actions are disabled for this client." };
    }
    if (!resolved.allowedActions.includes(payload.action)) {
      return { ok: false, error: "This query cache action is not enabled for this client." };
    }
    const query = findQueryByWireId(payload.queryId);
    if (!query) {
      return { ok: false, error: "Query was not found in the cache." };
    }
    const ensurePublished = () => {
      if (trackedQueries.has(payload.queryId)) {
        publishQueryMetadata(query, context, false);
      }
    };
    try {
      if (payload.action === "invalidate") {
        query.invalidate();
        ensurePublished();
        return { ok: true, changed: true };
      }
      if (payload.action === "reset") {
        query.reset();
        ensurePublished();
        return { ok: true, changed: true };
      }
      if (payload.action === "remove") {
        resolved.client.removeQueries({ queryKey: query.queryKey, exact: true });
        return { ok: true, changed: true };
      }
      await query.fetch();
      ensurePublished();
      return { ok: true, changed: true };
    } catch (error) {
      ensurePublished();
      if (payload.action === "refetch") {
        const message = buildQueryErrorMessage(error, "Query refetch failed.", redactor);
        return {
          ok: false,
          error: buildQueryErrorMessage(
            `Query refetch failed: ${message}`,
            "Query refetch failed.",
            redactor,
          ),
        };
      }
      return queryError(error, "Query cache action failed.");
    }
  }

  async function handleAction(
    action: ExtensionActionRequest,
    context: ExtensionContext,
  ): Promise<ExtensionActionOutcome> {
    if (action.type === "query.resync") {
      if (disposed) {
        return { ok: false, error: "Query inspection has been disposed." };
      }
      publishFullState(context);
      return { ok: true };
    }
    if (action.type === "query.detail") {
      return handleDetail(action.payload);
    }
    if (action.type === "query.action") {
      return handleQueryAction(action.payload, context);
    }
    return { ok: false, error: "Unsupported query action." };
  }

  return {
    name: resolved.name,
    capabilities: ["queries"],
    actions: ["query.resync", "query.detail", "query.action"],
    start(context) {
      if (disposed) {
        return () => undefined;
      }
      contextRef = context;
      if (typeof context.redaction === "function") {
        applyRedactionPolicy(context.redaction());
      }
      unsubscribeRedaction?.();
      unsubscribeRedaction =
        typeof context.onRedactionChange === "function"
          ? context.onRedactionChange(applyRedactionPolicy)
          : null;
      unsubscribers.push(
        queryCache.subscribe((event) => handleQueryCacheEvent(event as QueryCacheEvent)),
      );
      unsubscribers.push(
        mutationCache.subscribe((event) => handleMutationCacheEvent(event as MutationCacheEvent)),
      );
      publishFullState(context);
      return () => {
        teardown();
      };
    },
    stop() {
      teardown();
    },
    onConnect(context) {
      if (disposed) {
        return;
      }
      contextRef = context;
      if (typeof context.redaction === "function") {
        applyRedactionPolicy(context.redaction());
      }
      publishFullState(context);
    },
    handleAction(action, context) {
      contextRef = contextRef ?? context;
      return handleAction(action, contextRef ?? context);
    },
  };
}

export type {
  ExtensionActionOutcome,
  ExtensionActionRequest,
  ExtensionContext,
  ReactoCrownExtension,
  RedactionConfig,
};
