import {
  CAPABILITIES,
  MAX_BATCH_BYTES,
  MAX_EVENT_BYTES,
  MAX_EVENTS_PER_BATCH,
  MAX_FRAME_BYTES,
  MAX_STATE_ALLOWED_PATHS,
  MAX_STATE_CHANGES,
  MAX_STATE_NAME_CHARS,
  MAX_STATE_PATH_CHARS,
  MAX_STATE_STRING_CHARS,
  PROTOCOL_VERSION,
  parseServerMessage,
  serializeClientMessage,
  utf8ByteLength,
  type Capability,
  type CapturePolicyPayload,
  type ClientMessage,
  type ClientMetadata,
  type CommandDescriptor,
  type CommandRegistryPayload,
  type CommandRequestPayload,
  type CommandResponsePayload,
  type DeviceInfoPayload,
  type Event,
  type JsonValue,
  type LogEntryPayload,
  type LogLevel,
  type MutationMetadataPayload,
  type NavigationActionPayload,
  type NavigationIntegrationPayload,
  type NavigationStatePayload,
  type QueryIntegrationPayload,
  type QueryMetadataPayload,
  type QueryRemovedPayload,
  type QueryRequestPayload,
  type QueryResponsePayload,
  type RejectionCode,
  type ServerMessage,
  type StateChange,
  type StateEditResultPayload,
  type StateSnapshotPayload,
  type StateUpdatePayload,
  type StorageProviderPayload,
  type StorageRequestPayload,
  type StorageResponsePayload,
} from "@reactocrown/protocol";
import {
  consoleArgsToLog,
  normalizeConsoleCaptureConfig,
  registerConsoleCapture,
  type ConsoleMethod,
} from "./console";
import {
  normalizeNetworkCaptureConfig,
  registerNetworkCapture,
  type ResolvedNetworkCaptureConfig,
} from "./network";
import { createRedactor, type Redactor } from "./redaction";
import { safeSerialize, truncateChars } from "./serialize";
import {
  buildCommandErrorMessage,
  normalizeCommandDefinition,
  sanitizeCommandDescriptor,
  sanitizeCommandResult,
  validateCommandParams,
  type CommandDefinition,
} from "./commands";
import {
  sanitizeNavigationActionPayload,
  sanitizeNavigationIntegrationPayload,
  sanitizeNavigationStatePayload,
} from "./navigation";
import {
  MAX_QUERY_RESPONSE_VALUE_BYTES,
  buildQueryErrorMessage,
  sanitizeMutationDetailPayload,
  sanitizeMutationMetadataPayload,
  sanitizeQueryDetailPayload,
  sanitizeQueryIntegrationPayload,
  sanitizeQueryMetadataPayload,
  sanitizeQueryRemovedPayload,
} from "./queries";
import {
  sanitizeStorageListPage,
  sanitizeStorageProviderPayload,
  sanitizeStorageValueDetail,
} from "./storage";
import { defaultTransportFactory, isLoopbackWebSocketUrl } from "./transport";
import {
  EXTENSION_ACTION_TYPES,
  type BatchConfig,
  type ExtensionActionOutcome,
  type ExtensionActionRequest,
  type ExtensionContext,
  type ExtensionRedactionPolicy,
  type LogEntryInput,
  type QueueConfig,
  type ReactoCrownClient,
  type ReactoCrownConfig,
  type ReactoCrownExtension,
  type ReactoCrownStatus,
  type ReconnectConfig,
  type ServerNegotiation,
  type Transport,
} from "./types";

const CORE_VERSION = "0.1.0";
const DEFAULT_HANDSHAKE_TIMEOUT_MS = 5000;
const MAX_MESSAGE_TEXT = 8192;
const MAX_SOURCE_TEXT = 128;
const MAX_HEARTBEAT_TIMER_MS = 120_000;

interface ResolvedConfig {
  url: string;
  token: string;
  clientInfo: ClientMetadata;
  capabilities: Capability[];
  redactor: Redactor;
  baseRedaction: {
    fields: string[];
    headers: string[];
    queryParams: string[];
    secrets: string[];
    builtInDefaults: boolean;
  };
  queue: QueueConfig;
  baseQueue: QueueConfig;
  batching: BatchConfig;
  reconnect: ReconnectConfig;
  handshakeTimeoutMs: number;
  consoleCapture: { enabled: boolean; levels: Set<ConsoleMethod> };
  networkCapture: { enabled: boolean; config: ResolvedNetworkCaptureConfig };
  baseNetworkCapture: {
    captureRequestBodies: boolean;
    captureResponseBodies: boolean;
    maxRequestBodyBytes: number;
    maxResponseBodyBytes: number;
    excludedEndpoints: string[];
  };
  random: () => number;
  transportFactory: (url: string) => Transport;
}

interface QueuedEvent {
  event: Event;
  bytes: number;
  enqueuedAt: number;
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: Error) => void;
}

interface ExtensionRecord {
  extension: ReactoCrownExtension;
  context: ExtensionContext;
  teardown?: (() => void) | void;
  stopped: boolean;
}

interface CommandRecord {
  descriptor: CommandDescriptor;
  handler: CommandDefinition["handler"];
}

const STATE_ID_PATTERN = /^[A-Za-z0-9._:-]{1,64}$/;
const MAX_STATE_SNAPSHOT_BYTES = 24 * 1024;
const MAX_STATE_VALUE_BYTES = 8 * 1024;
const MAX_STORAGE_RESPONSE_BYTES = 48 * 1024;
const TRUNCATION_MARKER_CHARS = Array.from("…[truncated]").length;

function boundedStateText(value: string, maxChars: number): string {
  const limit = Math.max(1, maxChars - TRUNCATION_MARKER_CHARS);
  return truncateChars(value, limit);
}

function isValidStateId(value: unknown): value is string {
  return typeof value === "string" && STATE_ID_PATTERN.test(value);
}

function isValidStateRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

function isControlChar(char: string): boolean {
  const code = char.charCodeAt(0);
  return code <= 0x1f || code === 0x7f;
}

function hasControlCharacter(value: string): boolean {
  for (const char of value) {
    if (isControlChar(char)) {
      return true;
    }
  }
  return false;
}

function normalizeSingleLine(value: string): string {
  return Array.from(value, (char) => (isControlChar(char) ? " " : char)).join("");
}

function isValidStatePath(value: string): boolean {
  const length = Array.from(value).length;
  return length >= 1 && length <= MAX_STATE_PATH_CHARS && !hasControlCharacter(value);
}

function isThenable<T>(value: unknown): value is Promise<T> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function clampNumber(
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

function isDisabledByGuard(config: ReactoCrownConfig): boolean {
  if (config.enabled === false) {
    return true;
  }
  const devFlag = (globalThis as { __DEV__?: unknown }).__DEV__;
  if (devFlag === false) {
    return true;
  }
  return false;
}

function sanitizeMetadataField(
  value: string | undefined,
  maxChars: number,
  redactor: Redactor,
): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const cleaned = truncateChars(redactor.redactString(value), maxChars);
  return cleaned.length > 0 ? cleaned : undefined;
}

function resolveConfig(config: ReactoCrownConfig): ResolvedConfig {
  if (typeof config.url !== "string" || !isLoopbackWebSocketUrl(config.url)) {
    throw new Error(
      "ReactoCrown only connects to a loopback server (for example ws://127.0.0.1:9090).",
    );
  }
  if (typeof config.token !== "string") {
    throw new Error("ReactoCrown requires a pairing credential.");
  }
  const toRedactionList = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  const baseRedaction = {
    fields: toRedactionList(config.redaction?.fields),
    headers: toRedactionList(config.redaction?.headers),
    queryParams: toRedactionList(config.redaction?.queryParams),
    secrets: [...toRedactionList(config.redaction?.secrets), config.token].filter(
      (secret) => secret.length > 0,
    ),
    builtInDefaults: config.redaction?.builtInDefaults === true,
  };
  const redactor = createRedactor(baseRedaction);
  const rawClient = config.client ?? {};
  const clientInfo: ClientMetadata = {
    name: sanitizeMetadataField(rawClient.name, 64, redactor) ?? "@reactocrown/core",
    version: sanitizeMetadataField(rawClient.version, 32, redactor) ?? CORE_VERSION,
  };
  const optional: ReadonlyArray<[keyof ClientMetadata, number]> = [
    ["platform", 32],
    ["deviceName", 128],
    ["deviceId", 128],
    ["appName", 128],
    ["appVersion", 64],
    ["osVersion", 64],
    ["runtimeVersion", 64],
  ];
  for (const [key, max] of optional) {
    const value = rawClient[key];
    const sanitized =
      typeof value === "string" ? sanitizeMetadataField(value, max, redactor) : undefined;
    if (sanitized !== undefined) {
      (clientInfo as unknown as Record<string, unknown>)[key] = sanitized;
    }
  }

  const networkCapture = normalizeNetworkCaptureConfig(config.networkCapture);
  const requestedCapabilities = (config.capabilities ?? ["logs"]).filter((capability) =>
    (CAPABILITIES as readonly string[]).includes(capability),
  );
  if (networkCapture.enabled) {
    requestedCapabilities.push("network");
  }
  const capabilities = Array.from(new Set(requestedCapabilities));

  const queue: QueueConfig = {
    maxEvents: clampNumber(config.queue?.maxEvents, 500, 1, 20_000),
    maxBytes: clampNumber(config.queue?.maxBytes, 512 * 1024, 1024, 16 * 1024 * 1024),
    maxAgeMs: clampNumber(config.queue?.maxAgeMs, 60_000, 1000, 24 * 60 * 60 * 1000),
  };

  return {
    url: config.url,
    token: config.token,
    clientInfo,
    capabilities,
    redactor,
    baseRedaction,
    queue: { ...queue },
    baseQueue: { ...queue },
    batching: {
      maxEvents: clampNumber(config.batching?.maxEvents, 50, 1, MAX_EVENTS_PER_BATCH),
      maxBytes: clampNumber(config.batching?.maxBytes, 64 * 1024, 1024, MAX_BATCH_BYTES),
      intervalMs: clampNumber(config.batching?.intervalMs, 250, 0, 60_000),
    },
    reconnect: {
      enabled: config.reconnect?.enabled ?? true,
      minDelayMs: clampNumber(config.reconnect?.minDelayMs, 500, 10, 60_000),
      maxDelayMs: clampNumber(config.reconnect?.maxDelayMs, 10_000, 10, 300_000),
      maxAttempts: clampNumber(config.reconnect?.maxAttempts, 5, 1, 100),
      jitter: Math.min(1, Math.max(0, config.reconnect?.jitter ?? 0.3)),
    },
    handshakeTimeoutMs: clampNumber(
      config.handshakeTimeoutMs,
      DEFAULT_HANDSHAKE_TIMEOUT_MS,
      100,
      60_000,
    ),
    consoleCapture: normalizeConsoleCaptureConfig(config.consoleCapture),
    networkCapture,
    baseNetworkCapture: {
      captureRequestBodies: networkCapture.config.captureRequestBodies,
      captureResponseBodies: networkCapture.config.captureResponseBodies,
      maxRequestBodyBytes: networkCapture.config.maxRequestBodyBytes,
      maxResponseBodyBytes: networkCapture.config.maxResponseBodyBytes,
      excludedEndpoints: [...networkCapture.config.excludedEndpoints],
    },
    random: config.random ?? Math.random,
    transportFactory: config.transportFactory ?? defaultTransportFactory,
  };
}

export class ReactoCrownError extends Error {
  readonly code: RejectionCode | string | null;

  constructor(message: string, code: RejectionCode | string | null = null) {
    super(message);
    this.name = "ReactoCrownError";
    this.code = code;
  }
}

function cloneStatus(status: ReactoCrownStatus): ReactoCrownStatus {
  return {
    ...status,
    server: status.server
      ? { ...status.server, capabilities: [...status.server.capabilities] }
      : null,
  };
}

export function createReactoCrown(config: ReactoCrownConfig): ReactoCrownClient {
  const enabled = !isDisabledByGuard(config);

  if (!enabled) {
    const disabledListeners = new Set<(status: ReactoCrownStatus) => void>();
    const disabledStatus: ReactoCrownStatus = {
      state: "disabled",
      sessionId: null,
      attempt: 0,
      maxAttempts: 0,
      lastError: null,
      lastRejectionCode: null,
      reconnectDelayMs: null,
      queueSize: 0,
      queueBytes: 0,
      droppedEvents: 0,
      server: null,
    };
    return {
      get status() {
        return cloneStatus(disabledStatus);
      },
      connect: () => Promise.resolve(),
      disconnect: () => undefined,
      use: () => () => undefined,
      registerCommand: () => () => undefined,
      flush: () => Promise.resolve(),
      subscribe: (listener) => {
        disabledListeners.add(listener);
        return () => {
          disabledListeners.delete(listener);
        };
      },
      log: () => undefined,
      logEntry: () => undefined,
      trace: () => undefined,
      debug: () => undefined,
      info: () => undefined,
      warn: () => undefined,
      error: () => undefined,
    };
  }

  const resolved = resolveConfig(config);

  // Desktop capture policy controls built-in defaults and desktop-configured
  // redaction lists. Explicit SDK redaction and the pairing token still mask.
  // Client-side configuration never loosens privacy.
  let effectiveMaxMessageChars = MAX_MESSAGE_TEXT;
  let effectiveMaxPayloadBytes = MAX_EVENT_BYTES;
  let extensionRedactionPolicy: ExtensionRedactionPolicy = {
    builtInDefaults: resolved.baseRedaction.builtInDefaults,
    fields: [],
    headers: [],
    queryParams: [],
  };
  const redactionListeners = new Set<(policy: ExtensionRedactionPolicy) => void>();

  const cloneExtensionRedactionPolicy = (
    policy: ExtensionRedactionPolicy,
  ): ExtensionRedactionPolicy => ({
    builtInDefaults: policy.builtInDefaults,
    fields: [...policy.fields],
    headers: [...policy.headers],
    queryParams: [...policy.queryParams],
  });

  function applyCapturePolicy(policy: CapturePolicyPayload): void {
    const revealSensitiveValues = policy.revealSensitiveValues === true;
    const redactionActive = !revealSensitiveValues;
    const builtInDefaults = resolved.baseRedaction.builtInDefaults || redactionActive;
    resolved.redactor.configure({
      fields: [
        ...resolved.baseRedaction.fields,
        ...(redactionActive ? policy.redactionFields : []),
      ],
      headers: [
        ...resolved.baseRedaction.headers,
        ...(redactionActive ? policy.redactionHeaders : []),
      ],
      queryParams: [
        ...resolved.baseRedaction.queryParams,
        ...(redactionActive ? policy.redactionQueryParams : []),
      ],
      secrets: resolved.baseRedaction.secrets,
      builtInDefaults,
    });
    extensionRedactionPolicy = {
      builtInDefaults,
      fields: redactionActive ? [...policy.redactionFields] : [],
      headers: redactionActive ? [...policy.redactionHeaders] : [],
      queryParams: redactionActive ? [...policy.redactionQueryParams] : [],
    };
    for (const listener of Array.from(redactionListeners)) {
      try {
        listener(cloneExtensionRedactionPolicy(extensionRedactionPolicy));
      } catch {
        // Extension policy callbacks must not break capture.
      }
    }
    resolved.queue.maxEvents = Math.min(resolved.baseQueue.maxEvents, policy.maxQueueEvents);
    resolved.queue.maxBytes = resolved.baseQueue.maxBytes;
    resolved.queue.maxAgeMs = resolved.baseQueue.maxAgeMs;
    effectiveMaxMessageChars = Math.min(MAX_MESSAGE_TEXT, policy.maxMessageChars);
    effectiveMaxPayloadBytes = Math.min(MAX_EVENT_BYTES, policy.maxPayloadBytes);
    const configRef = resolved.networkCapture.config;
    configRef.captureRequestBodies =
      resolved.baseNetworkCapture.captureRequestBodies && policy.allowNetworkBodies;
    configRef.captureResponseBodies =
      resolved.baseNetworkCapture.captureResponseBodies && policy.allowNetworkBodies;
    configRef.maxRequestBodyBytes = Math.min(
      resolved.baseNetworkCapture.maxRequestBodyBytes,
      policy.maxPayloadBytes,
    );
    configRef.maxResponseBodyBytes = Math.min(
      resolved.baseNetworkCapture.maxResponseBodyBytes,
      policy.maxPayloadBytes,
    );
    configRef.excludedEndpoints = Array.from(
      new Set([...resolved.baseNetworkCapture.excludedEndpoints, ...policy.excludedEndpoints]),
    ).slice(0, 32);
    while (queue.length > resolved.queue.maxEvents || queueBytes > resolved.queue.maxBytes) {
      const removed = queue.shift();
      if (!removed) {
        queueBytes = 0;
        break;
      }
      queueBytes -= removed.bytes;
      droppedTotal += 1;
      pendingDropped += 1;
    }
    updateQueueStatus();
  }

  let currentStatus: ReactoCrownStatus = {
    state: "idle",
    sessionId: null,
    attempt: 0,
    maxAttempts: resolved.reconnect.maxAttempts,
    lastError: null,
    lastRejectionCode: null,
    reconnectDelayMs: null,
    queueSize: 0,
    queueBytes: 0,
    droppedEvents: 0,
    server: null,
  };

  const listeners = new Set<(status: ReactoCrownStatus) => void>();

  function notify(): void {
    const snapshot = cloneStatus(currentStatus);
    for (const listener of listeners) {
      try {
        listener(snapshot);
      } catch {
        // A listener must never break the SDK.
      }
    }
  }

  function updateStatus(patch: Partial<ReactoCrownStatus>): void {
    let changed = false;
    for (const key of Object.keys(patch) as Array<keyof ReactoCrownStatus>) {
      if (patch[key] !== currentStatus[key]) {
        changed = true;
        break;
      }
    }
    if (!changed) {
      return;
    }
    currentStatus = { ...currentStatus, ...patch };
    notify();
  }

  // ---- timers ----
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let handshakeTimer: ReturnType<typeof setTimeout> | null = null;
  let heartbeatTimer: ReturnType<typeof setTimeout> | null = null;

  function clearTimer(handle: ReturnType<typeof setTimeout> | null): null {
    if (handle !== null) {
      clearTimeout(handle);
    }
    return null;
  }

  function clearAllTimers(): void {
    flushTimer = clearTimer(flushTimer);
    reconnectTimer = clearTimer(reconnectTimer);
    handshakeTimer = clearTimer(handshakeTimer);
    heartbeatTimer = clearTimer(heartbeatTimer);
  }

  // ---- connection state ----
  let transport: Transport | null = null;
  let generation = 0;
  let seq = 0;
  let messageCounter = 0;
  let idCounter = 0;
  let attempt = 0;
  let reconnecting = false;
  let manualDisconnect = false;
  let pendingConnect: Deferred<void> | null = null;
  let lastServerMessageAt = 0;

  // ---- queue ----
  let queue: QueuedEvent[] = [];
  let queueBytes = 0;
  let droppedTotal = 0;
  let pendingDropped = 0;

  const extensions = new Map<string, ExtensionRecord>();
  const commands = new Map<string, CommandRecord>();
  const commandResponses = new Map<string, CommandResponsePayload>();
  const commandInFlight = new Set<string>();
  let commandRegistryRevision = 0;

  function nextId(prefix: string): string {
    idCounter += 1;
    const randomPart = Math.floor(clampRandom() * 0xffffff)
      .toString(36)
      .padStart(4, "0");
    return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}-${randomPart}`;
  }

  function clampRandom(): number {
    const value = resolved.random();
    if (!Number.isFinite(value)) {
      return 0.5;
    }
    return Math.min(0.999999, Math.max(0, value));
  }

  function now(): number {
    return Date.now();
  }

  function describeError(error: unknown, fallback: string): string {
    const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
    const clean = resolved.redactor.redactString(raw.trim());
    return truncateChars(clean.length > 0 ? clean : fallback, 240);
  }

  function currentCapabilities(): Capability[] {
    const combined = new Set<Capability>(resolved.capabilities);
    if (commands.size > 0) {
      combined.add("commands");
    }
    for (const record of extensions.values()) {
      for (const capability of record.extension.capabilities ?? []) {
        if ((CAPABILITIES as readonly string[]).includes(capability)) {
          combined.add(capability);
        }
      }
    }
    return Array.from(combined);
  }

  // ---- serialization / redaction of payloads ----
  function serializeArg(value: unknown): ReturnType<typeof safeSerialize> {
    return safeSerialize(value, {
      redactor: resolved.redactor,
      maxBytes: effectiveMaxPayloadBytes,
    });
  }

  function boundedText(value: string, maxChars: number): string {
    const markerLength = Array.from("…[truncated]").length;
    return truncateChars(value, Math.max(1, maxChars - markerLength));
  }

  function sanitizeLogPayload(input: {
    level?: LogLevel;
    message: string;
    source?: string;
    args?: unknown[];
    stack?: string;
  }): LogEntryPayload {
    const level = input.level ?? "info";
    const rawMessage =
      typeof input.message === "string" ? input.message : String(input.message ?? "");
    const redactedMessage = resolved.redactor.redactString(rawMessage);
    const message = boundedText(
      redactedMessage.length > 0 ? redactedMessage : "(empty log message)",
      effectiveMaxMessageChars,
    );
    const payload: LogEntryPayload = { level, message };
    if (typeof input.source === "string" && input.source.trim().length > 0) {
      payload.source = boundedText(resolved.redactor.redactString(input.source), MAX_SOURCE_TEXT);
    }
    if (input.stack) {
      payload.stack = boundedText(
        resolved.redactor.redactString(input.stack),
        effectiveMaxMessageChars,
      );
    }
    if (input.args && input.args.length > 0) {
      payload.args = input.args.slice(0, 20).map(serializeArg);
      // Re-check after serialization in case nested structures expanded.
      if (payload.args.length > 20) {
        payload.args = payload.args.slice(0, 20);
      }
    }
    return payload;
  }

  function buildEvent(type: "log.entry", payload: LogEntryPayload): Event;
  function buildEvent(type: "device.info", payload: DeviceInfoPayload): Event;
  function buildEvent(type: "state.snapshot", payload: StateSnapshotPayload): Event;
  function buildEvent(type: "state.update", payload: StateUpdatePayload): Event;
  function buildEvent(type: "storage.provider", payload: StorageProviderPayload): Event;
  function buildEvent(type: "query.integration", payload: QueryIntegrationPayload): Event;
  function buildEvent(type: "query.query", payload: QueryMetadataPayload): Event;
  function buildEvent(type: "query.mutation", payload: MutationMetadataPayload): Event;
  function buildEvent(type: "query.removed", payload: QueryRemovedPayload): Event;
  function buildEvent(type: "navigation.integration", payload: NavigationIntegrationPayload): Event;
  function buildEvent(type: "navigation.state", payload: NavigationStatePayload): Event;
  function buildEvent(type: "navigation.action", payload: NavigationActionPayload): Event;
  function buildEvent(type: "command.registry", payload: CommandRegistryPayload): Event;
  function buildEvent(
    type:
      | "log.entry"
      | "device.info"
      | "state.snapshot"
      | "state.update"
      | "storage.provider"
      | "query.integration"
      | "query.query"
      | "query.mutation"
      | "query.removed"
      | "navigation.integration"
      | "navigation.state"
      | "navigation.action"
      | "command.registry",
    payload:
      | LogEntryPayload
      | DeviceInfoPayload
      | StateSnapshotPayload
      | StateUpdatePayload
      | StorageProviderPayload
      | QueryIntegrationPayload
      | QueryMetadataPayload
      | MutationMetadataPayload
      | QueryRemovedPayload
      | NavigationIntegrationPayload
      | NavigationStatePayload
      | NavigationActionPayload
      | CommandRegistryPayload,
  ): Event {
    return {
      id: nextId("evt"),
      type,
      timestamp: now(),
      payload,
    } as Event;
  }

  function sanitizeStateValue(
    value: unknown,
    maxBytes: number,
  ): { value: JsonValue; truncated: boolean } {
    const serialized = safeSerialize(value, {
      redactor: resolved.redactor,
      maxDepth: 7,
      maxStringChars: Math.max(16, MAX_STATE_STRING_CHARS - TRUNCATION_MARKER_CHARS),
      maxArrayItems: 49,
      maxObjectKeys: 49,
      maxBytes,
    });
    const truncated = typeof serialized === "string" && serialized.startsWith("[Object truncated");
    return { value: serialized, truncated };
  }

  function sanitizeStateSnapshotPayload(input: StateSnapshotPayload): StateSnapshotPayload | null {
    if (!isValidStateId(input.storeId) || !isValidStateRevision(input.revision)) {
      return null;
    }
    const rawName = typeof input.name === "string" ? input.name : "";
    const cleanedName = boundedStateText(
      normalizeSingleLine(resolved.redactor.redactString(rawName)).trim(),
      MAX_STATE_NAME_CHARS,
    );
    if (cleanedName.length === 0) {
      return null;
    }
    const sanitizedSnapshot = sanitizeStateValue(input.snapshot, MAX_STATE_SNAPSHOT_BYTES);
    const allowedPaths: string[] = [];
    if (Array.isArray(input.allowedPaths)) {
      for (const candidate of input.allowedPaths) {
        if (typeof candidate !== "string") {
          continue;
        }
        const cleanPath = boundedStateText(
          resolved.redactor.redactString(candidate),
          MAX_STATE_PATH_CHARS,
        );
        if (
          isValidStatePath(cleanPath) &&
          !allowedPaths.includes(cleanPath) &&
          allowedPaths.length < MAX_STATE_ALLOWED_PATHS
        ) {
          allowedPaths.push(cleanPath);
        }
      }
    }
    const editable = Boolean(input.editable);
    return {
      storeId: input.storeId,
      name: cleanedName,
      revision: input.revision,
      snapshot: sanitizedSnapshot.value,
      editable,
      ...(allowedPaths.length > 0 ? { allowedPaths } : {}),
      truncated: Boolean(input.truncated) || sanitizedSnapshot.truncated,
    };
  }

  function sanitizeStateUpdatePayload(input: StateUpdatePayload): StateUpdatePayload | null {
    if (
      !isValidStateId(input.storeId) ||
      !isValidStateRevision(input.revision) ||
      !Array.isArray(input.changes)
    ) {
      return null;
    }
    const changes: StateChange[] = [];
    for (const candidate of input.changes.slice(0, MAX_STATE_CHANGES)) {
      if (!candidate || (candidate.kind !== "set" && candidate.kind !== "delete")) {
        continue;
      }
      if (typeof candidate.path !== "string") {
        continue;
      }
      const path = boundedStateText(
        resolved.redactor.redactString(candidate.path),
        MAX_STATE_PATH_CHARS,
      );
      if (!isValidStatePath(path)) {
        continue;
      }
      if (candidate.kind === "set") {
        if (!("value" in candidate) || candidate.value === undefined) {
          continue;
        }
        const sanitizedValue = sanitizeStateValue(candidate.value, MAX_STATE_VALUE_BYTES);
        const change: StateChange = { path, kind: "set", value: sanitizedValue.value };
        if (candidate.previous !== undefined) {
          change.previous = sanitizeStateValue(candidate.previous, MAX_STATE_VALUE_BYTES).value;
        }
        changes.push(change);
      } else {
        const change: StateChange = { path, kind: "delete" };
        if (candidate.previous !== undefined) {
          change.previous = sanitizeStateValue(candidate.previous, MAX_STATE_VALUE_BYTES).value;
        }
        changes.push(change);
      }
    }
    if (changes.length === 0) {
      return null;
    }
    return {
      storeId: input.storeId,
      revision: input.revision,
      changes,
    };
  }

  function buildNetworkEvent(
    type: "network.start" | "network.complete" | "network.failure" | "network.cancel",
    payload: unknown,
  ): Event {
    return {
      id: nextId("evt"),
      type,
      timestamp: now(),
      payload,
    } as Event;
  }

  function sanitizeDeviceInfo(payload: DeviceInfoPayload): DeviceInfoPayload {
    const result: DeviceInfoPayload = {};
    const fields: ReadonlyArray<[keyof DeviceInfoPayload, number]> = [
      ["appName", 128],
      ["appVersion", 64],
      ["platform", 32],
      ["deviceName", 128],
      ["osVersion", 64],
      ["runtimeVersion", 64],
    ];
    for (const [key, max] of fields) {
      const value = payload[key];
      if (typeof value === "string" && value.length > 0) {
        result[key] = truncateChars(resolved.redactor.redactString(value), max);
      }
    }
    return result;
  }

  // ---- queue ----
  function updateQueueStatus(): void {
    updateStatus({
      queueSize: queue.length,
      queueBytes,
      droppedEvents: droppedTotal,
    });
  }

  function pruneExpired(at: number): void {
    let changed = false;
    while (queue.length > 0) {
      const front = queue[0];
      if (!front || at - front.enqueuedAt <= resolved.queue.maxAgeMs) {
        break;
      }
      queue.shift();
      queueBytes -= front.bytes;
      droppedTotal += 1;
      pendingDropped += 1;
      changed = true;
    }
    if (changed) {
      updateQueueStatus();
    }
  }

  function enqueueEvent(event: Event): string | null {
    if (!enabled) {
      return null;
    }
    const bytes = utf8ByteLength(JSON.stringify(event));
    const at = now();
    pruneExpired(at);
    queue.push({ event, bytes, enqueuedAt: at });
    queueBytes += bytes;
    while (queue.length > resolved.queue.maxEvents || queueBytes > resolved.queue.maxBytes) {
      const removed = queue.shift();
      if (!removed) {
        break;
      }
      queueBytes -= removed.bytes;
      droppedTotal += 1;
      pendingDropped += 1;
    }
    updateQueueStatus();
    if (currentStatus.state === "connected") {
      if (queue.length >= resolved.batching.maxEvents || queueBytes >= resolved.batching.maxBytes) {
        flushAvailableBatches();
      } else {
        scheduleFlush(resolved.batching.intervalMs);
      }
    }
    return event.id;
  }

  function scheduleFlush(delayMs: number): void {
    if (!enabled || currentStatus.state !== "connected" || flushTimer !== null) {
      return;
    }
    flushTimer = setTimeout(() => {
      flushTimer = null;
      if (currentStatus.state === "connected") {
        flushAvailableBatches();
      }
    }, delayMs);
  }

  function flushAvailableBatches(): void {
    const activeTransport = transport;
    if (!enabled || currentStatus.state !== "connected" || !activeTransport) {
      return;
    }
    pruneExpired(now());
    if (queue.length === 0 && pendingDropped === 0) {
      return;
    }
    const batchLimit = 20;
    for (let batchIndex = 0; batchIndex < batchLimit; batchIndex += 1) {
      if (queue.length === 0 && pendingDropped === 0) {
        break;
      }
      const selected: QueuedEvent[] = [];
      let selectedBytes = 0;
      let batchDropped = pendingDropped;

      while (queue.length > 0) {
        const next = queue[0];
        if (!next) {
          break;
        }
        if (selected.length >= resolved.batching.maxEvents) {
          break;
        }
        if (selected.length > 0 && selectedBytes + next.bytes > resolved.batching.maxBytes) {
          break;
        }
        if (next.bytes > MAX_BATCH_BYTES) {
          queue.shift();
          queueBytes -= next.bytes;
          droppedTotal += 1;
          batchDropped += 1;
          continue;
        }
        selected.push(next);
        selectedBytes += next.bytes;
        queue.shift();
        queueBytes -= next.bytes;
      }

      if (selected.length === 0 && batchDropped === 0) {
        break;
      }

      seq += 1;
      const message: ClientMessage = {
        v: PROTOCOL_VERSION,
        type: "event.batch",
        id: nextId("batch"),
        timestamp: now(),
        payload: {
          seq,
          dropped: batchDropped,
          events: selected.map((item) => item.event),
        },
      };
      let encoded: string;
      try {
        encoded = serializeClientMessage(message);
      } catch {
        restoreBatch(selected, batchDropped);
        break;
      }
      if (utf8ByteLength(encoded) > MAX_FRAME_BYTES) {
        // Defensive: a batch that cannot fit a frame is dropped as a whole and
        // accounted for, rather than sending an oversized frame.
        droppedTotal += selected.length;
        batchDropped += selected.length;
        updateQueueStatus();
        continue;
      }
      try {
        activeTransport.send(encoded);
        pendingDropped = 0;
      } catch (error) {
        restoreBatch(selected, batchDropped);
        handleTransportFailure(error);
        return;
      }
      updateQueueStatus();
    }
    if (queue.length > 0 || pendingDropped > 0) {
      scheduleFlush(resolved.batching.intervalMs);
    }
  }

  function restoreBatch(selected: QueuedEvent[], dropped: number): void {
    for (let index = selected.length - 1; index >= 0; index -= 1) {
      const item = selected[index];
      if (!item) {
        continue;
      }
      queue.unshift(item);
      queueBytes += item.bytes;
    }
    pendingDropped = dropped;
    updateQueueStatus();
  }

  // ---- logging ----
  function pushLogEntry(input: LogEntryInput): void {
    if (!enabled) {
      return;
    }
    const payload = sanitizeLogPayload(input);
    enqueueEvent(buildEvent("log.entry", payload));
  }

  function log(level: LogLevel, message: string, ...args: unknown[]): void {
    if (!enabled) {
      return;
    }
    let stack: string | undefined;
    if (level === "error") {
      try {
        stack = new Error(message).stack;
      } catch {
        stack = undefined;
      }
    }
    pushLogEntry({ level, message, args, stack });
  }

  // ---- heartbeat ----
  function scheduleHeartbeat(): void {
    heartbeatTimer = clearTimer(heartbeatTimer);
    if (!enabled || currentStatus.state !== "connected" || !transport) {
      return;
    }
    const negotiation = currentStatus.server;
    if (!negotiation) {
      return;
    }
    const interval = Math.min(
      MAX_HEARTBEAT_TIMER_MS,
      Math.max(1000, negotiation.heartbeatIntervalMs),
    );
    heartbeatTimer = setTimeout(() => {
      heartbeatTimer = null;
      if (currentStatus.state !== "connected" || !transport) {
        return;
      }
      const timeout = Math.max(2000, negotiation.heartbeatTimeoutMs);
      if (now() - lastServerMessageAt >= timeout) {
        forceTransportFailure(transport, generation, "Server heartbeat timed out.", "retry");
        return;
      }
      const ping: ClientMessage = {
        v: PROTOCOL_VERSION,
        type: "control.ping",
        id: nextId("ping"),
        timestamp: now(),
        payload: { nonce: `hb-${++messageCounter}` },
      };
      try {
        transport.send(serializeClientMessage(ping));
      } catch (error) {
        forceTransportFailure(
          transport,
          generation,
          describeError(error, "Heartbeat failed."),
          "retry",
        );
        return;
      }
      scheduleHeartbeat();
    }, interval);
  }

  // ---- connection lifecycle ----
  type ReconnectKind = "retry" | "terminal";

  function detachTransport(target: Transport | null): void {
    if (!target) {
      return;
    }
    target.onOpen = undefined;
    target.onMessage = undefined;
    target.onClose = undefined;
    target.onError = undefined;
    try {
      target.close(1000, "client closing");
    } catch {
      // Ignore close failures on already closed transports.
    }
  }

  function rejectPendingConnect(error: Error): void {
    if (pendingConnect) {
      const pending = pendingConnect;
      pendingConnect = null;
      pending.reject(error);
    }
  }

  function resolvePendingConnect(): void {
    if (pendingConnect) {
      const pending = pendingConnect;
      pendingConnect = null;
      pending.resolve();
    }
  }

  function failTerminal(
    message: string,
    code: RejectionCode | null,
    state: "rejected" | "error",
    clearQueue: boolean,
  ): void {
    removeConsoleCapture();
    removeNetworkCapture();
    clearAllTimers();
    const oldTransport = transport;
    transport = null;
    detachTransport(oldTransport);
    generation += 1;
    if (clearQueue) {
      queue = [];
      queueBytes = 0;
      pendingDropped = 0;
    }
    updateStatus({
      state,
      sessionId: null,
      attempt: 0,
      lastError: message,
      lastRejectionCode: code,
      reconnectDelayMs: null,
      server: null,
      queueSize: queue.length,
      queueBytes,
      droppedEvents: droppedTotal,
    });
    rejectPendingConnect(new ReactoCrownError(message, code));
  }

  function computeReconnectDelay(nextAttempt: number): number {
    const { minDelayMs, maxDelayMs, jitter } = resolved.reconnect;
    const exponential = Math.min(maxDelayMs, minDelayMs * 2 ** Math.max(0, nextAttempt - 1));
    const factor = 1 - jitter + clampRandom() * jitter;
    return Math.max(0, Math.round(exponential * factor));
  }

  function handleConnectionLost(message: string): void {
    if (manualDisconnect) {
      return;
    }
    const wasTerminal = currentStatus.state === "rejected" || currentStatus.state === "error";
    if (wasTerminal) {
      return;
    }
    clearTimer(flushTimer);
    flushTimer = null;
    heartbeatTimer = clearTimer(heartbeatTimer);
    handshakeTimer = clearTimer(handshakeTimer);
    const oldTransport = transport;
    transport = null;
    detachTransport(oldTransport);
    generation += 1;

    const wasConnected = currentStatus.state === "connected";
    let nextAttempt: number;
    let delayIndex: number;
    if (wasConnected) {
      nextAttempt = 1;
      delayIndex = 1;
    } else {
      const current = Math.max(1, attempt);
      if (!resolved.reconnect.enabled || current >= resolved.reconnect.maxAttempts) {
        removeConsoleCapture();
        removeNetworkCapture();
        updateStatus({
          state: "error",
          sessionId: null,
          attempt: 0,
          lastError: message,
          lastRejectionCode: null,
          reconnectDelayMs: null,
          server: null,
        });
        rejectPendingConnect(new ReactoCrownError(message));
        return;
      }
      nextAttempt = current + 1;
      delayIndex = current;
    }
    if (!resolved.reconnect.enabled) {
      removeConsoleCapture();
      removeNetworkCapture();
      updateStatus({
        state: "error",
        sessionId: null,
        attempt: 0,
        lastError: message,
        lastRejectionCode: null,
        reconnectDelayMs: null,
        server: null,
      });
      rejectPendingConnect(new ReactoCrownError(message));
      return;
    }
    attempt = nextAttempt;
    reconnecting = true;
    const delay = computeReconnectDelay(delayIndex);
    updateStatus({
      state: "reconnecting",
      sessionId: null,
      attempt: nextAttempt,
      lastError: message,
      lastRejectionCode: null,
      reconnectDelayMs: delay,
      server: null,
    });
    reconnectTimer = clearTimer(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (!manualDisconnect && enabled) {
        startAttempt();
      }
    }, delay);
  }

  function handleTransportFailure(error: unknown): void {
    const message = describeError(error, "Connection failed.");
    if (transport) {
      forceTransportFailure(transport, generation, message, "retry");
    } else {
      handleConnectionLost(message);
    }
  }

  function forceTransportFailure(
    target: Transport,
    expectedGeneration: number,
    message: string,
    kind: ReconnectKind,
  ): void {
    if (target !== transport || expectedGeneration !== generation) {
      return;
    }
    if (kind === "terminal") {
      failTerminal(message, null, "error", false);
      return;
    }
    transport = null;
    detachTransport(target);
    handleConnectionLost(message);
  }

  function handleServerMessage(data: string): void {
    lastServerMessageAt = now();
    let message: ServerMessage;
    try {
      message = parseServerMessage(data);
    } catch {
      failTerminal("Server sent a message that does not match protocol v1.", null, "error", false);
      return;
    }
    switch (message.type) {
      case "control.welcome": {
        handshakeTimer = clearTimer(handshakeTimer);
        const payload = message.payload;
        seq = 0;
        attempt = 0;
        reconnecting = false;
        const negotiation: ServerNegotiation = {
          name: payload.server.name,
          version: payload.server.version,
          heartbeatIntervalMs: payload.heartbeatIntervalMs,
          heartbeatTimeoutMs: payload.heartbeatTimeoutMs,
          maxFrameBytes: payload.maxFrameBytes,
          maxBatchEvents: payload.maxBatchEvents,
          maxQueueEvents: payload.maxQueueEvents,
          capabilities: [...payload.capabilities],
        };
        lastServerMessageAt = now();
        commandResponses.clear();
        commandInFlight.clear();
        updateStatus({
          state: "connected",
          sessionId: payload.sessionId,
          attempt: 0,
          lastError: null,
          lastRejectionCode: null,
          reconnectDelayMs: null,
          server: negotiation,
        });
        notifyExtensionsConnected();
        if (commands.size > 0 || currentCapabilities().includes("commands")) {
          publishCommandRegistry();
        }
        resolvePendingConnect();
        flushAvailableBatches();
        scheduleHeartbeat();
        break;
      }
      case "control.ack":
      case "control.pong":
        break;
      case "control.capture_policy":
        applyCapturePolicy(message.payload);
        break;
      case "control.state_edit":
        dispatchExtensionAction({ type: "state.edit", payload: message.payload });
        break;
      case "control.state_resync":
        dispatchExtensionAction({ type: "state.resync", payload: message.payload });
        break;
      case "control.storage_request":
        dispatchExtensionAction(storageRequestToAction(message.payload));
        break;
      case "control.query_request":
        dispatchExtensionAction(queryRequestToAction(message.payload));
        break;
      case "control.command_request":
        handleCommandRequest(message.payload);
        break;
      case "control.rejected": {
        const payload = message.payload;
        failTerminal(payload.message, payload.code, "rejected", true);
        break;
      }
    }
  }

  function startAttempt(): void {
    if (!enabled || manualDisconnect) {
      return;
    }
    if (resolved.token.trim().length === 0) {
      failTerminal(
        "A pairing credential is required. Copy the development credential from ReactoCrown.",
        "invalid_handshake",
        "rejected",
        false,
      );
      return;
    }
    clearTimer(reconnectTimer);
    reconnectTimer = null;
    clearTimer(handshakeTimer);
    handshakeTimer = null;
    clearTimer(flushTimer);
    flushTimer = null;
    heartbeatTimer = clearTimer(heartbeatTimer);

    const oldTransport = transport;
    transport = null;
    detachTransport(oldTransport);

    generation += 1;
    const attemptGeneration = generation;
    if (attempt < 1) {
      attempt = 1;
    }
    updateStatus({
      state: reconnecting ? "reconnecting" : "connecting",
      sessionId: null,
      attempt,
      lastError: null,
      lastRejectionCode: null,
      reconnectDelayMs: null,
      server: null,
    });

    let nextTransport: Transport;
    try {
      nextTransport = resolved.transportFactory(resolved.url);
    } catch (error) {
      handleConnectionLost(describeError(error, "Could not create the WebSocket transport."));
      return;
    }
    transport = nextTransport;

    nextTransport.onOpen = () => {
      if (nextTransport !== transport || attemptGeneration !== generation) {
        return;
      }
      updateStatus({
        state: reconnecting ? "reconnecting" : "authenticating",
        attempt,
      });
      const hello: ClientMessage = {
        v: PROTOCOL_VERSION,
        type: "control.hello",
        id: nextId("hello"),
        timestamp: now(),
        payload: {
          protocolVersion: PROTOCOL_VERSION,
          client: { ...resolved.clientInfo },
          capabilities: currentCapabilities(),
          pairingToken: resolved.token,
        },
      };
      try {
        nextTransport.send(serializeClientMessage(hello));
      } catch (error) {
        forceTransportFailure(
          nextTransport,
          attemptGeneration,
          describeError(error, "Could not send the handshake."),
          "retry",
        );
        return;
      }
      handshakeTimer = setTimeout(() => {
        handshakeTimer = null;
        if (nextTransport === transport && attemptGeneration === generation) {
          forceTransportFailure(nextTransport, attemptGeneration, "Handshake timed out.", "retry");
        }
      }, resolved.handshakeTimeoutMs);
    };

    nextTransport.onMessage = (data) => {
      if (nextTransport !== transport || attemptGeneration !== generation) {
        return;
      }
      if (typeof data !== "string") {
        failTerminal("Server sent a non-text frame.", null, "error", false);
        return;
      }
      handleServerMessage(data);
    };

    nextTransport.onClose = (event) => {
      if (nextTransport !== transport || attemptGeneration !== generation) {
        return;
      }
      const reason =
        event.reason && event.reason.length > 0
          ? resolved.redactor.redactString(event.reason)
          : event.code === 1000
            ? "Connection closed."
            : `Connection closed (code ${event.code}).`;
      handleConnectionLost(truncateChars(reason, 240));
    };

    nextTransport.onError = (error) => {
      if (nextTransport !== transport || attemptGeneration !== generation) {
        return;
      }
      forceTransportFailure(
        nextTransport,
        attemptGeneration,
        describeError(error, "Connection failed."),
        "retry",
      );
    };

    try {
      nextTransport.connect();
    } catch (error) {
      forceTransportFailure(
        nextTransport,
        attemptGeneration,
        describeError(error, "Connection failed."),
        "retry",
      );
    }
  }

  let consoleTeardown: (() => void) | null = null;

  function installConsoleCapture(): void {
    if (!resolved.consoleCapture.enabled || consoleTeardown) {
      return;
    }
    consoleTeardown = registerConsoleCapture((method, args) => {
      if (!resolved.consoleCapture.levels.has(method)) {
        return;
      }
      pushLogEntry(consoleArgsToLog(method, args, resolved.redactor));
    });
  }

  function removeConsoleCapture(): void {
    if (consoleTeardown) {
      consoleTeardown();
      consoleTeardown = null;
    }
  }

  let networkTeardown: (() => void) | null = null;

  function installNetworkCapture(): void {
    if (!resolved.networkCapture.enabled || networkTeardown) {
      return;
    }
    networkTeardown = registerNetworkCapture({
      config: resolved.networkCapture.config,
      redactor: resolved.redactor,
      sink: {
        nextRequestId: () => nextId("req"),
        emitStart: (payload) => {
          enqueueEvent(buildNetworkEvent("network.start", payload));
        },
        emitComplete: (payload) => {
          enqueueEvent(buildNetworkEvent("network.complete", payload));
        },
        emitFailure: (payload) => {
          enqueueEvent(buildNetworkEvent("network.failure", payload));
        },
        emitCancel: (payload) => {
          enqueueEvent(buildNetworkEvent("network.cancel", payload));
        },
      },
    });
  }

  function removeNetworkCapture(): void {
    if (networkTeardown) {
      networkTeardown();
      networkTeardown = null;
    }
  }

  function connect(): Promise<void> {
    if (!enabled) {
      return Promise.resolve();
    }
    if (currentStatus.state === "connected") {
      return Promise.resolve();
    }
    if (pendingConnect) {
      return pendingConnect.promise;
    }
    manualDisconnect = false;
    attempt = 0;
    reconnecting = false;
    installConsoleCapture();
    installNetworkCapture();
    const pending = deferred<void>();
    pendingConnect = pending;
    clearTimer(reconnectTimer);
    reconnectTimer = null;
    startAttempt();
    return pending.promise;
  }

  function disconnect(): void {
    manualDisconnect = true;
    removeConsoleCapture();
    removeNetworkCapture();
    clearAllTimers();
    const oldTransport = transport;
    transport = null;
    detachTransport(oldTransport);
    generation += 1;
    attempt = 0;
    reconnecting = false;
    queue = [];
    queueBytes = 0;
    pendingDropped = 0;
    updateStatus({
      state: enabled ? "disconnected" : "disabled",
      sessionId: null,
      attempt: 0,
      lastError: null,
      lastRejectionCode: null,
      reconnectDelayMs: null,
      server: null,
      queueSize: 0,
      queueBytes: 0,
    });
    rejectPendingConnect(new ReactoCrownError("Disconnected."));
  }

  function flush(): Promise<void> {
    if (!enabled) {
      return Promise.resolve();
    }
    flushAvailableBatches();
    return Promise.resolve();
  }

  function subscribe(listener: (status: ReactoCrownStatus) => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function safeActionError(error: unknown, fallback: string): string {
    const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
    const normalized = normalizeSingleLine(raw).trim();
    const redacted = resolved.redactor.redactString(normalized);
    return boundedStateText(redacted.length > 0 ? redacted : fallback, 256);
  }

  function sendStateEditResult(payload: StateEditResultPayload): void {
    if (!enabled || currentStatus.state !== "connected" || !transport) {
      return;
    }
    const message: ClientMessage = {
      v: PROTOCOL_VERSION,
      type: "control.state_edit_result",
      id: nextId("result"),
      timestamp: now(),
      payload,
    };
    try {
      transport.send(serializeClientMessage(message));
    } catch (error) {
      handleTransportFailure(error);
    }
  }

  function publishCommandRegistry(): void {
    if (!enabled || currentStatus.state !== "connected") {
      return;
    }
    commandRegistryRevision += 1;
    const descriptors = Array.from(commands.values())
      .slice(0, 50)
      .map((record) => sanitizeCommandDescriptor(record.descriptor, resolved.redactor));
    const payload: CommandRegistryPayload = {
      registryRevision: commandRegistryRevision,
      capturedAtMs: now(),
      truncated: commands.size > descriptors.length,
      commands: descriptors,
    };
    enqueueEvent(buildEvent("command.registry", payload));
  }

  function cacheCommandResponse(payload: CommandResponsePayload): void {
    if (commandResponses.size >= 64 && !commandResponses.has(payload.requestId)) {
      const oldest = commandResponses.keys().next().value;
      if (typeof oldest === "string") {
        commandResponses.delete(oldest);
      }
    }
    commandResponses.set(payload.requestId, payload);
  }

  function sendCommandResponse(payload: CommandResponsePayload): void {
    if (!enabled || currentStatus.state !== "connected" || !transport) {
      return;
    }
    const message: ClientMessage = {
      v: PROTOCOL_VERSION,
      type: "control.command_response",
      id: nextId("cmd-res"),
      timestamp: now(),
      payload,
    };
    try {
      transport.send(serializeClientMessage(message));
    } catch (error) {
      handleTransportFailure(error);
    }
  }

  function handleCommandRequest(payload: CommandRequestPayload): void {
    if (!enabled || currentStatus.state !== "connected" || !transport) {
      return;
    }
    const sessionIdAtStart = currentStatus.sessionId;
    const requestId = payload.requestId;
    if (commandInFlight.has(requestId)) {
      return;
    }
    const cached = commandResponses.get(requestId);
    if (cached) {
      sendCommandResponse(cached);
      return;
    }
    commandInFlight.add(requestId);
    const startedAt = now();
    const finish = (response: CommandResponsePayload): void => {
      commandInFlight.delete(requestId);
      if (
        !enabled ||
        currentStatus.state !== "connected" ||
        !transport ||
        currentStatus.sessionId !== sessionIdAtStart
      ) {
        return;
      }
      cacheCommandResponse(response);
      sendCommandResponse(response);
    };
    const record = commands.get(payload.commandId);
    if (!record) {
      finish({
        requestId,
        commandId: payload.commandId,
        ok: false,
        error: buildCommandErrorMessage(
          "Command is not registered in the connected application.",
          "Command is not registered.",
          resolved.redactor,
        ),
        durationMs: Math.min(3_600_000, Math.max(0, now() - startedAt)),
      });
      return;
    }
    const validation = validateCommandParams(record.descriptor, payload.params);
    if (!validation.ok) {
      finish({
        requestId,
        commandId: payload.commandId,
        ok: false,
        error: buildCommandErrorMessage(
          validation.error,
          "Invalid command input.",
          resolved.redactor,
        ),
        durationMs: Math.min(3_600_000, Math.max(0, now() - startedAt)),
      });
      return;
    }
    const success = (result: unknown): void => {
      const sanitized = sanitizeCommandResult(result, resolved.redactor);
      finish({
        requestId,
        commandId: payload.commandId,
        ok: true,
        result: sanitized.value,
        resultTruncated: sanitized.truncated,
        durationMs: Math.min(3_600_000, Math.max(0, now() - startedAt)),
      });
    };
    const failure = (error: unknown): void => {
      finish({
        requestId,
        commandId: payload.commandId,
        ok: false,
        error: buildCommandErrorMessage(error, "Command failed.", resolved.redactor),
        durationMs: Math.min(3_600_000, Math.max(0, now() - startedAt)),
      });
    };
    try {
      const result = record.handler(validation.params);
      if (isThenable<unknown>(result)) {
        void Promise.resolve(result).then(success).catch(failure);
      } else {
        success(result);
      }
    } catch (error) {
      failure(error);
    }
  }

  function registerCommand(definition: CommandDefinition): () => void {
    if (!enabled) {
      return () => undefined;
    }
    const normalized = normalizeCommandDefinition(definition);
    const commandId = normalized.descriptor.id;
    if (commands.has(commandId)) {
      throw new Error(`Command "${commandId}" is already registered.`);
    }
    if (commands.size >= 50) {
      throw new Error("ReactoCrown supports at most 50 registered commands per application.");
    }
    const record: CommandRecord = normalized;
    commands.set(commandId, record);
    publishCommandRegistry();
    let removed = false;
    return () => {
      if (removed) {
        return;
      }
      removed = true;
      if (commands.get(commandId) === record) {
        commands.delete(commandId);
        publishCommandRegistry();
      }
    };
  }

  function storageRequestToAction(payload: StorageRequestPayload): ExtensionActionRequest {
    if (payload.operation === "list") {
      return {
        type: "storage.list",
        payload: {
          requestId: payload.requestId,
          providerId: payload.providerId,
          ...(payload.search !== undefined ? { search: payload.search } : {}),
          ...(payload.offset !== undefined ? { offset: payload.offset } : {}),
          ...(payload.limit !== undefined ? { limit: payload.limit } : {}),
        },
      };
    }
    if (payload.operation === "get") {
      return {
        type: "storage.get",
        payload: {
          requestId: payload.requestId,
          providerId: payload.providerId,
          key: payload.key ?? "",
        },
      };
    }
    return {
      type: "storage.mutate",
      payload: {
        requestId: payload.requestId,
        providerId: payload.providerId,
        operation: payload.operation,
        ...(payload.key !== undefined ? { key: payload.key } : {}),
        ...(payload.valueType !== undefined ? { valueType: payload.valueType } : {}),
        ...(payload.value !== undefined ? { value: payload.value } : {}),
      },
    };
  }

  function sendStorageResponse(payload: StorageResponsePayload): void {
    if (!enabled || currentStatus.state !== "connected" || !transport) {
      return;
    }
    const message: ClientMessage = {
      v: PROTOCOL_VERSION,
      type: "control.storage_response",
      id: nextId("storage-res"),
      timestamp: now(),
      payload,
    };
    try {
      transport.send(serializeClientMessage(message));
    } catch (error) {
      handleTransportFailure(error);
    }
  }

  function storageErrorResponse(
    action: ExtensionActionRequest,
    message: string,
  ): StorageResponsePayload | null {
    if (action.type === "storage.list") {
      return {
        requestId: action.payload.requestId,
        providerId: action.payload.providerId,
        operation: "list",
        ok: false,
        error: message,
      };
    }
    if (action.type === "storage.get") {
      return {
        requestId: action.payload.requestId,
        providerId: action.payload.providerId,
        operation: "get",
        ok: false,
        error: message,
      };
    }
    if (action.type === "storage.mutate") {
      return {
        requestId: action.payload.requestId,
        providerId: action.payload.providerId,
        operation: action.payload.operation,
        ok: false,
        error: message,
      };
    }
    return null;
  }

  function buildStorageResponse(
    action: ExtensionActionRequest,
    outcome: ExtensionActionOutcome | undefined,
  ): StorageResponsePayload | null {
    if (
      action.type !== "storage.list" &&
      action.type !== "storage.get" &&
      action.type !== "storage.mutate"
    ) {
      return null;
    }
    if (!outcome || outcome.ok !== true) {
      const rawError =
        outcome && outcome.ok === false && typeof outcome.error === "string"
          ? outcome.error
          : undefined;
      return storageErrorResponse(
        action,
        safeActionError(rawError, "Storage request was rejected."),
      );
    }
    if (action.type === "storage.list") {
      const page =
        outcome.list && outcome.list.providerId === action.payload.providerId
          ? sanitizeStorageListPage(outcome.list, resolved.redactor)
          : null;
      if (!page || page.providerId !== action.payload.providerId) {
        return storageErrorResponse(action, "Storage listing response was invalid.");
      }
      return {
        requestId: action.payload.requestId,
        providerId: action.payload.providerId,
        operation: "list",
        ok: true,
        list: page,
      };
    }
    if (action.type === "storage.get") {
      const item = outcome.item
        ? sanitizeStorageValueDetail(outcome.item, resolved.redactor, MAX_STORAGE_RESPONSE_BYTES)
        : null;
      if (!item) {
        return storageErrorResponse(action, "Storage value response was invalid.");
      }
      return {
        requestId: action.payload.requestId,
        providerId: action.payload.providerId,
        operation: "get",
        ok: true,
        item,
      };
    }
    if (typeof outcome.changed !== "boolean") {
      return storageErrorResponse(action, "Storage mutation result was invalid.");
    }
    return {
      requestId: action.payload.requestId,
      providerId: action.payload.providerId,
      operation: action.payload.operation,
      ok: true,
      changed: outcome.changed,
    };
  }

  function queryRequestToAction(payload: QueryRequestPayload): ExtensionActionRequest {
    if (payload.operation === "resync") {
      return { type: "query.resync", payload: { requestId: payload.requestId } };
    }
    if (payload.operation === "get_query") {
      return {
        type: "query.detail",
        payload: {
          requestId: payload.requestId,
          target: "query",
          targetId: payload.queryId ?? "",
        },
      };
    }
    if (payload.operation === "get_mutation") {
      return {
        type: "query.detail",
        payload: {
          requestId: payload.requestId,
          target: "mutation",
          targetId: payload.mutationId ?? "",
        },
      };
    }
    return {
      type: "query.action",
      payload: {
        requestId: payload.requestId,
        queryId: payload.queryId ?? "",
        action: payload.action ?? "refetch",
      },
    };
  }

  function sendQueryResponse(payload: QueryResponsePayload): void {
    if (!enabled || currentStatus.state !== "connected" || !transport) {
      return;
    }
    const message: ClientMessage = {
      v: PROTOCOL_VERSION,
      type: "control.query_response",
      id: nextId("query-res"),
      timestamp: now(),
      payload,
    };
    try {
      transport.send(serializeClientMessage(message));
    } catch (error) {
      handleTransportFailure(error);
    }
  }

  function queryErrorResponse(
    action: ExtensionActionRequest,
    message: string,
  ): QueryResponsePayload | null {
    const error = boundedQueryError(message, "Query inspection request was rejected.");
    if (action.type === "query.resync") {
      return {
        requestId: action.payload.requestId,
        operation: "resync",
        ok: false,
        error,
      };
    }
    if (action.type === "query.detail") {
      if (action.payload.target === "query") {
        return {
          requestId: action.payload.requestId,
          operation: "get_query",
          ok: false,
          queryId: action.payload.targetId,
          error,
        };
      }
      return {
        requestId: action.payload.requestId,
        operation: "get_mutation",
        ok: false,
        mutationId: action.payload.targetId,
        error,
      };
    }
    if (action.type === "query.action") {
      return {
        requestId: action.payload.requestId,
        operation: "action",
        ok: false,
        queryId: action.payload.queryId,
        action: action.payload.action,
        error,
      };
    }
    return null;
  }

  function boundedQueryError(raw: unknown, fallback: string): string {
    const message =
      typeof raw === "string" && raw.trim().length > 0
        ? raw
        : raw instanceof Error && raw.message.trim().length > 0
          ? raw.message
          : fallback;
    return buildQueryErrorMessage(message, fallback, resolved.redactor);
  }

  function buildQueryResponse(
    action: ExtensionActionRequest,
    outcome: ExtensionActionOutcome | undefined,
  ): QueryResponsePayload | null {
    if (
      action.type !== "query.resync" &&
      action.type !== "query.detail" &&
      action.type !== "query.action"
    ) {
      return null;
    }
    if (!outcome || outcome.ok !== true) {
      const rawError =
        outcome && outcome.ok === false && typeof outcome.error === "string"
          ? outcome.error
          : undefined;
      return queryErrorResponse(action, rawError ?? "Query inspection request was rejected.");
    }
    if (action.type === "query.resync") {
      return {
        requestId: action.payload.requestId,
        operation: "resync",
        ok: true,
      };
    }
    if (action.type === "query.detail") {
      if (action.payload.target === "query") {
        const detail = outcome.query
          ? sanitizeQueryDetailPayload(
              outcome.query,
              resolved.redactor,
              MAX_QUERY_RESPONSE_VALUE_BYTES,
            )
          : null;
        if (!detail || detail.queryId !== action.payload.targetId) {
          return queryErrorResponse(action, "Query detail response was invalid.");
        }
        return {
          requestId: action.payload.requestId,
          operation: "get_query",
          ok: true,
          queryId: action.payload.targetId,
          query: detail,
        };
      }
      const detail = outcome.mutation
        ? sanitizeMutationDetailPayload(
            outcome.mutation,
            resolved.redactor,
            MAX_QUERY_RESPONSE_VALUE_BYTES,
          )
        : null;
      if (!detail || detail.mutationId !== action.payload.targetId) {
        return queryErrorResponse(action, "Mutation detail response was invalid.");
      }
      return {
        requestId: action.payload.requestId,
        operation: "get_mutation",
        ok: true,
        mutationId: action.payload.targetId,
        mutation: detail,
      };
    }
    if (typeof outcome.changed !== "boolean") {
      return queryErrorResponse(action, "Query action result was invalid.");
    }
    return {
      requestId: action.payload.requestId,
      operation: "action",
      ok: true,
      queryId: action.payload.queryId,
      action: action.payload.action,
      changed: outcome.changed,
    };
  }

  function dispatchExtensionAction(action: ExtensionActionRequest): void {
    const isStorageAction =
      action.type === "storage.list" ||
      action.type === "storage.get" ||
      action.type === "storage.mutate";
    const isQueryAction =
      action.type === "query.resync" ||
      action.type === "query.detail" ||
      action.type === "query.action";
    const record = Array.from(extensions.values()).find(
      (candidate) =>
        !candidate.stopped &&
        candidate.extension.actions?.includes(action.type) === true &&
        typeof candidate.extension.handleAction === "function",
    );
    if (!record) {
      if (action.type === "state.edit") {
        sendStateEditResult({
          requestId: action.payload.requestId,
          storeId: action.payload.storeId,
          path: action.payload.path,
          ok: false,
          error: "State editing is not supported by this application.",
        });
      } else if (isStorageAction) {
        const response = storageErrorResponse(
          action,
          "Storage inspection is not supported by this application.",
        );
        if (response) {
          sendStorageResponse(response);
        }
      } else if (isQueryAction) {
        const response = queryErrorResponse(
          action,
          "Query inspection is not supported by this application.",
        );
        if (response) {
          sendQueryResponse(response);
        }
      }
      return;
    }
    let settled = false;
    const finish = (outcome: ExtensionActionOutcome | undefined): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (action.type === "state.resync") {
        return;
      }
      if (isStorageAction) {
        const response = buildStorageResponse(action, outcome);
        if (response) {
          sendStorageResponse(response);
        }
        return;
      }
      if (isQueryAction) {
        // Flush descriptors published by the handler before the correlated
        // response so live metadata reflects action results immediately.
        if (currentStatus.state === "connected") {
          flushAvailableBatches();
        }
        const response = buildQueryResponse(action, outcome);
        if (response) {
          sendQueryResponse(response);
        }
        return;
      }
      if (action.type !== "state.edit") {
        return;
      }
      // Send the state.update event produced by the handler before the result
      // so storage ordering stays coherent for an immediate UI refetch.
      if (currentStatus.state === "connected") {
        flushAvailableBatches();
      }
      const request = action.payload;
      if (outcome && outcome.ok === true) {
        const revision =
          typeof outcome.revision === "number" &&
          Number.isSafeInteger(outcome.revision) &&
          outcome.revision >= 1
            ? outcome.revision
            : undefined;
        sendStateEditResult({
          requestId: request.requestId,
          storeId: request.storeId,
          path: request.path,
          ok: true,
          ...(revision !== undefined ? { revision } : {}),
        });
      } else {
        const rawError =
          outcome && outcome.ok === false && typeof outcome.error === "string"
            ? outcome.error
            : undefined;
        sendStateEditResult({
          requestId: request.requestId,
          storeId: request.storeId,
          path: request.path,
          ok: false,
          error: safeActionError(rawError, "State edit was rejected."),
        });
      }
    };
    try {
      const handler = record.extension.handleAction;
      const result = handler
        ? handler.call(record.extension, action, record.context)
        : { ok: false, error: "Action handler missing." };
      if (isThenable<ExtensionActionOutcome>(result)) {
        void Promise.resolve(result)
          .then((outcome) => finish(outcome))
          .catch((error) => finish({ ok: false, error: safeActionError(error, "Action failed.") }));
      } else {
        finish(result);
      }
    } catch (error) {
      finish({ ok: false, error: safeActionError(error, "Action failed.") });
    }
  }

  function notifyExtensionsConnected(): void {
    for (const record of extensions.values()) {
      if (record.stopped) {
        continue;
      }
      try {
        record.extension.onConnect?.(record.context);
      } catch {
        // Extension connection hooks are isolated from the SDK.
      }
    }
  }

  function createExtensionContext(): ExtensionContext {
    return {
      clientInfo: { ...resolved.clientInfo },
      get capabilities() {
        return currentCapabilities();
      },
      status: () => cloneStatus(currentStatus),
      redaction: () => cloneExtensionRedactionPolicy(extensionRedactionPolicy),
      onRedactionChange: (listener) => {
        redactionListeners.add(listener);
        return () => {
          redactionListeners.delete(listener);
        };
      },
      publish: (event) => {
        if (!enabled) {
          return null;
        }
        if (event.type === "log.entry") {
          const payload = sanitizeLogPayload(event.payload);
          return enqueueEvent(buildEvent("log.entry", payload));
        }
        if (event.type === "device.info") {
          const payload = sanitizeDeviceInfo(event.payload);
          return enqueueEvent(buildEvent("device.info", payload));
        }
        if (event.type === "state.snapshot") {
          const payload = sanitizeStateSnapshotPayload(event.payload);
          if (!payload) {
            return null;
          }
          const built = buildEvent("state.snapshot", payload);
          if (utf8ByteLength(JSON.stringify(built)) > MAX_EVENT_BYTES) {
            return null;
          }
          return enqueueEvent(built);
        }
        if (event.type === "storage.provider") {
          const payload = sanitizeStorageProviderPayload(event.payload, resolved.redactor);
          if (!payload) {
            return null;
          }
          const built = buildEvent("storage.provider", payload);
          if (utf8ByteLength(JSON.stringify(built)) > MAX_EVENT_BYTES) {
            return null;
          }
          return enqueueEvent(built);
        }
        if (event.type === "query.integration") {
          const payload = sanitizeQueryIntegrationPayload(event.payload, resolved.redactor);
          if (!payload) {
            return null;
          }
          const built = buildEvent("query.integration", payload);
          if (utf8ByteLength(JSON.stringify(built)) > MAX_EVENT_BYTES) {
            return null;
          }
          return enqueueEvent(built);
        }
        if (event.type === "query.query") {
          const payload = sanitizeQueryMetadataPayload(event.payload, resolved.redactor);
          if (!payload) {
            return null;
          }
          const built = buildEvent("query.query", payload);
          if (utf8ByteLength(JSON.stringify(built)) > MAX_EVENT_BYTES) {
            return null;
          }
          return enqueueEvent(built);
        }
        if (event.type === "query.mutation") {
          const payload = sanitizeMutationMetadataPayload(event.payload, resolved.redactor);
          if (!payload) {
            return null;
          }
          const built = buildEvent("query.mutation", payload);
          if (utf8ByteLength(JSON.stringify(built)) > MAX_EVENT_BYTES) {
            return null;
          }
          return enqueueEvent(built);
        }
        if (event.type === "query.removed") {
          const payload = sanitizeQueryRemovedPayload(event.payload);
          if (!payload) {
            return null;
          }
          const built = buildEvent("query.removed", payload);
          if (utf8ByteLength(JSON.stringify(built)) > MAX_EVENT_BYTES) {
            return null;
          }
          return enqueueEvent(built);
        }
        if (event.type === "navigation.integration") {
          const payload = sanitizeNavigationIntegrationPayload(event.payload);
          if (!payload) {
            return null;
          }
          const built = buildEvent("navigation.integration", payload);
          if (utf8ByteLength(JSON.stringify(built)) > MAX_EVENT_BYTES) {
            return null;
          }
          return enqueueEvent(built);
        }
        if (event.type === "navigation.state") {
          const payload = sanitizeNavigationStatePayload(event.payload, resolved.redactor);
          if (!payload) {
            return null;
          }
          const built = buildEvent("navigation.state", payload);
          if (utf8ByteLength(JSON.stringify(built)) > MAX_EVENT_BYTES) {
            return null;
          }
          return enqueueEvent(built);
        }
        if (event.type === "navigation.action") {
          const payload = sanitizeNavigationActionPayload(event.payload, resolved.redactor);
          if (!payload) {
            return null;
          }
          const built = buildEvent("navigation.action", payload);
          if (utf8ByteLength(JSON.stringify(built)) > MAX_EVENT_BYTES) {
            return null;
          }
          return enqueueEvent(built);
        }
        const payload = sanitizeStateUpdatePayload(event.payload);
        if (!payload) {
          return null;
        }
        const built = buildEvent("state.update", payload);
        if (utf8ByteLength(JSON.stringify(built)) > MAX_EVENT_BYTES) {
          return null;
        }
        return enqueueEvent(built);
      },
      info: (message, ...args) => log("info", message, ...args),
    };
  }

  function teardownRecord(name: string, record: ExtensionRecord): void {
    if (record.stopped) {
      return;
    }
    if (extensions.get(name) === record) {
      extensions.delete(name);
    }
    record.stopped = true;
    try {
      if (typeof record.teardown === "function") {
        record.teardown();
      } else if (record.extension.stop) {
        void Promise.resolve(record.extension.stop()).catch(() => undefined);
      }
    } catch {
      // Extension teardown errors are isolated from the SDK.
    }
  }

  function use(extension: ReactoCrownExtension): () => void {
    if (!enabled) {
      return () => undefined;
    }
    if (!extension || typeof extension.name !== "string" || extension.name.trim().length === 0) {
      throw new Error("A ReactoCrown extension requires a non-empty name.");
    }
    const name = extension.name;
    if (extensions.has(name)) {
      throw new Error(`Extension "${name}" is already registered.`);
    }
    const capabilities = extension.capabilities ?? [];
    if (capabilities.length > 8) {
      throw new Error(`Extension "${name}" declares too many capabilities.`);
    }
    const seenCapabilities = new Set<string>();
    for (const capability of capabilities) {
      if (!(CAPABILITIES as readonly string[]).includes(capability)) {
        throw new Error(`Extension "${name}" declares an unknown capability.`);
      }
      if (seenCapabilities.has(capability)) {
        throw new Error(`Extension "${name}" declares a duplicate capability.`);
      }
      seenCapabilities.add(capability);
    }
    const actions = extension.actions ?? [];
    const seenActions = new Set<string>();
    for (const action of actions) {
      if (!(EXTENSION_ACTION_TYPES as readonly string[]).includes(action)) {
        throw new Error(`Extension "${name}" declares an unknown action.`);
      }
      if (seenActions.has(action)) {
        throw new Error(`Extension "${name}" declares a duplicate action.`);
      }
      seenActions.add(action);
      for (const existing of extensions.values()) {
        if (!existing.stopped && existing.extension.actions?.includes(action)) {
          throw new Error(
            `Action "${action}" is already registered by extension "${existing.extension.name}".`,
          );
        }
      }
    }
    if (actions.length > 0 && typeof extension.handleAction !== "function") {
      throw new Error(`Extension "${name}" declares actions without handleAction.`);
    }
    const context = createExtensionContext();
    const record: ExtensionRecord = { extension, context, stopped: false };
    extensions.set(name, record);
    try {
      const result = extension.start?.(context);
      if (isThenable<void | (() => void)>(result)) {
        void result
          .then((teardown) => {
            if (record.stopped) {
              if (typeof teardown === "function") {
                try {
                  teardown();
                } catch {
                  // Isolated teardown.
                }
              }
            } else if (typeof teardown === "function") {
              record.teardown = teardown;
            }
          })
          .catch(() => {
            if (!record.stopped && extensions.get(name) === record) {
              extensions.delete(name);
              record.stopped = true;
            }
          });
      } else if (typeof result === "function") {
        record.teardown = result;
      }
    } catch {
      if (extensions.get(name) === record) {
        extensions.delete(name);
      }
      record.stopped = true;
      return () => undefined;
    }
    if (currentStatus.state === "connected") {
      try {
        extension.onConnect?.(context);
      } catch {
        // Extension connection hooks are isolated from the SDK.
      }
    }
    return () => {
      teardownRecord(name, record);
    };
  }

  installConsoleCapture();

  const client: ReactoCrownClient = {
    get status() {
      return cloneStatus(currentStatus);
    },
    connect,
    disconnect,
    use,
    registerCommand,
    flush,
    subscribe,
    log,
    logEntry: pushLogEntry,
    trace: (message, ...args) => log("trace", message, ...args),
    debug: (message, ...args) => log("debug", message, ...args),
    info: (message, ...args) => log("info", message, ...args),
    warn: (message, ...args) => log("warning", message, ...args),
    error: (message, ...args) => log("error", message, ...args),
  };

  return client;
}
