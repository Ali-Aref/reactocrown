import {
  MAX_EVENT_BYTES,
  MAX_ID_CHARS,
  MAX_JSON_DEPTH,
  MAX_NETWORK_BODY_ITEMS,
  utf8ByteLength,
  type HttpMethod,
  type JsonValue,
  type NetworkBody,
  type NetworkBodyOmittedReason,
  type NetworkCancelPayload,
  type NetworkCompletePayload,
  type NetworkFailurePayload,
  type NetworkStartPayload,
  type NetworkTransport,
  type NetworkWebSocketEndPayload,
  type NetworkWebSocketOpenPayload,
  type NetworkWebSocketStartPayload,
} from "@reactocrown/protocol";
import { safeSerialize, truncateChars } from "./serialize";
import type { NetworkCaptureConfig } from "./types";

const HTTP_METHOD_SET = new Set<HttpMethod>([
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
]);

const DEFAULT_MAX_REQUEST_BODY_BYTES = 16 * 1024 * 1024;
const MAX_REQUEST_BODY_BYTES_LIMIT = 16 * 1024 * 1024;
const DEFAULT_MAX_URL_CHARS = 65_536;
const DEFAULT_MAX_HEADERS = 512;
const DEFAULT_MAX_HEADER_VALUE_CHARS = 65_536;
const MAX_ERROR_CHARS = 512;
const MAX_STATUS_TEXT_CHARS = 128;
const MAX_TIMING_MS = 3_600_000;
const STREAMING_BODY_READ_TIMEOUT_MS = 1_500;

export interface ResolvedNetworkCaptureConfig {
  fetch: boolean;
  xhr: boolean;
  websocket: boolean;
  captureRequestBodies: boolean;
  captureResponseBodies: boolean;
  maxRequestBodyBytes: number;
  maxResponseBodyBytes: number;
  maxUrlChars: number;
  maxHeaders: number;
  maxHeaderValueChars: number;
  excludedEndpoints: string[];
}

export interface NetworkCaptureSink {
  nextRequestId(): string;
  emitStart(payload: NetworkStartPayload): void;
  emitComplete(payload: NetworkCompletePayload): void;
  emitFailure(payload: NetworkFailurePayload): void;
  emitCancel(payload: NetworkCancelPayload): void;
}

export interface WebSocketCaptureSink {
  nextConnectionId(): string;
  emitWebSocketStart(payload: NetworkWebSocketStartPayload): void;
  emitWebSocketOpen(payload: NetworkWebSocketOpenPayload): void;
  emitWebSocketEnd(payload: NetworkWebSocketEndPayload): void;
}

interface ActiveListener {
  config: ResolvedNetworkCaptureConfig;
  sink: NetworkCaptureSink;
}

interface CallInfo {
  method: HttpMethod;
  url: string;
  headers: Array<[string, string]>;
  body: unknown;
  hasBody: boolean;
  bodySizeBytes: number | null;
  contentType: string | null;
}

interface PendingListener {
  requestId: string;
  startedAt: number;
}

interface CapturedBodyResult {
  body?: NetworkBody;
  omitted?: NetworkBodyOmittedReason;
}

function clampInteger(
  value: number | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(maximum, Math.max(minimum, Math.round(value)));
}

export function normalizeNetworkCaptureConfig(option: boolean | NetworkCaptureConfig | undefined): {
  enabled: boolean;
  config: ResolvedNetworkCaptureConfig;
} {
  const defaults: ResolvedNetworkCaptureConfig = {
    fetch: true,
    xhr: true,
    websocket: false,
    captureRequestBodies: true,
    captureResponseBodies: true,
    maxRequestBodyBytes: DEFAULT_MAX_REQUEST_BODY_BYTES,
    maxResponseBodyBytes: MAX_EVENT_BYTES,
    maxUrlChars: DEFAULT_MAX_URL_CHARS,
    maxHeaders: DEFAULT_MAX_HEADERS,
    maxHeaderValueChars: DEFAULT_MAX_HEADER_VALUE_CHARS,
    excludedEndpoints: [],
  };
  if (option === undefined || option === false) {
    return { enabled: false, config: defaults };
  }
  const requested: NetworkCaptureConfig =
    option === true || typeof option !== "object" || option === null ? {} : option;
  if (requested.enabled === false) {
    return { enabled: false, config: defaults };
  }
  const excludedEndpoints = Array.isArray(requested.excludedEndpoints)
    ? Array.from(
        new Set(
          requested.excludedEndpoints
            .filter((item): item is string => typeof item === "string")
            .map((item) => item.trim())
            .filter((item) => item.length > 0 && item.length <= 256),
        ),
      ).slice(0, 32)
    : [];
  return {
    enabled: true,
    config: {
      fetch: requested.fetch ?? true,
      xhr: requested.xhr ?? true,
      websocket: requested.websocket ?? false,
      captureRequestBodies: requested.captureRequestBodies ?? true,
      captureResponseBodies: requested.captureResponseBodies ?? true,
      maxRequestBodyBytes: clampInteger(
        requested.maxRequestBodyBytes,
        DEFAULT_MAX_REQUEST_BODY_BYTES,
        256,
        MAX_REQUEST_BODY_BYTES_LIMIT,
      ),
      maxResponseBodyBytes: clampInteger(
        requested.maxResponseBodyBytes,
        MAX_EVENT_BYTES,
        256,
        MAX_EVENT_BYTES,
      ),
      maxUrlChars: clampInteger(requested.maxUrlChars, DEFAULT_MAX_URL_CHARS, 128, 65_536),
      maxHeaders: clampInteger(requested.maxHeaders, DEFAULT_MAX_HEADERS, 1, 512),
      maxHeaderValueChars: clampInteger(
        requested.maxHeaderValueChars,
        DEFAULT_MAX_HEADER_VALUE_CHARS,
        32,
        65_536,
      ),
      excludedEndpoints,
    },
  };
}

function isEndpointExcluded(url: string, excluded: readonly string[]): boolean {
  if (excluded.length === 0) {
    return false;
  }
  const lowered = url.toLowerCase();
  return excluded.some((endpoint) => {
    const needle = endpoint.trim().toLowerCase();
    return needle.length > 0 && lowered.includes(needle);
  });
}

function nowMs(): number {
  return Date.now();
}

function clampDuration(value: number): number {
  if (!Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.min(MAX_TIMING_MS, Math.round(value));
}

function isSingleLine(value: string): boolean {
  return !/[\r\n]/.test(value);
}

function toSingleLine(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function normalizeMethod(value: unknown): HttpMethod | null {
  if (typeof value !== "string") {
    return "GET";
  }
  const upper = value.trim().toUpperCase();
  return HTTP_METHOD_SET.has(upper as HttpMethod) ? (upper as HttpMethod) : null;
}

function safeUrlString(value: unknown): string | null {
  if (typeof value === "string") {
    return value;
  }
  if (typeof URL !== "undefined" && value instanceof URL) {
    return value.toString();
  }
  if (value && typeof value === "object") {
    const url = (value as { url?: unknown }).url;
    if (typeof url === "string" && url.length > 0) {
      return url;
    }
  }
  return null;
}

function headersFromRequestLike(value: unknown): Array<[string, string]> {
  const result: Array<[string, string]> = [];
  if (!value) {
    return result;
  }
  try {
    if (typeof Headers !== "undefined" && value instanceof Headers) {
      value.forEach((headerValue, key) => {
        result.push([key, headerValue]);
      });
      return result;
    }
    if (Array.isArray(value)) {
      for (const entry of value) {
        if (Array.isArray(entry) && entry.length >= 2) {
          result.push([String(entry[0]), String(entry[1])]);
        }
      }
      return result;
    }
    if (typeof value === "object") {
      const maybeHeaders = value as { forEach?: unknown };
      if (typeof maybeHeaders.forEach === "function") {
        (maybeHeaders.forEach as (callback: (value: unknown, key: unknown) => void) => void)(
          (headerValue, key) => {
            result.push([String(key), String(headerValue)]);
          },
        );
        return result;
      }
      for (const [key, headerValue] of Object.entries(value as Record<string, unknown>)) {
        if (Array.isArray(headerValue)) {
          result.push([key, headerValue.map(String).join(", ")]);
        } else if (typeof headerValue === "string") {
          result.push([key, headerValue]);
        }
      }
    }
  } catch {
    // Ignore malformed header objects; the app request still proceeds.
  }
  return result;
}

function findHeader(headers: Array<[string, string]>, name: string): string | undefined {
  const lower = name.toLowerCase();
  for (const [key, value] of headers) {
    if (key.toLowerCase() === lower) {
      return value;
    }
  }
  return undefined;
}

function stringByteLength(value: string): number {
  return utf8ByteLength(value);
}

function safeStringSize(value: unknown): number | null {
  if (typeof value === "string") {
    if (value.length > 2_000_000) {
      return null;
    }
    return stringByteLength(value);
  }
  if (typeof URLSearchParams !== "undefined" && value instanceof URLSearchParams) {
    return stringByteLength(value.toString());
  }
  if (typeof ArrayBuffer !== "undefined") {
    if (value instanceof ArrayBuffer) {
      return value.byteLength;
    }
    if (ArrayBuffer.isView(value)) {
      return value.byteLength;
    }
  }
  if (typeof Blob !== "undefined" && value instanceof Blob) {
    return value.size;
  }
  return null;
}

function readFetchCall(input: unknown, init: RequestInit | undefined): CallInfo | null {
  try {
    const requestLike =
      input && typeof input === "object" && !(typeof URL !== "undefined" && input instanceof URL)
        ? (input as { method?: unknown; headers?: unknown; url?: unknown })
        : null;
    const url = safeUrlString(input);
    if (!url) {
      return null;
    }
    const method = normalizeMethod(init?.method ?? requestLike?.method ?? "GET");
    if (!method) {
      return null;
    }
    const headers: Array<[string, string]> = [];
    if (requestLike?.headers !== undefined) {
      headers.push(...headersFromRequestLike(requestLike.headers));
    }
    if (init?.headers !== undefined) {
      headers.push(...headersFromRequestLike(init.headers));
    }
    const hasBody = init?.body !== undefined && init?.body !== null;
    return {
      method,
      url,
      headers,
      body: init?.body,
      hasBody,
      bodySizeBytes: hasBody ? safeStringSize(init?.body) : 0,
      contentType: findHeader(headers, "content-type") ?? null,
    };
  } catch {
    return null;
  }
}

function sanitizeUrl(rawUrl: string, maxChars: number): string {
  const safe = toSingleLine(rawUrl);
  const bounded = truncateChars(safe, maxChars);
  return bounded.length > 0 ? bounded : "(invalid URL)";
}

function sanitizeHeaders(
  entries: Array<[string, string]>,
  config: ResolvedNetworkCaptureConfig,
): Record<string, string> | undefined {
  const result: Record<string, string> = {};
  let count = 0;
  const seen = new Set<string>();
  for (const [rawKey, rawValue] of entries) {
    if (count >= config.maxHeaders) {
      break;
    }
    let key = toSingleLine(String(rawKey));
    if (key.length === 0 || !isSingleLine(key)) {
      continue;
    }
    key = truncateChars(key, 128);
    const dedupeKey = key.toLowerCase();
    if (seen.has(dedupeKey)) {
      continue;
    }
    const value = truncateChars(toSingleLine(String(rawValue)), config.maxHeaderValueChars);
    seen.add(dedupeKey);
    result[key] = value;
    count += 1;
  }
  return count > 0 ? result : undefined;
}

function truncateStringToBytes(value: string, maxBytes: number): string {
  if (maxBytes <= 0) {
    return "";
  }
  if (stringByteLength(value) <= maxBytes) {
    return value;
  }
  let bytes = 0;
  let result = "";
  for (const character of value) {
    const size = stringByteLength(character);
    if (bytes + size > maxBytes) {
      break;
    }
    bytes += size;
    result += character;
  }
  return result;
}

function parseJsonIfPossible(text: string, contentType: string | null): JsonValue {
  const trimmed = text.trim();
  const looksJson =
    contentType?.toLowerCase().includes("json") ||
    trimmed.startsWith("{") ||
    trimmed.startsWith("[");
  if (!looksJson) {
    return text;
  }
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return text;
  }
}

function serializeBodyValue(
  value: unknown,
  maxBytes: number,
): { value: NetworkBody["value"]; truncated: boolean } {
  let candidate = value;
  if (typeof value === "string" && stringByteLength(value) > maxBytes) {
    candidate = truncateStringToBytes(value, maxBytes);
    const serialized = safeSerialize(candidate, {
      maxStringChars: maxBytes,
      maxBytes,
      maxDepth: 7,
      maxArrayItems: MAX_NETWORK_BODY_ITEMS,
      maxObjectKeys: MAX_NETWORK_BODY_ITEMS,
    });
    return { value: serialized, truncated: true };
  }
  const direct = safeSerialize(candidate, {
    maxStringChars: maxBytes,
    maxBytes,
    maxDepth: 7,
    maxArrayItems: MAX_NETWORK_BODY_ITEMS,
    maxObjectKeys: MAX_NETWORK_BODY_ITEMS,
  });
  const serialized = JSON.stringify(direct);
  if (serialized !== undefined && stringByteLength(serialized) > maxBytes) {
    return { value: serialized, truncated: true };
  }
  if (
    typeof direct === "string" &&
    direct.startsWith("[Object truncated: exceeded ") &&
    direct.endsWith(" bytes]")
  ) {
    return { value: direct, truncated: true };
  }
  return { value: direct, truncated: false };
}

function captureRequestBody(call: CallInfo, listener: ActiveListener): CapturedBodyResult {
  const { config } = listener;
  if (!call.hasBody) {
    return { omitted: "empty" };
  }
  if (!config.captureRequestBodies) {
    return { omitted: "capture_disabled" };
  }
  const body = call.body;
  if (body === undefined || body === null || (typeof body === "string" && body.length === 0)) {
    return { omitted: "empty" };
  }
  try {
    if (typeof body === "string") {
      const originalSize = stringByteLength(body);
      if (originalSize > config.maxRequestBodyBytes) {
        return { omitted: "too_large" };
      }
      const parsed = parseJsonIfPossible(body, call.contentType);
      const serialized = serializeBodyValue(parsed, config.maxRequestBodyBytes);
      if (serialized.truncated) {
        return { omitted: "too_large" };
      }
      return {
        body: {
          value: serialized.value,
          bytes: originalSize,
        },
      };
    }
    if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) {
      const record: Record<string, unknown> = {};
      for (const [key, value] of body.entries()) {
        record[key] = value;
      }
      const serialized = serializeBodyValue(record, config.maxRequestBodyBytes);
      if (serialized.truncated) {
        return { omitted: "too_large" };
      }
      return {
        body: {
          value: serialized.value,
          bytes: safeStringSize(body) ?? undefined,
        },
      };
    }
    if (typeof FormData !== "undefined" && body instanceof FormData) {
      return { omitted: "unsupported" };
    }
    if (typeof Blob !== "undefined" && body instanceof Blob) {
      if (body.size > config.maxRequestBodyBytes) {
        return { omitted: "too_large" };
      }
      return { omitted: "unsupported" };
    }
    if (typeof ReadableStream !== "undefined" && body instanceof ReadableStream) {
      return { omitted: "streaming" };
    }
    if (typeof body === "object") {
      const maybeStream = body as { getReader?: unknown };
      if (typeof maybeStream.getReader === "function") {
        return { omitted: "streaming" };
      }
    }
    if (typeof ArrayBuffer !== "undefined" && body instanceof ArrayBuffer) {
      return { omitted: "unsupported" };
    }
    if (typeof ArrayBuffer !== "undefined" && ArrayBuffer.isView(body)) {
      return { omitted: "unsupported" };
    }
    return { omitted: "unsupported" };
  } catch {
    return { omitted: "read_error" };
  }
}

function buildStartPayload(
  listener: ActiveListener,
  requestId: string,
  transport: NetworkTransport,
  call: CallInfo,
): NetworkStartPayload {
  const { config } = listener;
  const payload: NetworkStartPayload = {
    requestId,
    method: call.method,
    url: sanitizeUrl(call.url, config.maxUrlChars),
    transport,
  };
  const headers = sanitizeHeaders(call.headers, config);
  if (headers) {
    payload.requestHeaders = headers;
  }
  const capturedBody = captureRequestBody(call, listener);
  if (capturedBody.body) {
    payload.requestBody = capturedBody.body;
  } else if (capturedBody.omitted) {
    payload.requestBodyOmitted = capturedBody.omitted;
  }
  if (call.bodySizeBytes !== null && call.bodySizeBytes >= 0) {
    payload.requestSizeBytes = Math.min(1_000_000_000, call.bodySizeBytes);
  }
  return payload;
}

function sanitizeError(error: unknown): string {
  let raw = "";
  if (error instanceof Error) {
    raw = error.message || error.name;
  } else if (typeof error === "string") {
    raw = error;
  }
  const safe = truncateChars(toSingleLine(raw), MAX_ERROR_CHARS);
  return safe.length > 0 ? safe : "Request failed";
}

function isAbortLike(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const name = (error as { name?: unknown }).name;
  return name === "AbortError";
}

function isTimeoutLike(error: unknown, timedOutFlag = false): boolean {
  if (timedOutFlag) {
    return true;
  }
  if (!error || typeof error !== "object") {
    return false;
  }
  const name = (error as { name?: unknown }).name;
  if (name === "TimeoutError") {
    return true;
  }
  const message = (error as { message?: unknown }).message;
  return typeof message === "string" && /timeout|timed out/i.test(message);
}

function parseContentLength(headers: Array<[string, string]>): number | null {
  const raw = findHeader(headers, "content-length");
  if (!raw) {
    return null;
  }
  if (!/^\d+$/.test(raw.trim())) {
    return null;
  }
  const value = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(value) || value < 0 || value > 1_000_000_000) {
    return null;
  }
  return value;
}

function isNoBodyStatus(status: number): boolean {
  return status === 204 || status === 205 || status === 304;
}

interface ResponseBodyRead {
  text?: string;
  bytesRead?: number;
  omitted?: NetworkBodyOmittedReason;
}

interface StreamReader {
  read: () => Promise<{ done: boolean; value?: Uint8Array }>;
  cancel: () => Promise<void>;
}

async function readStreamChunk(
  reader: StreamReader,
  timeoutMs: number | null,
): Promise<{ done: boolean; value?: Uint8Array } | { timedOut: true }> {
  if (timeoutMs === null) {
    return reader.read();
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      reader.read(),
      new Promise<{ timedOut: true }>((resolve) => {
        timer = setTimeout(() => resolve({ timedOut: true }), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

async function readBoundedResponseText(
  response: Response,
  maxBytes: number,
  contentLength: number | null,
): Promise<ResponseBodyRead> {
  if (contentLength === 0) {
    return { omitted: "empty" };
  }
  if (contentLength !== null && contentLength > maxBytes) {
    return { omitted: "too_large" };
  }
  let clone: Response;
  try {
    clone = response.clone();
  } catch {
    return { omitted: "unsupported" };
  }
  const contentType = clone.headers?.get?.("content-type")?.toLowerCase() ?? "";
  const isEventStream = contentType.includes("text/event-stream");
  const timeoutMs = isEventStream || contentLength === null ? STREAMING_BODY_READ_TIMEOUT_MS : null;
  const body = clone.body as
    | {
        getReader?: () => StreamReader;
      }
    | null
    | undefined;
  if (body && typeof body.getReader === "function") {
    try {
      const reader = body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const read =
          timeoutMs === null ? await reader.read() : await readStreamChunk(reader, timeoutMs);
        if ("timedOut" in read) {
          // A cloned stream's cancellation may wait for the app's stream to close.
          void reader.cancel().catch(() => {});
          return { omitted: "streaming" };
        }
        const { done, value } = read;
        if (done) {
          break;
        }
        if (!value) {
          continue;
        }
        if (total + value.byteLength > maxBytes) {
          void reader.cancel().catch(() => {});
          return { omitted: "too_large" };
        }
        chunks.push(value);
        total += value.byteLength;
      }
      const combined = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        combined.set(chunk, offset);
        offset += chunk.byteLength;
      }
      let text: string;
      if (typeof TextDecoder !== "undefined") {
        text = new TextDecoder().decode(combined);
      } else {
        text = Array.from(combined)
          .map((byte) => String.fromCharCode(byte))
          .join("");
      }
      return { text, bytesRead: total };
    } catch {
      return { omitted: "read_error" };
    }
  }
  if (typeof clone.text === "function") {
    try {
      const textPromise = clone.text();
      if (timeoutMs === null) {
        const text = await textPromise;
        const size = stringByteLength(text);
        if (size > maxBytes) {
          return { omitted: "too_large" };
        }
        return { text, bytesRead: size };
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      });
      try {
        const text = await Promise.race([textPromise, deadline]);
        if (text === null) {
          const cancelable = clone.body as { cancel?: () => Promise<void> } | null | undefined;
          void cancelable?.cancel?.().catch(() => {});
          return { omitted: "streaming" };
        }
        const size = stringByteLength(text);
        if (size > maxBytes) {
          return { omitted: "too_large" };
        }
        return { text, bytesRead: size };
      } finally {
        if (timer !== undefined) {
          clearTimeout(timer);
        }
      }
    } catch {
      return { omitted: "read_error" };
    }
  }
  return { omitted: "streaming" };
}

function validateResponseValue(value: JsonValue, depth = 0): JsonValue {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (depth >= MAX_JSON_DEPTH) {
    throw new RangeError("Response body exceeds the protocol nesting limit.");
  }
  if (Array.isArray(value)) {
    if (value.length > MAX_NETWORK_BODY_ITEMS) {
      throw new RangeError("Response body has too many items.");
    }
    return value.map((item) => validateResponseValue(item, depth + 1));
  }
  const entries = Object.entries(value);
  if (entries.length > MAX_NETWORK_BODY_ITEMS) {
    throw new RangeError("Response body has too many properties.");
  }
  return Object.fromEntries(
    entries.map(([key, item]) => [key, validateResponseValue(item, depth + 1)]),
  );
}

function captureResponseBody(
  payload: NetworkCompletePayload,
  listener: ActiveListener,
  value: JsonValue,
  bytesRead?: number,
): void {
  const { config } = listener;
  const maxBytes = config.maxResponseBodyBytes;
  if (bytesRead !== undefined && bytesRead > maxBytes) {
    payload.responseBodyOmitted = "too_large";
    return;
  }
  try {
    const validated = validateResponseValue(value);
    if (maxBytes < MAX_EVENT_BYTES && utf8ByteLength(JSON.stringify(validated)) > maxBytes) {
      payload.responseBodyOmitted = "too_large";
      return;
    }
    payload.responseBody = { value: validated, bytes: payload.responseSizeBytes };
  } catch {
    payload.responseBodyOmitted = "too_large";
  }
}

interface PendingRequestEntry {
  listener: ActiveListener;
  pending: PendingListener;
}

async function completeFetchForListeners(
  response: Response,
  entries: PendingRequestEntry[],
  call: CallInfo,
  completedAt: number,
): Promise<void> {
  const status = response.status;
  let responseHeaders: Array<[string, string]> = [];
  try {
    response.headers.forEach((value, key) => {
      responseHeaders.push([key, value]);
    });
  } catch {
    responseHeaders = [];
  }
  const contentLength = parseContentLength(responseHeaders);
  if (!Number.isFinite(status) || status < 100 || status > 599) {
    for (const { listener, pending } of entries) {
      if (!isListenerActive(listener)) {
        continue;
      }
      try {
        listener.sink.emitFailure({
          requestId: pending.requestId,
          durationMs: clampDuration(completedAt - pending.startedAt),
          errorMessage: "Response returned an unsupported HTTP status.",
        });
      } catch {
        // Instrumentation errors must never affect the application request.
      }
    }
    return;
  }

  const needsBody = entries.some(
    ({ listener }) =>
      isListenerActive(listener) &&
      listener.config.captureResponseBodies &&
      !isNoBodyStatus(status) &&
      contentLength !== 0,
  );
  let bodyRead: ResponseBodyRead | null = null;
  if (needsBody) {
    const maxBytes = Math.max(
      ...entries
        .filter(
          ({ listener }) => isListenerActive(listener) && listener.config.captureResponseBodies,
        )
        .map(({ listener }) => listener.config.maxResponseBodyBytes),
    );
    try {
      bodyRead = await readBoundedResponseText(response, maxBytes, contentLength);
    } catch {
      bodyRead = { omitted: "read_error" };
    }
  }

  for (const { listener, pending } of entries) {
    if (!isListenerActive(listener)) {
      continue;
    }
    try {
      const { config } = listener;
      const payload: NetworkCompletePayload = {
        requestId: pending.requestId,
        status: Math.round(status),
        durationMs: clampDuration(completedAt - pending.startedAt),
        ...(response.statusText &&
        isSingleLine(response.statusText) &&
        response.statusText.length <= MAX_STATUS_TEXT_CHARS
          ? { statusText: toSingleLine(response.statusText) }
          : {}),
      };
      const headers = sanitizeHeaders(responseHeaders, config);
      if (headers) {
        payload.responseHeaders = headers;
      }
      if (call.bodySizeBytes !== null && call.bodySizeBytes >= 0) {
        payload.requestSizeBytes = Math.min(1_000_000_000, call.bodySizeBytes);
      }
      if (contentLength !== null) {
        payload.responseSizeBytes = contentLength;
      } else if (bodyRead?.bytesRead !== undefined) {
        payload.responseSizeBytes = bodyRead.bytesRead;
      }
      if (isNoBodyStatus(status) || contentLength === 0) {
        payload.responseBodyOmitted = "empty";
      } else if (!config.captureResponseBodies) {
        payload.responseBodyOmitted = "capture_disabled";
      } else if (bodyRead?.omitted) {
        payload.responseBodyOmitted = bodyRead.omitted;
      } else if (bodyRead?.text !== undefined) {
        const parsed = parseJsonIfPossible(
          bodyRead.text,
          findHeader(responseHeaders, "content-type") ?? null,
        );
        captureResponseBody(payload, listener, parsed, bodyRead.bytesRead);
      } else {
        payload.responseBodyOmitted = "read_error";
      }
      safeEmitComplete(listener, payload);
    } catch {
      // Instrumentation errors are isolated from the application request.
    }
  }
}

function failFetchForListeners(
  entries: PendingRequestEntry[],
  error: unknown,
  call: CallInfo,
  aborted: boolean,
  endedAt: number,
): void {
  for (const { listener, pending } of entries) {
    if (!isListenerActive(listener)) {
      continue;
    }
    try {
      const durationMs = clampDuration(endedAt - pending.startedAt);
      if (aborted || isAbortLike(error)) {
        listener.sink.emitCancel({
          requestId: pending.requestId,
          durationMs,
          reason: "Aborted by caller",
        });
        continue;
      }
      listener.sink.emitFailure({
        requestId: pending.requestId,
        durationMs,
        errorMessage: sanitizeError(error),
        ...(isTimeoutLike(error) ? { timedOut: true } : {}),
      });
    } catch {
      // Ignore instrumentation failures.
    }
  }
  void call;
}

// ---- shared global hook ----

interface XhrInstanceState {
  ignored: boolean;
  method: string;
  url: string;
  requestHeaders: Array<[string, string]>;
  body: unknown;
  hasBody: boolean;
  startedAt: number;
  pending: Map<ActiveListener, PendingListener>;
  cleanup?: () => void;
  completed: boolean;
}

type XhrOpen = (
  this: XMLHttpRequest,
  method: string,
  url: string | URL,
  async?: boolean,
  user?: string | null,
  password?: string | null,
) => void;

type XhrSetRequestHeader = (this: XMLHttpRequest, name: string, value: string) => void;
type XhrSend = (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) => void;

interface NetworkHookState {
  installed: boolean;
  listeners: Set<ActiveListener>;
  fetchDepth: number;
  originalFetch: typeof fetch | null;
  originalOpen: XhrOpen | null;
  originalSetRequestHeader: XhrSetRequestHeader | null;
  originalSend: XhrSend | null;
  xhrStates: WeakMap<XMLHttpRequest, XhrInstanceState>;
  wrappedFetch: typeof fetch | null;
  wrappedOpen: XhrOpen | null;
  wrappedSetRequestHeader: XhrSetRequestHeader | null;
  wrappedSend: XhrSend | null;
}

const HOOK_KEY = Symbol.for("reactocrown.networkHook.v1");

function globalRecord(): Record<PropertyKey, unknown> {
  return globalThis as unknown as Record<PropertyKey, unknown>;
}

function hookState(): NetworkHookState {
  const target = globalRecord();
  const existing = target[HOOK_KEY] as NetworkHookState | undefined;
  if (existing) {
    if (!(existing.listeners instanceof Set)) {
      existing.listeners = new Set();
    }
    if (!(existing.xhrStates instanceof WeakMap)) {
      existing.xhrStates = new WeakMap();
    }
    return existing;
  }
  const state: NetworkHookState = {
    installed: false,
    listeners: new Set(),
    fetchDepth: 0,
    originalFetch: null,
    originalOpen: null,
    originalSetRequestHeader: null,
    originalSend: null,
    xhrStates: new WeakMap(),
    wrappedFetch: null,
    wrappedOpen: null,
    wrappedSetRequestHeader: null,
    wrappedSend: null,
  };
  Object.defineProperty(target, HOOK_KEY, {
    value: state,
    configurable: true,
    enumerable: false,
    writable: false,
  });
  return state;
}

function isListenerActive(listener: ActiveListener): boolean {
  return hookState().listeners.has(listener);
}

function eventFitsLimit(payload: unknown): boolean {
  try {
    const encoded = JSON.stringify({
      id: "x".repeat(MAX_ID_CHARS),
      type: "network.complete",
      timestamp: nowMs(),
      payload,
    });
    return encoded !== undefined && utf8ByteLength(encoded) <= MAX_EVENT_BYTES;
  } catch {
    return false;
  }
}

function safeEmitStart(listener: ActiveListener, payload: NetworkStartPayload): void {
  if (eventFitsLimit(payload)) {
    listener.sink.emitStart(payload);
  }
}

function safeEmitComplete(listener: ActiveListener, payload: NetworkCompletePayload): void {
  if (eventFitsLimit(payload)) {
    listener.sink.emitComplete(payload);
  } else if (payload.responseBody) {
    delete payload.responseBody;
    payload.responseBodyOmitted = "too_large";
    if (eventFitsLimit(payload)) {
      listener.sink.emitComplete(payload);
    }
  }
}

function safeEmitFailure(listener: ActiveListener, payload: NetworkFailurePayload): void {
  if (eventFitsLimit(payload)) {
    listener.sink.emitFailure(payload);
  }
}

function safeEmitCancel(listener: ActiveListener, payload: NetworkCancelPayload): void {
  if (eventFitsLimit(payload)) {
    listener.sink.emitCancel(payload);
  }
}

function createFetchStartEntries(call: CallInfo): PendingRequestEntry[] {
  const state = hookState();
  const entries: PendingRequestEntry[] = [];
  for (const listener of Array.from(state.listeners)) {
    try {
      if (
        !listener.config.fetch ||
        isEndpointExcluded(call.url, listener.config.excludedEndpoints)
      ) {
        continue;
      }
      const requestId = listener.sink.nextRequestId();
      const startedAt = nowMs();
      const payload = buildStartPayload(listener, requestId, "fetch", call);
      safeEmitStart(listener, payload);
      entries.push({ listener, pending: { requestId, startedAt } });
    } catch {
      // One listener failing must not affect the request or other listeners.
    }
  }
  return entries;
}

function installFetchWrapper(state: NetworkHookState): void {
  if (typeof globalThis.fetch !== "function") {
    return;
  }
  const originalFetch = globalThis.fetch as typeof fetch;
  state.originalFetch = originalFetch;
  const wrappedFetch = function (
    this: unknown,
    ...args: Parameters<typeof fetch>
  ): Promise<Response> {
    if (state.fetchDepth > 0 || state.listeners.size === 0) {
      return Reflect.apply(originalFetch, this, args) as Promise<Response>;
    }
    const [input, init] = args;
    let call: CallInfo | null = null;
    try {
      call = readFetchCall(input, init);
    } catch {
      call = null;
    }
    const pending = call ? createFetchStartEntries(call) : [];
    let result: Promise<Response>;
    state.fetchDepth += 1;
    try {
      result = Reflect.apply(originalFetch, this, args) as Promise<Response>;
    } catch (error) {
      state.fetchDepth -= 1;
      if (call && pending.length > 0) {
        failFetchForListeners(pending, error, call, false, nowMs());
      }
      throw error;
    }
    state.fetchDepth -= 1;
    if (!call || pending.length === 0) {
      return result;
    }
    const callInfo = call;
    const entries = pending;
    result.then(
      (response) => {
        const completedAt = nowMs();
        void completeFetchForListeners(response, entries, callInfo, completedAt).catch(() => {
          // Isolated response observation.
        });
      },
      (error: unknown) => {
        const aborted =
          isAbortLike(error) ||
          Boolean((init?.signal as { aborted?: unknown } | undefined)?.aborted);
        failFetchForListeners(entries, error, callInfo, aborted, nowMs());
      },
    );
    return result;
  } as typeof fetch;
  try {
    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      writable: true,
      value: wrappedFetch,
    });
    state.wrappedFetch = wrappedFetch;
  } catch {
    state.originalFetch = null;
  }
}

function createXhrStartEntries(instance: XhrInstanceState): PendingRequestEntry[] {
  const state = hookState();
  const entries: PendingRequestEntry[] = [];
  const call: CallInfo = {
    method: normalizeMethod(instance.method) ?? "GET",
    url: instance.url,
    headers: instance.requestHeaders,
    body: instance.body,
    hasBody: instance.hasBody,
    bodySizeBytes: instance.hasBody ? safeStringSize(instance.body) : 0,
    contentType: findHeader(instance.requestHeaders, "content-type") ?? null,
  };
  if (!normalizeMethod(instance.method)) {
    return entries;
  }
  for (const listener of Array.from(state.listeners)) {
    try {
      if (!listener.config.xhr || isEndpointExcluded(call.url, listener.config.excludedEndpoints)) {
        continue;
      }
      const requestId = listener.sink.nextRequestId();
      const startedAt = nowMs();
      instance.pending.set(listener, { requestId, startedAt });
      const payload = buildStartPayload(listener, requestId, "xhr", call);
      safeEmitStart(listener, payload);
      entries.push({ listener, pending: { requestId, startedAt } });
    } catch {
      // Isolate listener failures.
    }
  }
  return entries;
}

function finishXhr(
  xhr: XMLHttpRequest,
  instance: XhrInstanceState,
  outcome: "success" | "error" | "abort" | "timeout",
  error?: unknown,
): void {
  if (instance.completed) {
    return;
  }
  instance.completed = true;
  const endedAt = nowMs();
  instance.cleanup?.();
  instance.cleanup = undefined;
  const entries = Array.from(instance.pending.entries()).map(([listener, pending]) => ({
    listener,
    pending,
  }));
  instance.pending.clear();
  if (entries.length === 0) {
    return;
  }
  const call: CallInfo = {
    method: normalizeMethod(instance.method) ?? "GET",
    url: instance.url,
    headers: instance.requestHeaders,
    body: instance.body,
    hasBody: instance.hasBody,
    bodySizeBytes: instance.hasBody ? safeStringSize(instance.body) : 0,
    contentType: findHeader(instance.requestHeaders, "content-type") ?? null,
  };

  if (outcome === "abort") {
    for (const { listener, pending } of entries) {
      if (!isListenerActive(listener)) {
        continue;
      }
      try {
        safeEmitCancel(listener, {
          requestId: pending.requestId,
          durationMs: clampDuration(endedAt - pending.startedAt),
          reason: "Aborted by caller",
        });
      } catch {
        // Isolate.
      }
    }
    return;
  }
  if (outcome === "error" || outcome === "timeout") {
    for (const { listener, pending } of entries) {
      if (!isListenerActive(listener)) {
        continue;
      }
      try {
        safeEmitFailure(listener, {
          requestId: pending.requestId,
          durationMs: clampDuration(endedAt - pending.startedAt),
          errorMessage: outcome === "timeout" ? "Request timed out" : sanitizeError(error),
          ...(outcome === "timeout" ? { timedOut: true } : {}),
        });
      } catch {
        // Isolate.
      }
    }
    return;
  }

  let status = 0;
  let statusText = "";
  let responseHeadersRaw = "";
  try {
    status = xhr.status;
    statusText = xhr.statusText ?? "";
    responseHeadersRaw = xhr.getAllResponseHeaders?.() ?? "";
  } catch {
    // Ignore unreadable response metadata.
  }
  if (!Number.isFinite(status) || status < 100 || status > 599) {
    for (const { listener, pending } of entries) {
      if (!isListenerActive(listener)) {
        continue;
      }
      try {
        safeEmitFailure(listener, {
          requestId: pending.requestId,
          durationMs: clampDuration(endedAt - pending.startedAt),
          errorMessage: "Response returned an unsupported HTTP status.",
        });
      } catch {
        // Isolate.
      }
    }
    return;
  }
  const responseHeaders: Array<[string, string]> = [];
  for (const line of responseHeadersRaw.split(/\r?\n/)) {
    const index = line.indexOf(":");
    if (index <= 0) {
      continue;
    }
    responseHeaders.push([line.slice(0, index).trim(), line.slice(index + 1).trim()]);
  }
  const contentLength = parseContentLength(responseHeaders);

  for (const { listener, pending } of entries) {
    if (!isListenerActive(listener)) {
      continue;
    }
    try {
      const { config } = listener;
      const payload: NetworkCompletePayload = {
        requestId: pending.requestId,
        status: Math.round(status),
        durationMs: clampDuration(endedAt - pending.startedAt),
        ...(statusText && isSingleLine(statusText)
          ? {
              statusText: truncateChars(toSingleLine(statusText), MAX_STATUS_TEXT_CHARS),
            }
          : {}),
      };
      const headers = sanitizeHeaders(responseHeaders, config);
      if (headers) {
        payload.responseHeaders = headers;
      }
      if (call.bodySizeBytes !== null && call.bodySizeBytes >= 0) {
        payload.requestSizeBytes = Math.min(1_000_000_000, call.bodySizeBytes);
      }
      if (contentLength !== null) {
        payload.responseSizeBytes = contentLength;
      }
      if (isNoBodyStatus(status) || contentLength === 0) {
        payload.responseBodyOmitted = "empty";
      } else if (!config.captureResponseBodies) {
        payload.responseBodyOmitted = "capture_disabled";
      } else {
        let responseType = "";
        try {
          responseType = xhr.responseType ?? "";
        } catch {
          responseType = "";
        }
        if (responseType === "" || responseType === "text") {
          let text: string | null = null;
          try {
            text = xhr.responseText;
          } catch {
            text = null;
          }
          if (typeof text !== "string") {
            payload.responseBodyOmitted = "read_error";
          } else {
            const size = stringByteLength(text);
            payload.responseSizeBytes ??= size;
            if (size > config.maxResponseBodyBytes) {
              payload.responseBodyOmitted = "too_large";
            } else {
              const parsed = parseJsonIfPossible(
                text,
                findHeader(responseHeaders, "content-type") ?? null,
              );
              captureResponseBody(payload, listener, parsed, size);
            }
          }
        } else if (responseType === "json") {
          let value: JsonValue | undefined;
          try {
            value = xhr.response as JsonValue | undefined;
          } catch {
            value = null;
          }
          if (value === null || value === undefined) {
            payload.responseBodyOmitted = "empty";
          } else {
            captureResponseBody(payload, listener, value);
          }
        } else {
          payload.responseBodyOmitted = "unsupported";
        }
      }
      safeEmitComplete(listener, payload);
    } catch {
      // Isolate.
    }
  }
}

function installXhrWrapper(state: NetworkHookState): void {
  const XhrConstructor =
    typeof globalThis.XMLHttpRequest === "function" ? globalThis.XMLHttpRequest : null;
  if (!XhrConstructor) {
    return;
  }
  const prototype = XhrConstructor.prototype as XMLHttpRequest;
  const originalOpen = prototype.open;
  const originalSetRequestHeader = prototype.setRequestHeader;
  const originalSend = prototype.send;
  if (
    typeof originalOpen !== "function" ||
    typeof originalSetRequestHeader !== "function" ||
    typeof originalSend !== "function"
  ) {
    return;
  }
  state.originalOpen = originalOpen;
  state.originalSetRequestHeader = originalSetRequestHeader;
  state.originalSend = originalSend;

  const wrappedOpen: XhrOpen = function (
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    async?: boolean,
    user?: string | null,
    password?: string | null,
  ) {
    const result = state.originalOpen!.call(this, method, url, async, user, password);
    try {
      let instance = state.xhrStates.get(this);
      if (!instance) {
        instance = {
          ignored: false,
          method: "",
          url: "",
          requestHeaders: [],
          body: undefined,
          hasBody: false,
          startedAt: 0,
          pending: new Map(),
          completed: false,
        };
        state.xhrStates.set(this, instance);
      }
      instance.cleanup?.();
      instance.cleanup = undefined;
      instance.ignored = state.fetchDepth > 0;
      instance.method = String(method);
      instance.url = String(url);
      instance.requestHeaders = [];
      instance.body = undefined;
      instance.hasBody = false;
      instance.startedAt = 0;
      instance.pending.clear();
      instance.completed = false;
    } catch {
      // Ignore tracking failures.
    }
    return result;
  };

  const wrappedSetRequestHeader: XhrSetRequestHeader = function (
    this: XMLHttpRequest,
    name: string,
    value: string,
  ) {
    const result = state.originalSetRequestHeader!.call(this, name, value);
    try {
      const instance = state.xhrStates.get(this);
      if (instance && !instance.ignored && instance.requestHeaders.length < 128) {
        instance.requestHeaders.push([String(name), String(value)]);
      }
    } catch {
      // Ignore tracking failures.
    }
    return result;
  };

  const wrappedSend: XhrSend = function (
    this: XMLHttpRequest,
    body?: Document | XMLHttpRequestBodyInit | null,
  ) {
    let instance = state.xhrStates.get(this);
    if (!instance) {
      instance = {
        ignored: false,
        method: "",
        url: "",
        requestHeaders: [],
        body: undefined,
        hasBody: false,
        startedAt: 0,
        pending: new Map(),
        completed: false,
      };
      state.xhrStates.set(this, instance);
    }
    if (
      instance.ignored ||
      state.fetchDepth > 0 ||
      state.listeners.size === 0 ||
      instance.pending.size > 0
    ) {
      if (state.fetchDepth > 0) {
        instance.ignored = true;
      }
      return state.originalSend!.call(this, body);
    }
    instance.body = body;
    instance.hasBody = body !== undefined && body !== null;
    instance.startedAt = nowMs();
    let entries: PendingRequestEntry[] = [];
    try {
      entries = createXhrStartEntries(instance);
    } catch {
      entries = [];
    }
    let outcome: "success" | "error" | "abort" | "timeout" | null = null;
    let outcomeError: unknown = null;
    const setOutcome = (kind: typeof outcome, error?: unknown) => {
      if (outcome === null) {
        outcome = kind;
        outcomeError = error;
      }
    };
    const onLoad = () => setOutcome("success");
    const onError = (event: Event) => setOutcome("error", event);
    const onAbort = () => setOutcome("abort");
    const onTimeout = () => setOutcome("timeout");
    const onLoadEnd = () => {
      if (outcome === null) {
        // Some runtimes only fire loadend; infer from status/state.
        try {
          if (this.status >= 100) {
            setOutcome("success");
          } else {
            setOutcome("error");
          }
        } catch {
          setOutcome("error");
        }
      }
      const finalOutcome = outcome ?? "error";
      try {
        finishXhr(this, instance!, finalOutcome, outcomeError);
      } catch {
        // Ignore.
      }
    };
    const cleanup = () => {
      this.removeEventListener?.("load", onLoad);
      this.removeEventListener?.("error", onError);
      this.removeEventListener?.("abort", onAbort);
      this.removeEventListener?.("timeout", onTimeout);
      this.removeEventListener?.("loadend", onLoadEnd);
    };
    instance.cleanup = cleanup;
    if (typeof this.addEventListener === "function") {
      this.addEventListener("load", onLoad);
      this.addEventListener("error", onError);
      this.addEventListener("abort", onAbort);
      this.addEventListener("timeout", onTimeout);
      this.addEventListener("loadend", onLoadEnd);
    }
    if (entries.length === 0 && instance.pending.size === 0) {
      cleanup();
      instance.cleanup = undefined;
      // With no active listener this is just a pass-through request.
    }
    try {
      return state.originalSend!.call(this, body);
    } catch (error) {
      try {
        setOutcome("error", error);
        finishXhr(this, instance, "error", error);
      } catch {
        // Ignore.
      }
      throw error;
    }
  };

  try {
    prototype.open = wrappedOpen;
    prototype.setRequestHeader = wrappedSetRequestHeader;
    prototype.send = wrappedSend;
    state.wrappedOpen = wrappedOpen;
    state.wrappedSetRequestHeader = wrappedSetRequestHeader;
    state.wrappedSend = wrappedSend;
  } catch {
    state.originalOpen = null;
    state.originalSetRequestHeader = null;
    state.originalSend = null;
  }
}

function uninstallHookIfIdle(state: NetworkHookState): void {
  if (state.listeners.size > 0) {
    return;
  }
  if (state.wrappedFetch) {
    try {
      Object.defineProperty(globalThis, "fetch", {
        configurable: true,
        writable: true,
        value: state.originalFetch ?? globalThis.fetch,
      });
    } catch {
      // Ignore restore failures.
    }
    state.wrappedFetch = null;
    state.originalFetch = null;
  }
  const XhrConstructor =
    typeof globalThis.XMLHttpRequest === "function" ? globalThis.XMLHttpRequest : null;
  if (XhrConstructor && state.originalOpen && state.wrappedOpen) {
    const prototype = XhrConstructor.prototype as XMLHttpRequest;
    try {
      if (prototype.open === state.wrappedOpen) {
        prototype.open = state.originalOpen;
      }
      if (
        prototype.setRequestHeader === state.wrappedSetRequestHeader &&
        state.originalSetRequestHeader
      ) {
        prototype.setRequestHeader = state.originalSetRequestHeader;
      }
      if (prototype.send === state.wrappedSend && state.originalSend) {
        prototype.send = state.originalSend;
      }
    } catch {
      // Ignore restore failures.
    }
  }
  state.wrappedOpen = null;
  state.wrappedSetRequestHeader = null;
  state.wrappedSend = null;
  state.originalOpen = null;
  state.originalSetRequestHeader = null;
  state.originalSend = null;
  state.installed = false;
}

export interface RegisterNetworkCaptureOptions {
  config: ResolvedNetworkCaptureConfig;
  sink: NetworkCaptureSink;
}

/**
 * Installs shared, reversible fetch/XMLHttpRequest wrappers for the active
 * listener set. Original app promises, responses, errors, aborts and XHR
 * instances are preserved; all observation is isolated from app behavior.
 */
export function registerNetworkCapture(options: RegisterNetworkCaptureOptions): () => void {
  const state = hookState();
  const listener: ActiveListener = {
    config: options.config,
    sink: options.sink,
  };
  state.listeners.add(listener);
  if (!state.installed) {
    installFetchWrapper(state);
    installXhrWrapper(state);
    state.installed = true;
  }
  let disposed = false;
  return () => {
    if (disposed) {
      return;
    }
    disposed = true;
    state.listeners.delete(listener);
    uninstallHookIfIdle(state);
  };
}

const WEB_SOCKET_HOOK_KEY = Symbol.for("reactocrown.websocketHook.v1");

interface WebSocketInstanceLike {
  addEventListener?(type: string, listener: (event: unknown) => void): void;
  removeEventListener?(type: string, listener: (event: unknown) => void): void;
}

type WebSocketConstructorLike = new (url: unknown, ...rest: unknown[]) => WebSocketInstanceLike;

interface ActiveWebSocketListener {
  config: ResolvedNetworkCaptureConfig;
  sink: WebSocketCaptureSink;
}

interface WebSocketEntry {
  listener: ActiveWebSocketListener;
  requestId: string;
  opened: boolean;
  ended: boolean;
  sawError: boolean;
}

interface WebSocketConnection {
  entries: WebSocketEntry[];
  cleanup: () => void;
}

interface WebSocketHookState {
  installed: boolean;
  listeners: Set<ActiveWebSocketListener>;
  connections: Set<WebSocketConnection>;
  original: WebSocketConstructorLike | null;
  wrapped: WebSocketConstructorLike | null;
}

function websocketHookState(): WebSocketHookState {
  const target = globalRecord();
  const existing = target[WEB_SOCKET_HOOK_KEY] as WebSocketHookState | undefined;
  if (existing) {
    if (!(existing.listeners instanceof Set)) {
      existing.listeners = new Set();
    }
    if (!(existing.connections instanceof Set)) {
      existing.connections = new Set();
    }
    return existing;
  }
  const state: WebSocketHookState = {
    installed: false,
    listeners: new Set(),
    connections: new Set(),
    original: null,
    wrapped: null,
  };
  Object.defineProperty(target, WEB_SOCKET_HOOK_KEY, {
    value: state,
    configurable: true,
    enumerable: false,
    writable: false,
  });
  return state;
}

/** Keeps scheme, host, port and path while dropping user info, query and fragment. */
function sanitizeWebSocketEndpoint(rawUrl: string, maxChars: number): string {
  let cleaned = toSingleLine(rawUrl);
  const queryIndex = cleaned.search(/[?#]/);
  if (queryIndex >= 0) {
    cleaned = cleaned.slice(0, queryIndex);
  }
  const schemeMatch = /^([A-Za-z][A-Za-z0-9+.-]*:\/\/)(.*)$/.exec(cleaned);
  if (schemeMatch) {
    const prefix = schemeMatch[1] ?? "";
    const rest = schemeMatch[2] ?? "";
    const slashIndex = rest.indexOf("/");
    const authority = slashIndex >= 0 ? rest.slice(0, slashIndex) : rest;
    const path = slashIndex >= 0 ? rest.slice(slashIndex) : "";
    const atIndex = authority.lastIndexOf("@");
    const safeAuthority = atIndex >= 0 ? authority.slice(atIndex + 1) : authority;
    cleaned = `${prefix}${safeAuthority}${path}`;
  }
  const bounded = truncateChars(cleaned.trim(), maxChars);
  return bounded.length > 0 ? bounded : "(invalid URL)";
}

/** True once the desktop reports the minimum version that persists WebSocket rows. */
export function supportsWebSocketCapture(serverVersion: string): boolean {
  const match = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(serverVersion.trim());
  if (!match) {
    return false;
  }
  const major = Number.parseInt(match[1] ?? "0", 10);
  const minor = Number.parseInt(match[2] ?? "0", 10);
  return major > 0 || (major === 0 && minor >= 2);
}

/** Returns the runtime WebSocket constructor without reacting to our own wrapper. */
export function getUninstrumentedWebSocketConstructor<T = unknown>(): T | undefined {
  const current = (globalThis as { WebSocket?: unknown }).WebSocket;
  const state = globalRecord()[WEB_SOCKET_HOOK_KEY] as WebSocketHookState | undefined;
  const original = state?.wrapped && current === state.wrapped ? state.original : current;
  return original as T | undefined;
}

function emitWebSocketStart(
  listener: ActiveWebSocketListener,
  payload: NetworkWebSocketStartPayload,
): void {
  try {
    listener.sink.emitWebSocketStart(payload);
  } catch {
    // Instrumentation errors must never affect the application socket.
  }
}

function emitWebSocketOpen(
  listener: ActiveWebSocketListener,
  payload: NetworkWebSocketOpenPayload,
): void {
  try {
    listener.sink.emitWebSocketOpen(payload);
  } catch {
    // Instrumentation errors must never affect the application socket.
  }
}

function emitWebSocketEnd(
  listener: ActiveWebSocketListener,
  payload: NetworkWebSocketEndPayload,
): void {
  try {
    listener.sink.emitWebSocketEnd(payload);
  } catch {
    // Instrumentation errors must never affect the application socket.
  }
}

function observeWebSocket(
  state: WebSocketHookState,
  instance: WebSocketInstanceLike,
  entries: WebSocketEntry[],
): void {
  const connection: WebSocketConnection = {
    entries,
    cleanup: () => undefined,
  };
  const onOpen = () => {
    for (const entry of connection.entries) {
      if (!entry.ended && !entry.opened) {
        entry.opened = true;
        emitWebSocketOpen(entry.listener, { requestId: entry.requestId });
      }
    }
  };
  const onError = () => {
    for (const entry of connection.entries) {
      entry.sawError = true;
    }
  };
  const cleanup = () => {
    try {
      instance.removeEventListener?.("open", onOpen);
      instance.removeEventListener?.("error", onError);
      instance.removeEventListener?.("close", onClose);
    } catch {
      // Ignore listener cleanup failures.
    }
    state.connections.delete(connection);
    connection.entries = [];
  };
  const onClose = (event: unknown) => {
    const record =
      event && typeof event === "object" ? (event as { code?: unknown; wasClean?: unknown }) : {};
    const closeCode =
      typeof record.code === "number" &&
      Number.isInteger(record.code) &&
      record.code >= 0 &&
      record.code <= 65_535
        ? record.code
        : undefined;
    const wasClean = record.wasClean === true;
    for (const entry of connection.entries) {
      if (entry.ended) {
        continue;
      }
      entry.ended = true;
      const normal = entry.opened && (wasClean || closeCode === 1000 || closeCode === 1001);
      emitWebSocketEnd(entry.listener, {
        requestId: entry.requestId,
        outcome: normal ? "closed" : "failed",
        ...(closeCode !== undefined ? { closeCode } : {}),
      });
    }
    cleanup();
  };

  try {
    instance.addEventListener?.("open", onOpen);
    instance.addEventListener?.("error", onError);
    instance.addEventListener?.("close", onClose);
  } catch {
    // Some runtimes may reject event listener registration; the app still works.
  }
  connection.cleanup = cleanup;
  state.connections.add(connection);
}

function installWebSocketWrapper(state: WebSocketHookState): void {
  const Constructor = (globalThis as { WebSocket?: unknown }).WebSocket;
  if (typeof Constructor !== "function") {
    return;
  }
  const original = Constructor as WebSocketConstructorLike;
  state.original = original;
  const wrapped = new Proxy(original, {
    construct(target, args, newTarget) {
      const rawUrl = safeUrlString(args[0]);
      const activeEntries: Array<{
        listener: ActiveWebSocketListener;
        requestId: string;
      }> = [];
      if (rawUrl !== null) {
        for (const listener of Array.from(state.listeners)) {
          if (
            !listener.config.websocket ||
            isEndpointExcluded(rawUrl, listener.config.excludedEndpoints)
          ) {
            continue;
          }
          activeEntries.push({ listener, requestId: listener.sink.nextConnectionId() });
        }
      }
      for (const { listener, requestId } of activeEntries) {
        emitWebSocketStart(listener, {
          requestId,
          url: sanitizeWebSocketEndpoint(rawUrl ?? "", listener.config.maxUrlChars),
        });
      }
      let instance: WebSocketInstanceLike;
      try {
        instance = Reflect.construct(
          target as unknown as WebSocketConstructorLike,
          args,
          newTarget === wrapped ? target : newTarget,
        ) as WebSocketInstanceLike;
      } catch (error) {
        for (const { listener, requestId } of activeEntries) {
          emitWebSocketEnd(listener, { requestId, outcome: "failed" });
        }
        throw error;
      }
      if (activeEntries.length > 0) {
        observeWebSocket(
          state,
          instance,
          activeEntries.map(({ listener, requestId }) => ({
            listener,
            requestId,
            opened: false,
            ended: false,
            sawError: false,
          })),
        );
      }
      return instance;
    },
  }) as WebSocketConstructorLike;
  try {
    Object.defineProperty(globalThis, "WebSocket", {
      configurable: true,
      writable: true,
      value: wrapped,
    });
    state.wrapped = wrapped;
    state.installed = true;
  } catch {
    state.original = null;
    state.wrapped = null;
    state.installed = false;
  }
}

function uninstallWebSocketWrapperIfIdle(state: WebSocketHookState): void {
  if (state.listeners.size > 0) {
    return;
  }
  if (state.wrapped) {
    try {
      if ((globalThis as { WebSocket?: unknown }).WebSocket === state.wrapped) {
        Object.defineProperty(globalThis, "WebSocket", {
          configurable: true,
          writable: true,
          value: state.original,
        });
      }
    } catch {
      // Ignore restore failures.
    }
  }
  state.wrapped = null;
  state.original = null;
  state.installed = false;
}

export interface RegisterWebSocketCaptureOptions {
  config: ResolvedNetworkCaptureConfig;
  sink: WebSocketCaptureSink;
}

/**
 * Observes opted-in global WebSocket connections without changing constructor
 * arguments, app handlers, send(), or message delivery.
 */
export function registerWebSocketCapture(options: RegisterWebSocketCaptureOptions): () => void {
  const state = websocketHookState();
  const listener: ActiveWebSocketListener = {
    config: options.config,
    sink: options.sink,
  };
  state.listeners.add(listener);
  if (!state.installed) {
    installWebSocketWrapper(state);
  }
  let disposed = false;
  return () => {
    if (disposed) {
      return;
    }
    disposed = true;
    state.listeners.delete(listener);
    for (const connection of Array.from(state.connections)) {
      connection.entries = connection.entries.filter((entry) => entry.listener !== listener);
      if (connection.entries.length === 0) {
        connection.cleanup();
      }
    }
    uninstallWebSocketWrapperIfIdle(state);
  };
}

/** Exposed for tests that need deterministic request correlation. */
export function resetNetworkCaptureForTests(): void {
  const state = hookState();
  state.listeners.clear();
  uninstallHookIfIdle(state);
  state.fetchDepth = 0;
  const webSocketState = websocketHookState();
  webSocketState.listeners.clear();
  for (const connection of Array.from(webSocketState.connections)) {
    connection.cleanup();
  }
  uninstallWebSocketWrapperIfIdle(webSocketState);
}
