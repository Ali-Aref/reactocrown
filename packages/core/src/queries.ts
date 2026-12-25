import {
  MAX_QUERY_ERROR_CHARS,
  MAX_QUERY_FAILURE_COUNT,
  MAX_QUERY_KEY_ITEMS,
  MAX_QUERY_KEY_STRING_CHARS,
  MAX_QUERY_OBSERVERS,
  MAX_QUERY_VALUE_ITEMS,
  MAX_QUERY_VALUE_STRING_CHARS,
  MAX_SAFE_INTEGER,
  QUERY_ACTIONS,
  QUERY_FETCH_STATUSES,
  QUERY_MUTATION_STATUSES,
  QUERY_NETWORK_MODES,
  QUERY_REMOVED_KINDS,
  QUERY_STATUSES,
  utf8ByteLength,
  type JsonValue,
  type MutationDetail,
  type MutationMetadataPayload,
  type QueryAction,
  type QueryConfigSummary,
  type QueryDetail,
  type QueryFetchStatus,
  type QueryIntegrationPayload,
  type QueryMetadataPayload,
  type QueryMutationStatus,
  type QueryNetworkMode,
  type QueryRemovedKind,
  type QueryRemovedPayload,
  type QueryStatus,
} from "@reactocrown/protocol";
import { REDACTED, createRedactor, type Redactor } from "./redaction";
import { safeSerialize } from "./serialize";
import type { RedactionConfig } from "./types";

const TRUNCATION_MARKER = "…[truncated]";
const TRUNCATION_MARKER_CHARS = Array.from(TRUNCATION_MARKER).length;
const QUERY_ID_PATTERN = /^[A-Za-z0-9._:-]{1,64}$/;
const MAX_QUERY_KEY_BYTES = 4096;
const MAX_QUERY_ERROR_BYTES = 4096;
export const MAX_QUERY_RESPONSE_VALUE_BYTES = 48 * 1024;
const REDACTED_TEXT = REDACTED;

export interface QueryBoundsConfig {
  /** Maximum serialized bytes captured per cached value/error (default 32 KiB). */
  maxValueBytes?: number;
  /** Default redaction rules applied to keys, values, errors and variables. */
  redaction?: RedactionConfig;
}

export function buildQueryRedactor(config?: QueryBoundsConfig, pairingToken?: string): Redactor {
  const secrets = [
    ...(config?.redaction?.secrets ?? []),
    ...(pairingToken ? [pairingToken] : []),
  ].filter((secret) => typeof secret === "string" && secret.length > 0);
  return createRedactor({
    fields: config?.redaction?.fields,
    headers: config?.redaction?.headers,
    queryParams: config?.redaction?.queryParams,
    secrets,
    builtInDefaults: config?.redaction?.builtInDefaults === true,
  });
}

function boundedChars(value: string, maxChars: number): string {
  const limit = Math.max(1, Math.floor(maxChars));
  const chars = Array.from(value);
  if (chars.length <= limit) {
    return value;
  }
  if (TRUNCATION_MARKER_CHARS >= limit) {
    return TRUNCATION_MARKER.slice(0, limit);
  }
  return [
    ...chars.slice(0, limit - TRUNCATION_MARKER_CHARS),
    ...Array.from(TRUNCATION_MARKER),
  ].join("");
}

function sanitizeSingleLine(value: string, redactor: Redactor, maxChars: number): string {
  const cleaned = Array.from(redactor.redactString(value), (char) => {
    const code = char.charCodeAt(0);
    return code <= 0x1f || code === 0x7f ? " " : char;
  }).join("");
  return boundedChars(cleaned, maxChars);
}

function safeInteger(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.floor(value)));
}

function boundedTimestamp(value: unknown, fallback = 0): number {
  return safeInteger(value, fallback, 0, MAX_SAFE_INTEGER);
}

function isQueryStatus(value: unknown): value is QueryStatus {
  return typeof value === "string" && (QUERY_STATUSES as readonly string[]).includes(value);
}

function isQueryFetchStatus(value: unknown): value is QueryFetchStatus {
  return typeof value === "string" && (QUERY_FETCH_STATUSES as readonly string[]).includes(value);
}

function isQueryMutationStatus(value: unknown): value is QueryMutationStatus {
  return (
    typeof value === "string" && (QUERY_MUTATION_STATUSES as readonly string[]).includes(value)
  );
}

function isQueryAction(value: unknown): value is QueryAction {
  return typeof value === "string" && (QUERY_ACTIONS as readonly string[]).includes(value);
}

function isQueryRemovedKind(value: unknown): value is QueryRemovedKind {
  return typeof value === "string" && (QUERY_REMOVED_KINDS as readonly string[]).includes(value);
}

function isQueryNetworkMode(value: unknown): value is QueryNetworkMode {
  return typeof value === "string" && (QUERY_NETWORK_MODES as readonly string[]).includes(value);
}

function hasTruncationMarker(text: string): boolean {
  return (
    text.includes("[Object truncated") ||
    text.includes(TRUNCATION_MARKER) ||
    text.includes("[MaxDepth]") ||
    /\[\+\d+ (items|keys|entries)\]/.test(text)
  );
}

interface CapturedValue {
  value: JsonValue;
  truncated: boolean;
  bytes: number;
}

function sanitizeQueryValue(
  raw: unknown,
  redactor: Redactor,
  maxBytes: number,
  maxStringChars: number,
  maxItems: number,
): CapturedValue {
  const limit = Math.max(128, Math.min(Number.MAX_SAFE_INTEGER, Math.floor(maxBytes)));
  const safe = safeSerialize(raw, {
    redactor,
    maxDepth: 7,
    maxStringChars: Math.max(16, maxStringChars - TRUNCATION_MARKER_CHARS),
    maxArrayItems: Math.max(1, maxItems - 1),
    maxObjectKeys: Math.max(1, maxItems - 1),
    maxBytes: limit,
  });
  const serialized = JSON.stringify(safe) ?? "null";
  if (utf8ByteLength(serialized) > limit) {
    const marker = `[Query value truncated: exceeded ${limit} bytes]`;
    return {
      value: marker,
      truncated: true,
      bytes: utf8ByteLength(JSON.stringify(marker)),
    };
  }
  return {
    value: safe,
    truncated: hasTruncationMarker(serialized),
    bytes: utf8ByteLength(serialized),
  };
}

export function sanitizeQueryKeyValue(raw: unknown, redactor: Redactor): JsonValue {
  const safe = safeSerialize(raw, {
    redactor,
    maxDepth: 7,
    maxStringChars: Math.max(16, MAX_QUERY_KEY_STRING_CHARS - TRUNCATION_MARKER_CHARS),
    maxArrayItems: Math.max(1, MAX_QUERY_KEY_ITEMS - 1),
    maxObjectKeys: Math.max(1, MAX_QUERY_KEY_ITEMS - 1),
    maxBytes: MAX_QUERY_KEY_BYTES,
  });
  const serialized = JSON.stringify(safe) ?? "null";
  if (utf8ByteLength(serialized) > MAX_QUERY_KEY_BYTES) {
    return `[Query key truncated: exceeded ${MAX_QUERY_KEY_BYTES} bytes]`;
  }
  return safe;
}

export function sanitizeQueryIntegrationPayload(
  input: QueryIntegrationPayload,
  _redactor: Redactor,
): QueryIntegrationPayload | null {
  if (!input || typeof input !== "object" || !Array.isArray(input.actions)) {
    return null;
  }
  const actions: QueryAction[] = [];
  for (const action of input.actions) {
    if (isQueryAction(action) && !actions.includes(action) && actions.length < 4) {
      actions.push(action);
    }
  }
  return {
    actions,
    queriesTruncated: Boolean(input.queriesTruncated),
    mutationsTruncated: Boolean(input.mutationsTruncated),
  };
}

export function sanitizeQueryMetadataPayload(
  input: QueryMetadataPayload,
  redactor: Redactor,
): QueryMetadataPayload | null {
  if (!input || typeof input !== "object" || typeof input.queryId !== "string") {
    return null;
  }
  if (!QUERY_ID_PATTERN.test(input.queryId)) {
    return null;
  }
  if (!isQueryStatus(input.status) || !isQueryFetchStatus(input.fetchStatus)) {
    return null;
  }
  return {
    queryId: input.queryId,
    queryKey: sanitizeQueryKeyValue(input.queryKey, redactor),
    status: input.status,
    fetchStatus: input.fetchStatus,
    stale: Boolean(input.stale),
    invalidated: Boolean(input.invalidated),
    active: Boolean(input.active),
    observerCount: safeInteger(input.observerCount, 0, 0, MAX_QUERY_OBSERVERS),
    dataUpdatedAt: boundedTimestamp(input.dataUpdatedAt),
    errorUpdatedAt: boundedTimestamp(input.errorUpdatedAt),
    fetchFailureCount: safeInteger(input.fetchFailureCount, 0, 0, MAX_QUERY_FAILURE_COUNT),
    hasData: Boolean(input.hasData),
    hasError: Boolean(input.hasError),
  };
}

export function sanitizeMutationMetadataPayload(
  input: MutationMetadataPayload,
  redactor: Redactor,
): MutationMetadataPayload | null {
  if (!input || typeof input !== "object" || typeof input.mutationId !== "string") {
    return null;
  }
  if (!QUERY_ID_PATTERN.test(input.mutationId)) {
    return null;
  }
  if (!isQueryMutationStatus(input.status)) {
    return null;
  }
  const payload: MutationMetadataPayload = {
    mutationId: input.mutationId,
    status: input.status,
    paused: Boolean(input.paused),
    submittedAt: boundedTimestamp(input.submittedAt),
    failureCount: safeInteger(input.failureCount, 0, 0, MAX_QUERY_FAILURE_COUNT),
    hasVariables: Boolean(input.hasVariables),
    hasData: Boolean(input.hasData),
    hasError: Boolean(input.hasError),
  };
  if (input.mutationKey !== undefined) {
    payload.mutationKey = sanitizeQueryKeyValue(input.mutationKey, redactor);
  }
  return payload;
}

export function sanitizeQueryRemovedPayload(
  input: QueryRemovedPayload,
): QueryRemovedPayload | null {
  if (
    !input ||
    typeof input !== "object" ||
    !isQueryRemovedKind(input.kind) ||
    typeof input.targetId !== "string" ||
    !QUERY_ID_PATTERN.test(input.targetId)
  ) {
    return null;
  }
  return { kind: input.kind, targetId: input.targetId };
}

function sanitizeQueryConfig(input: unknown): QueryConfigSummary {
  if (!input || typeof input !== "object") {
    return {};
  }
  const raw = input as Record<string, unknown>;
  const config: QueryConfigSummary = {};
  if (typeof raw.staleTimeMs === "number" && Number.isFinite(raw.staleTimeMs)) {
    config.staleTimeMs = safeInteger(raw.staleTimeMs, 0, 0, MAX_SAFE_INTEGER);
  }
  if (typeof raw.gcTimeMs === "number" && Number.isFinite(raw.gcTimeMs)) {
    config.gcTimeMs = safeInteger(raw.gcTimeMs, 0, 0, MAX_SAFE_INTEGER);
  }
  if (typeof raw.retry === "number" && Number.isFinite(raw.retry)) {
    config.retry = safeInteger(raw.retry, 0, 0, 100);
  }
  if (typeof raw.refetchOnWindowFocus === "boolean") {
    config.refetchOnWindowFocus = raw.refetchOnWindowFocus;
  }
  if (isQueryNetworkMode(raw.networkMode)) {
    config.networkMode = raw.networkMode;
  }
  return config;
}

function captureQueryErrorOrData(
  raw: unknown,
  redactor: Redactor,
  maxBytes: number,
): CapturedValue {
  return sanitizeQueryValue(
    raw,
    redactor,
    maxBytes,
    MAX_QUERY_VALUE_STRING_CHARS,
    MAX_QUERY_VALUE_ITEMS,
  );
}

export function sanitizeQueryDetailPayload(
  input: QueryDetail,
  redactor: Redactor,
  maxValueBytes = MAX_QUERY_RESPONSE_VALUE_BYTES,
): QueryDetail | null {
  const metadata = sanitizeQueryMetadataPayload(input, redactor);
  if (!metadata) {
    return null;
  }
  const dataPresent = Boolean(input.hasData);
  const errorPresent = Boolean(input.hasError);
  const data = dataPresent
    ? captureQueryErrorOrData(input.data, redactor, maxValueBytes)
    : { value: null as JsonValue, truncated: false, bytes: 0 };
  const error = errorPresent
    ? captureQueryErrorOrData(input.error, redactor, MAX_QUERY_ERROR_BYTES)
    : { value: null as JsonValue, truncated: false, bytes: 0 };
  const capturedAt = boundedTimestamp(input.capturedAtMs, Date.now());
  return {
    ...metadata,
    hasData: dataPresent,
    data: data.value,
    dataTruncated: data.truncated,
    dataBytes: data.bytes,
    hasError: errorPresent,
    error: error.value,
    errorTruncated: error.truncated,
    config: sanitizeQueryConfig(input.config),
    capturedAtMs: capturedAt > 0 ? capturedAt : Date.now(),
  };
}

export function sanitizeMutationDetailPayload(
  input: MutationDetail,
  redactor: Redactor,
  maxValueBytes = MAX_QUERY_RESPONSE_VALUE_BYTES,
): MutationDetail | null {
  const metadata = sanitizeMutationMetadataPayload(input, redactor);
  if (!metadata) {
    return null;
  }
  const variablesPresent = Boolean(input.hasVariables);
  const dataPresent = Boolean(input.hasData);
  const errorPresent = Boolean(input.hasError);
  const variables = variablesPresent
    ? captureQueryErrorOrData(input.variables, redactor, maxValueBytes)
    : { value: null as JsonValue, truncated: false, bytes: 0 };
  const data = dataPresent
    ? captureQueryErrorOrData(input.data, redactor, maxValueBytes)
    : { value: null as JsonValue, truncated: false, bytes: 0 };
  const error = errorPresent
    ? captureQueryErrorOrData(input.error, redactor, MAX_QUERY_ERROR_BYTES)
    : { value: null as JsonValue, truncated: false, bytes: 0 };
  const capturedAt = boundedTimestamp(input.capturedAtMs, Date.now());
  return {
    ...metadata,
    hasVariables: variablesPresent,
    variables: variables.value,
    variablesTruncated: variables.truncated,
    variablesBytes: variables.bytes,
    hasData: dataPresent,
    data: data.value,
    dataTruncated: data.truncated,
    dataBytes: data.bytes,
    hasError: errorPresent,
    error: error.value,
    errorTruncated: error.truncated,
    capturedAtMs: capturedAt > 0 ? capturedAt : Date.now(),
  };
}

export function buildQueryErrorMessage(
  error: unknown,
  fallback: string,
  redactor: Redactor,
): string {
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const cleaned = sanitizeSingleLine(raw.trim(), redactor, MAX_QUERY_ERROR_CHARS);
  return cleaned.length > 0 ? cleaned : fallback;
}

export { REDACTED_TEXT as QUERY_REDACTED_TEXT };
