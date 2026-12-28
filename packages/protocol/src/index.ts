/**
 * Canonical TypeScript wire types and strict validators for the ReactoCrown
 * protocol v1. The JSON Schema files in `schemas/v1/` and the fixtures in
 * `schemas/fixtures/` are shared with the Rust implementation.
 */

export const PROTOCOL_VERSION = 1 as const;

export const MAX_FRAME_BYTES = 48 * 1024 * 1024;
export const MAX_BATCH_BYTES = 40 * 1024 * 1024;
export const MAX_EVENT_BYTES = 32 * 1024 * 1024;
export const MAX_EVENTS_PER_BATCH = 100;
export const MAX_TEXT_CHARS = 8192;
export const MAX_ARGS = 20;
export const MAX_JSON_DEPTH = 8;
export const MAX_ID_CHARS = 64;
export const MAX_PAIRING_TOKEN_CHARS = 128;
export const MAX_SOURCE_CHARS = 128;
export const MAX_REJECTION_MESSAGE_CHARS = 512;
export const DEFAULT_HEARTBEAT_INTERVAL_MS = 15_000;
export const DEFAULT_HEARTBEAT_TIMEOUT_MS = 45_000;
export const DEFAULT_MAX_QUEUE_EVENTS = 500;

export const CAPABILITIES = [
  "logs",
  "network",
  "state",
  "storage",
  "queries",
  "navigation",
  "commands",
] as const;
export type Capability = (typeof CAPABILITIES)[number];

export const LOG_LEVELS = ["trace", "debug", "info", "warning", "error"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

export const NETWORK_TRANSPORTS = ["fetch", "xhr", "websocket"] as const;
export type NetworkTransport = (typeof NETWORK_TRANSPORTS)[number];

export const NETWORK_WEBSOCKET_OUTCOMES = ["closed", "failed"] as const;
export type NetworkWebSocketOutcome = (typeof NETWORK_WEBSOCKET_OUTCOMES)[number];

export const NETWORK_BODY_OMITTED_REASONS = [
  "capture_disabled",
  "empty",
  "too_large",
  "streaming",
  "unsupported",
  "read_error",
] as const;
export type NetworkBodyOmittedReason = (typeof NETWORK_BODY_OMITTED_REASONS)[number];

export const MAX_WELCOME_FRAME_BYTES = 1_048_576;
export const MAX_CAPTURE_POLICY_PAYLOAD_BYTES = 65_536;
export const MAX_NETWORK_URL_CHARS = 65_536;
export const MAX_NETWORK_HEADER_COUNT = 512;
export const MAX_NETWORK_HEADER_KEY_CHARS = 256;
export const MAX_NETWORK_HEADER_VALUE_CHARS = 65_536;
export const MAX_NETWORK_BODY_STRING_CHARS = MAX_EVENT_BYTES;
export const MAX_NETWORK_BODY_ITEMS = 1_000_000;
export const MAX_NETWORK_TIMING_MS = 3_600_000;
export const MAX_STATE_NAME_CHARS = 64;
export const MAX_STATE_PATH_CHARS = 256;
export const MAX_STATE_CHANGES = 50;
export const MAX_STATE_ALLOWED_PATHS = 16;
export const MAX_STATE_STRING_CHARS = 4096;
export const MAX_STATE_ITEMS = 50;
export const MAX_STATE_EDIT_ERROR_CHARS = 256;
export const MAX_STATE_EDIT_TEXT_CHARS = 1024;
export const MAX_SAFE_INTEGER = Number.MAX_SAFE_INTEGER;

export const MAX_STORAGE_KEY_CHARS = 256;
export const MAX_STORAGE_PROVIDER_NAME_CHARS = 64;
export const MAX_STORAGE_ALLOWED_KEYS = 64;
export const MAX_STORAGE_PAGE_LIMIT = 50;
export const MAX_STORAGE_PREVIEW_CHARS = 192;
export const MAX_STORAGE_SEARCH_CHARS = 128;
export const MAX_STORAGE_ERROR_CHARS = 256;
export const MAX_STORAGE_VALUE_STRING_CHARS = 32768;
export const MAX_STORAGE_WRITE_STRING_CHARS = 4096;
export const MAX_STORAGE_VALUE_ITEMS = 50;
export const MAX_STORAGE_KEY_OFFSET = 1_000_000;

export const STORAGE_ADAPTERS = ["mmkv", "async-storage"] as const;
export type StorageAdapter = (typeof STORAGE_ADAPTERS)[number];

export const STORAGE_SUPPORTED_TYPES = ["string", "number", "boolean", "buffer"] as const;
export type StorageSupportedType = (typeof STORAGE_SUPPORTED_TYPES)[number];

export const STORAGE_WRITABLE_TYPES = ["string", "number", "boolean"] as const;
export type StorageWritableType = (typeof STORAGE_WRITABLE_TYPES)[number];

export const STORAGE_VALUE_TYPES = [
  "string",
  "number",
  "boolean",
  "buffer",
  "unsupported",
] as const;
export type StorageValueType = (typeof STORAGE_VALUE_TYPES)[number];

export const STORAGE_OPERATIONS = ["list", "get", "add", "edit", "delete", "clear"] as const;
export type StorageOperation = (typeof STORAGE_OPERATIONS)[number];

export const STORAGE_UNSUPPORTED_REASONS = [
  "unreadable",
  "unsupported_type",
  "read_error",
] as const;
export type StorageUnsupportedReason = (typeof STORAGE_UNSUPPORTED_REASONS)[number];

export const STATE_CHANGE_KINDS = ["set", "delete"] as const;
export type StateChangeKind = (typeof STATE_CHANGE_KINDS)[number];

export const MAX_QUERY_KEY_STRING_CHARS = 1024;
export const MAX_QUERY_KEY_ITEMS = 32;
export const MAX_QUERY_VALUE_STRING_CHARS = 32768;
export const MAX_QUERY_VALUE_ITEMS = 50;
export const MAX_QUERY_ERROR_CHARS = 256;
export const MAX_QUERY_OBSERVERS = 64;
export const MAX_QUERY_FAILURE_COUNT = 1_000_000;

export const QUERY_STATUSES = ["pending", "error", "success"] as const;
export type QueryStatus = (typeof QUERY_STATUSES)[number];

export const QUERY_FETCH_STATUSES = ["fetching", "paused", "idle"] as const;
export type QueryFetchStatus = (typeof QUERY_FETCH_STATUSES)[number];

export const QUERY_MUTATION_STATUSES = ["idle", "pending", "success", "error"] as const;
export type QueryMutationStatus = (typeof QUERY_MUTATION_STATUSES)[number];

export const QUERY_ACTIONS = ["refetch", "invalidate", "reset", "remove"] as const;
export type QueryAction = (typeof QUERY_ACTIONS)[number];

export const QUERY_OPERATIONS = ["resync", "get_query", "get_mutation", "action"] as const;
export type QueryOperation = (typeof QUERY_OPERATIONS)[number];

export const QUERY_REMOVED_KINDS = ["query", "mutation"] as const;
export type QueryRemovedKind = (typeof QUERY_REMOVED_KINDS)[number];

export const QUERY_NETWORK_MODES = ["online", "always", "offlineFirst"] as const;
export type QueryNetworkMode = (typeof QUERY_NETWORK_MODES)[number];

export const MAX_NAVIGATION_NODES = 200;
export const MAX_NAVIGATION_DEPTH = 16;
export const MAX_NAVIGATION_NAME_CHARS = 128;
export const MAX_NAVIGATION_PATH_CHARS = 512;
export const MAX_NAVIGATION_LABEL_CHARS = 256;
export const MAX_NAVIGATION_PARAM_STRING_CHARS = 1024;
export const MAX_NAVIGATION_PARAM_ITEMS = 32;
export const MAX_NAVIGATION_STACK_DEPTH = 64;

export const NAVIGATION_PROVIDERS = ["expo-router", "react-navigation"] as const;
export type NavigationProvider = (typeof NAVIGATION_PROVIDERS)[number];

export const NAVIGATION_NODE_KINDS = ["navigator", "screen"] as const;
export type NavigationNodeKind = (typeof NAVIGATION_NODE_KINDS)[number];

export const NAVIGATION_NAVIGATOR_TYPES = ["root", "stack", "tabs", "drawer", "other"] as const;
export type NavigationNavigatorType = (typeof NAVIGATION_NAVIGATOR_TYPES)[number];

export const NAVIGATION_ACTION_KINDS = ["initial", "route_change", "back"] as const;
export type NavigationActionKind = (typeof NAVIGATION_ACTION_KINDS)[number];

export const MAX_COMMAND_REGISTRY_COMMANDS = 50;
export const MAX_COMMAND_PARAMETERS = 16;
export const MAX_COMMAND_ID_CHARS = 64;
export const MAX_COMMAND_NAME_CHARS = 64;
export const MAX_COMMAND_DESCRIPTION_CHARS = 256;
export const MAX_COMMAND_PARAM_NAME_CHARS = 32;
export const MAX_COMMAND_PARAM_LABEL_CHARS = 64;
export const MAX_COMMAND_PARAM_OPTIONS = 32;
export const MAX_COMMAND_PARAM_OPTION_CHARS = 64;
export const MAX_COMMAND_SHORTCUT_CHARS = 32;
export const MAX_COMMAND_PARAM_VALUE_CHARS = 1024;
export const MAX_COMMAND_RESULT_STRING_CHARS = 4096;
export const MAX_COMMAND_RESULT_ITEMS = 50;
export const MAX_COMMAND_RESULT_BYTES = 16 * 1024;
export const MAX_COMMAND_ERROR_CHARS = 256;
export const MAX_COMMAND_DURATION_MS = 3_600_000;

export const COMMAND_PARAMETER_TYPES = ["string", "number", "boolean", "select"] as const;
export type CommandParameterType = (typeof COMMAND_PARAMETER_TYPES)[number];

export const REJECTION_CODES = [
  "unauthorized",
  "unsupported_protocol",
  "invalid_handshake",
  "malformed",
  "rate_limited",
  "frame_too_large",
  "server_busy",
  "queue_overflow",
] as const;
export type RejectionCode = (typeof REJECTION_CODES)[number];

export type ProtocolErrorCode = "frame_too_large" | "unsupported_protocol" | "malformed";

export class ProtocolValidationError extends Error {
  readonly code: ProtocolErrorCode;

  constructor(code: ProtocolErrorCode, message: string) {
    super(message);
    this.name = "ProtocolValidationError";
    this.code = code;
  }
}

export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export interface ClientMetadata {
  name: string;
  version: string;
  platform?: string;
  deviceName?: string;
  deviceId?: string;
  appName?: string;
  appVersion?: string;
  osVersion?: string;
  runtimeVersion?: string;
}

export interface HelloPayload {
  protocolVersion: typeof PROTOCOL_VERSION;
  client: ClientMetadata;
  capabilities: Capability[];
  pairingToken: string;
  resumeToken?: string;
}

export interface LogEntryPayload {
  level: LogLevel;
  message: string;
  source?: string;
  args?: JsonValue[];
  stack?: string;
}

export interface DeviceInfoPayload {
  appName?: string;
  appVersion?: string;
  platform?: string;
  deviceName?: string;
  osVersion?: string;
  runtimeVersion?: string;
}

export interface NetworkBody {
  value: JsonValue;
  bytes?: number;
  truncated?: boolean;
}

export interface NetworkTiming {
  dnsMs?: number;
  connectMs?: number;
  tlsMs?: number;
  waitingMs?: number;
  downloadMs?: number;
}

export interface NetworkStartPayload {
  requestId: string;
  method: HttpMethod;
  url: string;
  transport: NetworkTransport;
  requestHeaders?: Record<string, string>;
  requestBody?: NetworkBody;
  requestBodyOmitted?: NetworkBodyOmittedReason;
  requestSizeBytes?: number;
}

export interface NetworkCompletePayload {
  requestId: string;
  status: number;
  statusText?: string;
  durationMs: number;
  responseHeaders?: Record<string, string>;
  responseBody?: NetworkBody;
  responseBodyOmitted?: NetworkBodyOmittedReason;
  requestSizeBytes?: number;
  responseSizeBytes?: number;
  timing?: NetworkTiming;
}

export interface NetworkFailurePayload {
  requestId: string;
  durationMs?: number;
  errorMessage: string;
  timedOut?: boolean;
}

export interface NetworkCancelPayload {
  requestId: string;
  durationMs?: number;
  reason?: string;
}

export interface NetworkWebSocketStartPayload {
  requestId: string;
  url: string;
}

export interface NetworkWebSocketOpenPayload {
  requestId: string;
}

export interface NetworkWebSocketEndPayload {
  requestId: string;
  outcome: NetworkWebSocketOutcome;
  closeCode?: number;
}

export interface StateSnapshotPayload {
  storeId: string;
  name: string;
  revision: number;
  snapshot: JsonValue;
  editable?: boolean;
  allowedPaths?: string[];
  truncated?: boolean;
}

export interface StateChange {
  path: string;
  kind: StateChangeKind;
  previous?: JsonValue;
  value?: JsonValue;
}

export interface StateUpdatePayload {
  storeId: string;
  revision: number;
  changes: StateChange[];
}

export interface StateEditPayload {
  requestId: string;
  storeId: string;
  path: string;
  value: JsonValue;
  expectedRevision?: number;
}

export interface StateResyncPayload {
  requestId: string;
  storeId?: string;
}

export interface StateEditResultPayload {
  requestId: string;
  storeId: string;
  path: string;
  ok: boolean;
  error?: string;
  revision?: number;
}

export interface StorageProviderPayload {
  providerId: string;
  name: string;
  adapter: StorageAdapter;
  readableTypes: StorageSupportedType[];
  writableTypes: StorageWritableType[];
  mutationsEnabled: boolean;
  allowedKeys: string[];
  canAdd: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canClear: boolean;
}

export interface StorageKeyRow {
  key: string;
  type: StorageValueType;
  sizeBytes: number;
  preview: string;
  truncated: boolean;
  unsupportedReason?: StorageUnsupportedReason;
}

export interface StorageValueDetail extends StorageKeyRow {
  value: JsonValue;
}

export interface StorageListPage {
  providerId: string;
  keys: StorageKeyRow[];
  totalKeys: number;
  matchedKeys: number;
  scannedKeys: number;
  hasMore: boolean;
  nextOffset?: number;
  keysTruncated: boolean;
  refreshedAtMs: number;
}

export interface StorageRequestPayload {
  requestId: string;
  providerId: string;
  operation: StorageOperation;
  search?: string;
  offset?: number;
  limit?: number;
  key?: string;
  valueType?: StorageWritableType;
  value?: JsonValue;
}

export interface StorageResponsePayload {
  requestId: string;
  providerId: string;
  operation: StorageOperation;
  ok: boolean;
  error?: string;
  list?: StorageListPage;
  item?: StorageValueDetail;
  changed?: boolean;
}

export interface QueryIntegrationPayload {
  actions: QueryAction[];
  queriesTruncated: boolean;
  mutationsTruncated: boolean;
}

export interface QueryMetadataPayload {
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
}

export interface MutationMetadataPayload {
  mutationId: string;
  mutationKey?: JsonValue;
  status: QueryMutationStatus;
  paused: boolean;
  submittedAt: number;
  failureCount: number;
  hasVariables: boolean;
  hasData: boolean;
  hasError: boolean;
}

export interface QueryRemovedPayload {
  kind: QueryRemovedKind;
  targetId: string;
}

export interface QueryConfigSummary {
  staleTimeMs?: number;
  gcTimeMs?: number;
  retry?: number;
  refetchOnWindowFocus?: boolean;
  networkMode?: QueryNetworkMode;
}

export interface QueryDetail extends QueryMetadataPayload {
  data: JsonValue;
  dataTruncated: boolean;
  dataBytes: number;
  error: JsonValue;
  errorTruncated: boolean;
  config: QueryConfigSummary;
  capturedAtMs: number;
}

export interface MutationDetail extends MutationMetadataPayload {
  variables: JsonValue;
  variablesTruncated: boolean;
  variablesBytes: number;
  data: JsonValue;
  dataTruncated: boolean;
  dataBytes: number;
  error: JsonValue;
  errorTruncated: boolean;
  capturedAtMs: number;
}

export interface QueryRequestPayload {
  requestId: string;
  operation: QueryOperation;
  queryId?: string;
  mutationId?: string;
  action?: QueryAction;
}

export interface QueryResponsePayload {
  requestId: string;
  operation: QueryOperation;
  ok: boolean;
  error?: string;
  queryId?: string;
  mutationId?: string;
  action?: QueryAction;
  query?: QueryDetail;
  mutation?: MutationDetail;
  changed?: boolean;
}

export interface NavigationIntegrationPayload {
  provider: NavigationProvider;
  hierarchy: boolean;
  stack: boolean;
  tabs: boolean;
  params: boolean;
}

export interface NavigationNodePayload {
  nodeId: string;
  parentId?: string;
  kind: NavigationNodeKind;
  navigatorType?: NavigationNavigatorType;
  name: string;
  path?: string;
  depth: number;
  active: boolean;
  stackIndex?: number;
  tabIndex?: number;
  params?: JsonValue;
  paramsTruncated: boolean;
}

export interface NavigationStatePayload {
  stateRevision: number;
  currentRouteId: string;
  previousRouteId?: string;
  capturedAtMs: number;
  routesTruncated: boolean;
  nodes: NavigationNodePayload[];
}

export interface NavigationActionPayload {
  actionId: string;
  kind: NavigationActionKind;
  fromLabel?: string;
  fromPath?: string;
  toLabel: string;
  toPath?: string;
  toRouteId: string;
  stackDepth?: number;
  timestampMs: number;
}

export interface CommandParameterDescriptor {
  name: string;
  label: string;
  type: CommandParameterType;
  required: boolean;
  description?: string;
  options?: string[];
}

export interface CommandDescriptor {
  id: string;
  name: string;
  description: string;
  parameters: CommandParameterDescriptor[];
  destructive: boolean;
  mutating: boolean;
  shortcut?: string;
}

export interface CommandRegistryPayload {
  registryRevision: number;
  capturedAtMs: number;
  truncated: boolean;
  commands: CommandDescriptor[];
}

export interface CommandRequestPayload {
  requestId: string;
  commandId: string;
  params: Record<string, JsonValue>;
}

export interface CommandResponsePayload {
  requestId: string;
  commandId: string;
  ok: boolean;
  result?: JsonValue;
  resultTruncated?: boolean;
  error?: string;
  durationMs?: number;
}

export interface CapturePolicyPayload {
  maxMessageChars: number;
  maxQueueEvents: number;
  maxPayloadBytes: number;
  excludedEndpoints: string[];
  allowNetworkBodies: boolean;
}

export type Event =
  | {
      id: string;
      type: "log.entry";
      timestamp: number;
      payload: LogEntryPayload;
    }
  | {
      id: string;
      type: "device.info";
      timestamp: number;
      payload: DeviceInfoPayload;
    }
  | {
      id: string;
      type: "network.start";
      timestamp: number;
      payload: NetworkStartPayload;
    }
  | {
      id: string;
      type: "network.complete";
      timestamp: number;
      payload: NetworkCompletePayload;
    }
  | {
      id: string;
      type: "network.failure";
      timestamp: number;
      payload: NetworkFailurePayload;
    }
  | {
      id: string;
      type: "network.cancel";
      timestamp: number;
      payload: NetworkCancelPayload;
    }
  | {
      id: string;
      type: "network.websocket.start";
      timestamp: number;
      payload: NetworkWebSocketStartPayload;
    }
  | {
      id: string;
      type: "network.websocket.open";
      timestamp: number;
      payload: NetworkWebSocketOpenPayload;
    }
  | {
      id: string;
      type: "network.websocket.end";
      timestamp: number;
      payload: NetworkWebSocketEndPayload;
    }
  | {
      id: string;
      type: "state.snapshot";
      timestamp: number;
      payload: StateSnapshotPayload;
    }
  | {
      id: string;
      type: "state.update";
      timestamp: number;
      payload: StateUpdatePayload;
    }
  | {
      id: string;
      type: "storage.provider";
      timestamp: number;
      payload: StorageProviderPayload;
    }
  | {
      id: string;
      type: "query.integration";
      timestamp: number;
      payload: QueryIntegrationPayload;
    }
  | {
      id: string;
      type: "query.query";
      timestamp: number;
      payload: QueryMetadataPayload;
    }
  | {
      id: string;
      type: "query.mutation";
      timestamp: number;
      payload: MutationMetadataPayload;
    }
  | {
      id: string;
      type: "query.removed";
      timestamp: number;
      payload: QueryRemovedPayload;
    }
  | {
      id: string;
      type: "navigation.integration";
      timestamp: number;
      payload: NavigationIntegrationPayload;
    }
  | {
      id: string;
      type: "navigation.state";
      timestamp: number;
      payload: NavigationStatePayload;
    }
  | {
      id: string;
      type: "navigation.action";
      timestamp: number;
      payload: NavigationActionPayload;
    }
  | {
      id: string;
      type: "command.registry";
      timestamp: number;
      payload: CommandRegistryPayload;
    };

export interface EventBatchPayload {
  seq: number;
  events: Event[];
  dropped?: number;
}

export interface PingPayload {
  nonce?: string;
}

export type ClientMessage =
  | {
      v: typeof PROTOCOL_VERSION;
      type: "control.hello";
      id: string;
      timestamp: number;
      payload: HelloPayload;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: "event.batch";
      id: string;
      timestamp: number;
      payload: EventBatchPayload;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: "control.ping";
      id: string;
      timestamp: number;
      payload: PingPayload;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: "control.state_edit_result";
      id: string;
      timestamp: number;
      payload: StateEditResultPayload;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: "control.storage_response";
      id: string;
      timestamp: number;
      payload: StorageResponsePayload;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: "control.query_response";
      id: string;
      timestamp: number;
      payload: QueryResponsePayload;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: "control.command_response";
      id: string;
      timestamp: number;
      payload: CommandResponsePayload;
    };

export interface ServerInfo {
  name: string;
  version: string;
}

export interface WelcomePayload {
  sessionId: string;
  protocolVersion: typeof PROTOCOL_VERSION;
  server: ServerInfo;
  heartbeatIntervalMs: number;
  heartbeatTimeoutMs: number;
  maxFrameBytes: number;
  maxBatchEvents: number;
  maxQueueEvents: number;
  resume: boolean;
  resumeToken?: string;
  capabilities: Capability[];
}

export interface AckPayload {
  ref: string;
  seq: number;
  accepted: number;
  rejected: number;
  duplicates: number;
  dropped: number;
}

export interface PongPayload {
  ref: string;
  nonce?: string;
}

export interface RejectedPayload {
  code: RejectionCode;
  message: string;
  retryAfterMs?: number;
}

export type ServerMessage =
  | {
      v: typeof PROTOCOL_VERSION;
      type: "control.welcome";
      id: string;
      timestamp: number;
      payload: WelcomePayload;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: "control.ack";
      id: string;
      timestamp: number;
      payload: AckPayload;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: "control.pong";
      id: string;
      timestamp: number;
      payload: PongPayload;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: "control.rejected";
      id: string;
      timestamp: number;
      payload: RejectedPayload;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: "control.state_edit";
      id: string;
      timestamp: number;
      payload: StateEditPayload;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: "control.state_resync";
      id: string;
      timestamp: number;
      payload: StateResyncPayload;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: "control.storage_request";
      id: string;
      timestamp: number;
      payload: StorageRequestPayload;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: "control.query_request";
      id: string;
      timestamp: number;
      payload: QueryRequestPayload;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: "control.command_request";
      id: string;
      timestamp: number;
      payload: CommandRequestPayload;
    }
  | {
      v: typeof PROTOCOL_VERSION;
      type: "control.capture_policy";
      id: string;
      timestamp: number;
      payload: CapturePolicyPayload;
    };

type UnknownRecord = Record<string, unknown>;

function malformed(message: string): never {
  throw new ProtocolValidationError("malformed", message);
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireRecord(value: unknown, context: string): UnknownRecord {
  if (!isRecord(value)) {
    malformed(`${context} must be an object.`);
  }
  return value;
}

const encoder = new TextEncoder();

export function utf8ByteLength(value: string): number {
  return encoder.encode(value).length;
}

function charLength(value: string): number {
  return Array.from(value).length;
}

function hasExactKeys(
  record: UnknownRecord,
  required: readonly string[],
  optional: readonly string[] = [],
): boolean {
  const keys = Object.keys(record);
  const allowed = new Set([...required, ...optional]);
  return required.every((key) => key in record) && keys.every((key) => allowed.has(key));
}

function assertExactKeys(
  record: UnknownRecord,
  required: readonly string[],
  optional: readonly string[],
  context: string,
): void {
  if (!hasExactKeys(record, required, optional)) {
    malformed(`${context} has missing or unexpected fields.`);
  }
}

function isBoundedString(value: unknown, minChars: number, maxChars: number): value is string {
  return (
    typeof value === "string" && charLength(value) >= minChars && charLength(value) <= maxChars
  );
}

function isId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    charLength(value) >= 1 &&
    charLength(value) <= MAX_ID_CHARS &&
    /^[A-Za-z0-9._:-]+$/.test(value)
  );
}

function isTimestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isIntegerInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
}

function isCapability(value: unknown): value is Capability {
  return typeof value === "string" && (CAPABILITIES as readonly string[]).includes(value);
}

function isLogLevel(value: unknown): value is LogLevel {
  return typeof value === "string" && (LOG_LEVELS as readonly string[]).includes(value);
}

function isRejectionCode(value: unknown): value is RejectionCode {
  return typeof value === "string" && (REJECTION_CODES as readonly string[]).includes(value);
}

function validateCapabilityList(value: unknown): asserts value is Capability[] {
  if (!Array.isArray(value) || value.length > 8) {
    malformed("capabilities must be an array of at most 8 known capabilities.");
  }
  const seen = new Set<string>();
  for (const item of value) {
    if (!isCapability(item)) {
      malformed("Unknown capability.");
    }
    if (seen.has(item)) {
      malformed("Duplicate capability.");
    }
    seen.add(item);
  }
}

const CLIENT_METADATA_REQUIRED = ["name", "version"] as const;
const CLIENT_METADATA_OPTIONAL = [
  "platform",
  "deviceName",
  "deviceId",
  "appName",
  "appVersion",
  "osVersion",
  "runtimeVersion",
] as const;

function validateClientMetadata(value: unknown): asserts value is ClientMetadata {
  const record = requireRecord(value, "client metadata");
  assertExactKeys(record, CLIENT_METADATA_REQUIRED, CLIENT_METADATA_OPTIONAL, "client metadata");
  if (!isBoundedString(record.name, 1, 64) || !isBoundedString(record.version, 1, 32)) {
    malformed("client name or version is invalid.");
  }
  const bounded: ReadonlyArray<[string, number]> = [
    ["platform", 32],
    ["deviceName", 128],
    ["deviceId", 128],
    ["appName", 128],
    ["appVersion", 64],
    ["osVersion", 64],
    ["runtimeVersion", 64],
  ];
  for (const [key, max] of bounded) {
    const candidate = record[key];
    if (candidate !== undefined && !isBoundedString(candidate, 1, max)) {
      malformed(`client ${key} is invalid.`);
    }
  }
}

function validateJsonValue(value: unknown, depth: number): void {
  if (depth > MAX_JSON_DEPTH) {
    malformed("Structured JSON exceeds the maximum nesting depth.");
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      validateJsonValue(item, depth + 1);
    }
    return;
  }
  if (isRecord(value)) {
    for (const item of Object.values(value)) {
      validateJsonValue(item, depth + 1);
    }
  }
}

const EVENT_PAYLOAD_KEYS = {
  log: ["level", "message"] as const,
  logOptional: ["source", "args", "stack"] as const,
  deviceRequired: [] as const,
  deviceOptional: [
    "appName",
    "appVersion",
    "platform",
    "deviceName",
    "osVersion",
    "runtimeVersion",
  ] as const,
};

function validateLogPayload(value: unknown): asserts value is LogEntryPayload {
  const record = requireRecord(value, "log.entry payload");
  assertExactKeys(
    record,
    EVENT_PAYLOAD_KEYS.log,
    EVENT_PAYLOAD_KEYS.logOptional,
    "log.entry payload",
  );
  if (!isLogLevel(record.level)) {
    malformed("Unknown log level.");
  }
  if (!isBoundedString(record.message, 1, MAX_TEXT_CHARS)) {
    malformed("Log message is empty or too long.");
  }
  if (record.source !== undefined && !isBoundedString(record.source, 1, MAX_SOURCE_CHARS)) {
    malformed("Log source is invalid.");
  }
  if (record.stack !== undefined && !isBoundedString(record.stack, 1, MAX_TEXT_CHARS)) {
    malformed("Log stack is invalid.");
  }
  if (record.args !== undefined) {
    if (!Array.isArray(record.args) || record.args.length > MAX_ARGS) {
      malformed("Log arguments are invalid.");
    }
    for (const arg of record.args) {
      validateJsonValue(arg, 0);
    }
  }
}

function validateDeviceInfoPayload(value: unknown): asserts value is DeviceInfoPayload {
  const record = requireRecord(value, "device.info payload");
  assertExactKeys(
    record,
    EVENT_PAYLOAD_KEYS.deviceRequired,
    EVENT_PAYLOAD_KEYS.deviceOptional,
    "device.info payload",
  );
  const bounded: ReadonlyArray<[string, number]> = [
    ["appName", 128],
    ["appVersion", 64],
    ["platform", 32],
    ["deviceName", 128],
    ["osVersion", 64],
    ["runtimeVersion", 64],
  ];
  for (const [key, max] of bounded) {
    const candidate = record[key];
    if (candidate !== undefined && !isBoundedString(candidate, 1, max)) {
      malformed(`device.info ${key} is invalid.`);
    }
  }
}

function isHttpMethod(value: unknown): value is HttpMethod {
  return typeof value === "string" && (HTTP_METHODS as readonly string[]).includes(value);
}

function isNetworkTransport(value: unknown): value is NetworkTransport {
  return typeof value === "string" && (NETWORK_TRANSPORTS as readonly string[]).includes(value);
}

function isNetworkWebSocketOutcome(value: unknown): value is NetworkWebSocketOutcome {
  return (
    typeof value === "string" && (NETWORK_WEBSOCKET_OUTCOMES as readonly string[]).includes(value)
  );
}

function isBodyOmittedReason(value: unknown): value is NetworkBodyOmittedReason {
  return (
    typeof value === "string" && (NETWORK_BODY_OMITTED_REASONS as readonly string[]).includes(value)
  );
}

function isSingleLine(value: string): boolean {
  return !/[\r\n]/.test(value);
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

function validateBoundedInteger(value: unknown, min: number, max: number, context: string): void {
  if (!isIntegerInRange(value, min, max)) {
    malformed(`${context} is invalid.`);
  }
}

function validateHeaderMap(value: unknown, context: string): void {
  const record = requireRecord(value, context);
  const entries = Object.entries(record);
  if (entries.length > MAX_NETWORK_HEADER_COUNT) {
    malformed(`${context} has too many headers.`);
  }
  for (const [key, headerValue] of entries) {
    if (
      !isBoundedString(key, 1, MAX_NETWORK_HEADER_KEY_CHARS) ||
      !isSingleLine(key) ||
      !isBoundedString(headerValue, 0, MAX_NETWORK_HEADER_VALUE_CHARS) ||
      /[\r\n]/.test(headerValue)
    ) {
      malformed(`${context} contains an invalid header.`);
    }
  }
}

function validateNetworkBody(value: unknown, context: string): void {
  const record = requireRecord(value, context);
  assertExactKeys(record, ["value"], ["bytes", "truncated"], context);
  if (typeof record.value === "string") {
    if (record.value.length > MAX_NETWORK_BODY_STRING_CHARS) {
      malformed(`${context} text is too long.`);
    }
  } else if (typeof record.value === "number") {
    if (!Number.isFinite(record.value)) {
      malformed(`${context} number is invalid.`);
    }
  } else {
    validateJsonValue(record.value, 0);
    if (Array.isArray(record.value) && record.value.length > MAX_NETWORK_BODY_ITEMS) {
      malformed(`${context} has too many items.`);
    }
    if (isRecord(record.value) && Object.keys(record.value).length > MAX_NETWORK_BODY_ITEMS) {
      malformed(`${context} has too many properties.`);
    }
  }
  if (record.bytes !== undefined) {
    validateBoundedInteger(record.bytes, 0, 1_000_000_000, `${context} bytes`);
  }
  if (record.truncated !== undefined && typeof record.truncated !== "boolean") {
    malformed(`${context} truncated flag is invalid.`);
  }
}

function validateNetworkTiming(value: unknown, context: string): void {
  const record = requireRecord(value, context);
  assertExactKeys(record, [], ["dnsMs", "connectMs", "tlsMs", "waitingMs", "downloadMs"], context);
  for (const key of ["dnsMs", "connectMs", "tlsMs", "waitingMs", "downloadMs"] as const) {
    if (record[key] !== undefined) {
      validateBoundedInteger(record[key], 0, MAX_NETWORK_TIMING_MS, `${context} ${key}`);
    }
  }
}

function validateNetworkStartPayload(value: unknown): asserts value is NetworkStartPayload {
  const record = requireRecord(value, "network.start payload");
  assertExactKeys(
    record,
    ["requestId", "method", "url", "transport"],
    ["requestHeaders", "requestBody", "requestBodyOmitted", "requestSizeBytes"],
    "network.start payload",
  );
  if (!isId(record.requestId)) {
    malformed("network.start requestId is invalid.");
  }
  if (!isHttpMethod(record.method)) {
    malformed("network.start method is invalid.");
  }
  if (!isBoundedString(record.url, 1, MAX_NETWORK_URL_CHARS) || !isSingleLine(record.url)) {
    malformed("network.start URL is invalid.");
  }
  if (!isNetworkTransport(record.transport)) {
    malformed("network.start transport is invalid.");
  }
  if (record.requestHeaders !== undefined) {
    validateHeaderMap(record.requestHeaders, "network.start requestHeaders");
  }
  if (record.requestBody !== undefined) {
    validateNetworkBody(record.requestBody, "network.start requestBody");
  }
  if (record.requestBodyOmitted !== undefined && !isBodyOmittedReason(record.requestBodyOmitted)) {
    malformed("network.start requestBodyOmitted is invalid.");
  }
  if (record.requestSizeBytes !== undefined) {
    validateBoundedInteger(
      record.requestSizeBytes,
      0,
      1_000_000_000,
      "network.start requestSizeBytes",
    );
  }
}

function validateNetworkCompletePayload(value: unknown): asserts value is NetworkCompletePayload {
  const record = requireRecord(value, "network.complete payload");
  assertExactKeys(
    record,
    ["requestId", "status", "durationMs"],
    [
      "statusText",
      "responseHeaders",
      "responseBody",
      "responseBodyOmitted",
      "requestSizeBytes",
      "responseSizeBytes",
      "timing",
    ],
    "network.complete payload",
  );
  if (!isId(record.requestId)) {
    malformed("network.complete requestId is invalid.");
  }
  validateBoundedInteger(record.status, 100, 599, "network.complete status");
  if (record.statusText !== undefined) {
    if (!isBoundedString(record.statusText, 1, 128) || !isSingleLine(record.statusText)) {
      malformed("network.complete statusText is invalid.");
    }
  }
  validateBoundedInteger(
    record.durationMs,
    0,
    MAX_NETWORK_TIMING_MS,
    "network.complete durationMs",
  );
  if (record.responseHeaders !== undefined) {
    validateHeaderMap(record.responseHeaders, "network.complete responseHeaders");
  }
  if (record.responseBody !== undefined) {
    validateNetworkBody(record.responseBody, "network.complete responseBody");
  }
  if (
    record.responseBodyOmitted !== undefined &&
    !isBodyOmittedReason(record.responseBodyOmitted)
  ) {
    malformed("network.complete responseBodyOmitted is invalid.");
  }
  if (record.requestSizeBytes !== undefined) {
    validateBoundedInteger(
      record.requestSizeBytes,
      0,
      1_000_000_000,
      "network.complete requestSizeBytes",
    );
  }
  if (record.responseSizeBytes !== undefined) {
    validateBoundedInteger(
      record.responseSizeBytes,
      0,
      1_000_000_000,
      "network.complete responseSizeBytes",
    );
  }
  if (record.timing !== undefined) {
    validateNetworkTiming(record.timing, "network.complete timing");
  }
}

function validateNetworkFailurePayload(value: unknown): asserts value is NetworkFailurePayload {
  const record = requireRecord(value, "network.failure payload");
  assertExactKeys(
    record,
    ["requestId", "errorMessage"],
    ["durationMs", "timedOut"],
    "network.failure payload",
  );
  if (!isId(record.requestId)) {
    malformed("network.failure requestId is invalid.");
  }
  if (record.durationMs !== undefined) {
    validateBoundedInteger(
      record.durationMs,
      0,
      MAX_NETWORK_TIMING_MS,
      "network.failure durationMs",
    );
  }
  if (!isBoundedString(record.errorMessage, 1, 512) || !isSingleLine(record.errorMessage)) {
    malformed("network.failure errorMessage is invalid.");
  }
  if (record.timedOut !== undefined && typeof record.timedOut !== "boolean") {
    malformed("network.failure timedOut is invalid.");
  }
}

function validateNetworkCancelPayload(value: unknown): asserts value is NetworkCancelPayload {
  const record = requireRecord(value, "network.cancel payload");
  assertExactKeys(record, ["requestId"], ["durationMs", "reason"], "network.cancel payload");
  if (!isId(record.requestId)) {
    malformed("network.cancel requestId is invalid.");
  }
  if (record.durationMs !== undefined) {
    validateBoundedInteger(
      record.durationMs,
      0,
      MAX_NETWORK_TIMING_MS,
      "network.cancel durationMs",
    );
  }
  if (
    record.reason !== undefined &&
    (!isBoundedString(record.reason, 1, 256) || !isSingleLine(record.reason))
  ) {
    malformed("network.cancel reason is invalid.");
  }
}

function validateNetworkWebSocketStartPayload(
  value: unknown,
): asserts value is NetworkWebSocketStartPayload {
  const record = requireRecord(value, "network.websocket.start payload");
  assertExactKeys(record, ["requestId", "url"], [], "network.websocket.start payload");
  if (!isId(record.requestId)) {
    malformed("network.websocket.start requestId is invalid.");
  }
  if (!isBoundedString(record.url, 1, MAX_NETWORK_URL_CHARS) || !isSingleLine(record.url)) {
    malformed("network.websocket.start URL is invalid.");
  }
}

function validateNetworkWebSocketOpenPayload(
  value: unknown,
): asserts value is NetworkWebSocketOpenPayload {
  const record = requireRecord(value, "network.websocket.open payload");
  assertExactKeys(record, ["requestId"], [], "network.websocket.open payload");
  if (!isId(record.requestId)) {
    malformed("network.websocket.open requestId is invalid.");
  }
}

function validateNetworkWebSocketEndPayload(
  value: unknown,
): asserts value is NetworkWebSocketEndPayload {
  const record = requireRecord(value, "network.websocket.end payload");
  assertExactKeys(record, ["requestId", "outcome"], ["closeCode"], "network.websocket.end payload");
  if (!isId(record.requestId)) {
    malformed("network.websocket.end requestId is invalid.");
  }
  if (!isNetworkWebSocketOutcome(record.outcome)) {
    malformed("network.websocket.end outcome is invalid.");
  }
  if (record.closeCode !== undefined) {
    validateBoundedInteger(record.closeCode, 0, 65_535, "network.websocket.end closeCode");
  }
}

function isStateChangeKind(value: unknown): value is StateChangeKind {
  return typeof value === "string" && (STATE_CHANGE_KINDS as readonly string[]).includes(value);
}

function validateStatePath(value: unknown, context: string): asserts value is string {
  if (!isBoundedString(value, 1, MAX_STATE_PATH_CHARS)) {
    malformed(`${context} path is invalid.`);
  }
  if (hasControlCharacter(value)) {
    malformed(`${context} path contains control characters.`);
  }
}

function validateStateJsonValue(value: unknown, depth: number, context: string): void {
  if (depth > MAX_JSON_DEPTH) {
    malformed(`${context} exceeds the maximum nesting depth.`);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      malformed(`${context} number is invalid.`);
    }
    return;
  }
  if (typeof value === "string") {
    if (charLength(value) > MAX_STATE_STRING_CHARS) {
      malformed(`${context} text is too long.`);
    }
    return;
  }
  if (value === null || typeof value === "boolean") {
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > MAX_STATE_ITEMS) {
      malformed(`${context} has too many items.`);
    }
    for (const item of value) {
      validateStateJsonValue(item, depth + 1, context);
    }
    return;
  }
  if (isRecord(value)) {
    const entries = Object.entries(value);
    if (entries.length > MAX_STATE_ITEMS) {
      malformed(`${context} has too many properties.`);
    }
    for (const [, item] of entries) {
      validateStateJsonValue(item, depth + 1, context);
    }
    return;
  }
  malformed(`${context} contains an unsupported value.`);
}

function validateStateRevision(value: unknown, context: string): void {
  if (!isIntegerInRange(value, 1, MAX_SAFE_INTEGER)) {
    malformed(`${context} revision is invalid.`);
  }
}

function validateStateEditValue(value: unknown, context: string): void {
  if (value === null || typeof value === "boolean") {
    return;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      malformed(`${context} value is invalid.`);
    }
    return;
  }
  if (typeof value === "string") {
    if (charLength(value) > MAX_STATE_EDIT_TEXT_CHARS) {
      malformed(`${context} value is too long.`);
    }
    return;
  }
  malformed(`${context} value must be a JSON primitive.`);
}

function validateStateSnapshotPayload(value: unknown): asserts value is StateSnapshotPayload {
  const record = requireRecord(value, "state.snapshot payload");
  assertExactKeys(
    record,
    ["storeId", "name", "revision", "snapshot"],
    ["editable", "allowedPaths", "truncated"],
    "state.snapshot payload",
  );
  if (!isId(record.storeId)) {
    malformed("state.snapshot storeId is invalid.");
  }
  if (
    !isBoundedString(record.name, 1, MAX_STATE_NAME_CHARS) ||
    !isSingleLine(record.name) ||
    hasControlCharacter(record.name)
  ) {
    malformed("state.snapshot name is invalid.");
  }
  validateStateRevision(record.revision, "state.snapshot");
  validateStateJsonValue(record.snapshot, 0, "state.snapshot snapshot");
  if (record.editable !== undefined && typeof record.editable !== "boolean") {
    malformed("state.snapshot editable flag is invalid.");
  }
  if (record.allowedPaths !== undefined) {
    if (
      !Array.isArray(record.allowedPaths) ||
      record.allowedPaths.length > MAX_STATE_ALLOWED_PATHS
    ) {
      malformed("state.snapshot allowedPaths is invalid.");
    }
    for (const path of record.allowedPaths) {
      validateStatePath(path, "state.snapshot allowedPaths");
    }
  }
  if (record.truncated !== undefined && typeof record.truncated !== "boolean") {
    malformed("state.snapshot truncated flag is invalid.");
  }
}

function validateStateUpdatePayload(value: unknown): asserts value is StateUpdatePayload {
  const record = requireRecord(value, "state.update payload");
  assertExactKeys(record, ["storeId", "revision", "changes"], [], "state.update payload");
  if (!isId(record.storeId)) {
    malformed("state.update storeId is invalid.");
  }
  validateStateRevision(record.revision, "state.update");
  if (
    !Array.isArray(record.changes) ||
    record.changes.length === 0 ||
    record.changes.length > MAX_STATE_CHANGES
  ) {
    malformed("state.update changes are invalid.");
  }
  for (const item of record.changes) {
    const change = requireRecord(item, "state.update change");
    assertExactKeys(change, ["path", "kind"], ["previous", "value"], "state.update change");
    validateStatePath(change.path, "state.update change");
    if (!isStateChangeKind(change.kind)) {
      malformed("state.update change kind is invalid.");
    }
    if (change.kind === "set") {
      if (!("value" in change)) {
        malformed("state.update set change requires a value.");
      }
      validateStateJsonValue(change.value, 0, "state.update change value");
    } else if ("value" in change) {
      malformed("state.update delete change must not include a value.");
    }
    if (change.previous !== undefined) {
      validateStateJsonValue(change.previous, 0, "state.update change previous");
    }
  }
}

function validateStateEditPayload(value: unknown): asserts value is StateEditPayload {
  const record = requireRecord(value, "control.state_edit payload");
  assertExactKeys(
    record,
    ["requestId", "storeId", "path", "value"],
    ["expectedRevision"],
    "control.state_edit payload",
  );
  if (!isId(record.requestId) || !isId(record.storeId)) {
    malformed("control.state_edit identifiers are invalid.");
  }
  validateStatePath(record.path, "control.state_edit");
  validateStateEditValue(record.value, "control.state_edit");
  if (record.expectedRevision !== undefined) {
    validateStateRevision(record.expectedRevision, "control.state_edit");
  }
}

function validateStateResyncPayload(value: unknown): asserts value is StateResyncPayload {
  const record = requireRecord(value, "control.state_resync payload");
  assertExactKeys(record, ["requestId"], ["storeId"], "control.state_resync payload");
  if (!isId(record.requestId) || (record.storeId !== undefined && !isId(record.storeId))) {
    malformed("control.state_resync identifiers are invalid.");
  }
}

function validateStateEditResultPayload(value: unknown): asserts value is StateEditResultPayload {
  const record = requireRecord(value, "control.state_edit_result payload");
  assertExactKeys(
    record,
    ["requestId", "storeId", "path", "ok"],
    ["error", "revision"],
    "control.state_edit_result payload",
  );
  if (!isId(record.requestId) || !isId(record.storeId)) {
    malformed("control.state_edit_result identifiers are invalid.");
  }
  validateStatePath(record.path, "control.state_edit_result");
  if (typeof record.ok !== "boolean") {
    malformed("control.state_edit_result ok flag is invalid.");
  }
  if (record.ok) {
    if (record.error !== undefined) {
      malformed("control.state_edit_result must not include an error when ok.");
    }
  } else if (
    !isBoundedString(record.error, 1, MAX_STATE_EDIT_ERROR_CHARS) ||
    !isSingleLine(record.error)
  ) {
    malformed("control.state_edit_result error is invalid.");
  }
  if (record.revision !== undefined) {
    validateStateRevision(record.revision, "control.state_edit_result");
  }
}

function isStorageAdapter(value: unknown): value is StorageAdapter {
  return typeof value === "string" && (STORAGE_ADAPTERS as readonly string[]).includes(value);
}

function isStorageSupportedType(value: unknown): value is StorageSupportedType {
  return (
    typeof value === "string" && (STORAGE_SUPPORTED_TYPES as readonly string[]).includes(value)
  );
}

function isStorageWritableType(value: unknown): value is StorageWritableType {
  return typeof value === "string" && (STORAGE_WRITABLE_TYPES as readonly string[]).includes(value);
}

function isStorageValueType(value: unknown): value is StorageValueType {
  return typeof value === "string" && (STORAGE_VALUE_TYPES as readonly string[]).includes(value);
}

function isStorageOperation(value: unknown): value is StorageOperation {
  return typeof value === "string" && (STORAGE_OPERATIONS as readonly string[]).includes(value);
}

function isStorageUnsupportedReason(value: unknown): value is StorageUnsupportedReason {
  return (
    typeof value === "string" && (STORAGE_UNSUPPORTED_REASONS as readonly string[]).includes(value)
  );
}

function validateStorageKey(value: unknown, context: string): asserts value is string {
  if (!isBoundedString(value, 1, MAX_STORAGE_KEY_CHARS) || hasControlCharacter(value)) {
    malformed(`${context} key is invalid.`);
  }
}

function validateStorageJsonValue(
  value: unknown,
  depth: number,
  maxStringChars: number,
  context: string,
): void {
  if (depth > MAX_JSON_DEPTH) {
    malformed(`${context} exceeds the maximum nesting depth.`);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      malformed(`${context} number is invalid.`);
    }
    return;
  }
  if (typeof value === "string") {
    if (charLength(value) > maxStringChars) {
      malformed(`${context} text is too long.`);
    }
    return;
  }
  if (value === null || typeof value === "boolean") {
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > MAX_STORAGE_VALUE_ITEMS) {
      malformed(`${context} has too many items.`);
    }
    for (const item of value) {
      validateStorageJsonValue(item, depth + 1, maxStringChars, context);
    }
    return;
  }
  if (isRecord(value)) {
    const entries = Object.entries(value);
    if (entries.length > MAX_STORAGE_VALUE_ITEMS) {
      malformed(`${context} has too many properties.`);
    }
    for (const [, item] of entries) {
      validateStorageJsonValue(item, depth + 1, maxStringChars, context);
    }
    return;
  }
  malformed(`${context} contains an unsupported value.`);
}

function validateStorageProviderPayload(value: unknown): asserts value is StorageProviderPayload {
  const record = requireRecord(value, "storage.provider payload");
  assertExactKeys(
    record,
    [
      "providerId",
      "name",
      "adapter",
      "readableTypes",
      "writableTypes",
      "mutationsEnabled",
      "allowedKeys",
      "canAdd",
      "canEdit",
      "canDelete",
      "canClear",
    ],
    [],
    "storage.provider payload",
  );
  if (!isId(record.providerId)) {
    malformed("storage.provider providerId is invalid.");
  }
  if (
    !isBoundedString(record.name, 1, MAX_STORAGE_PROVIDER_NAME_CHARS) ||
    !isSingleLine(record.name) ||
    hasControlCharacter(record.name)
  ) {
    malformed("storage.provider name is invalid.");
  }
  if (!isStorageAdapter(record.adapter)) {
    malformed("storage.provider adapter is invalid.");
  }
  for (const [field, validator, max] of [
    ["readableTypes", isStorageSupportedType, 4],
    ["writableTypes", isStorageWritableType, 3],
  ] as const) {
    const list = record[field];
    if (!Array.isArray(list) || list.length > max) {
      malformed(`storage.provider ${field} is invalid.`);
    }
    const seen = new Set<string>();
    for (const item of list) {
      if (!validator(item) || seen.has(item)) {
        malformed(`storage.provider ${field} is invalid.`);
      }
      seen.add(item);
    }
  }
  if (
    (record.readableTypes as unknown[]).length === 0 ||
    typeof record.mutationsEnabled !== "boolean" ||
    typeof record.canAdd !== "boolean" ||
    typeof record.canEdit !== "boolean" ||
    typeof record.canDelete !== "boolean" ||
    typeof record.canClear !== "boolean"
  ) {
    malformed("storage.provider mutation flags are invalid.");
  }
  if (!Array.isArray(record.allowedKeys) || record.allowedKeys.length > MAX_STORAGE_ALLOWED_KEYS) {
    malformed("storage.provider allowedKeys is invalid.");
  }
  const seenKeys = new Set<string>();
  for (const key of record.allowedKeys) {
    validateStorageKey(key, "storage.provider allowedKeys");
    if (seenKeys.has(key)) {
      malformed("storage.provider allowedKeys contains duplicates.");
    }
    seenKeys.add(key);
  }
  const keyMutations = Boolean(record.canAdd || record.canEdit || record.canDelete);
  const anyMutation = keyMutations || Boolean(record.canClear);
  if (
    record.mutationsEnabled !== anyMutation ||
    (keyMutations && record.allowedKeys.length === 0) ||
    ((record.canAdd || record.canEdit) && (record.writableTypes as unknown[]).length === 0)
  ) {
    malformed("storage.provider mutation flags are inconsistent.");
  }
}

function validateStorageKeyRow(value: unknown, context: string): asserts value is StorageKeyRow {
  const record = requireRecord(value, context);
  assertExactKeys(
    record,
    ["key", "type", "sizeBytes", "preview", "truncated"],
    ["unsupportedReason"],
    context,
  );
  validateStorageKey(record.key, context);
  if (!isStorageValueType(record.type)) {
    malformed(`${context} type is invalid.`);
  }
  if (!isIntegerInRange(record.sizeBytes, 0, 1_000_000_000)) {
    malformed(`${context} sizeBytes is invalid.`);
  }
  if (
    !isBoundedString(record.preview, 0, MAX_STORAGE_PREVIEW_CHARS) ||
    hasControlCharacter(record.preview)
  ) {
    malformed(`${context} preview is invalid.`);
  }
  if (typeof record.truncated !== "boolean") {
    malformed(`${context} flags are invalid.`);
  }
  if (
    record.unsupportedReason !== undefined &&
    !isStorageUnsupportedReason(record.unsupportedReason)
  ) {
    malformed(`${context} unsupportedReason is invalid.`);
  }
  if (record.type === "unsupported" && record.unsupportedReason === undefined) {
    malformed(`${context} unsupported values require a reason.`);
  }
  if (record.type !== "unsupported" && record.unsupportedReason !== undefined) {
    malformed(`${context} only unsupported values carry a reason.`);
  }
}

function validateStorageValueDetail(
  value: unknown,
  context: string,
): asserts value is StorageValueDetail {
  const record = requireRecord(value, context);
  assertExactKeys(
    record,
    ["key", "type", "sizeBytes", "preview", "truncated", "value"],
    ["unsupportedReason"],
    context,
  );
  const { value: detailValue, ...row } = record;
  validateStorageKeyRow(row, context);
  validateStorageJsonValue(detailValue, 0, MAX_STORAGE_VALUE_STRING_CHARS, `${context} value`);
}

function validateStorageListPage(
  value: unknown,
  context: string,
): asserts value is StorageListPage {
  const record = requireRecord(value, context);
  assertExactKeys(
    record,
    [
      "providerId",
      "keys",
      "totalKeys",
      "matchedKeys",
      "scannedKeys",
      "hasMore",
      "keysTruncated",
      "refreshedAtMs",
    ],
    ["nextOffset"],
    context,
  );
  if (!isId(record.providerId)) {
    malformed(`${context} providerId is invalid.`);
  }
  if (!Array.isArray(record.keys) || record.keys.length > MAX_STORAGE_PAGE_LIMIT) {
    malformed(`${context} keys are invalid.`);
  }
  for (const row of record.keys) {
    validateStorageKeyRow(row, `${context} key`);
  }
  if (
    !isIntegerInRange(record.totalKeys, 0, 1_000_000_000) ||
    !isIntegerInRange(record.matchedKeys, 0, 1_000_000_000) ||
    !isIntegerInRange(record.scannedKeys, 0, 1_000_000_000) ||
    typeof record.hasMore !== "boolean" ||
    typeof record.keysTruncated !== "boolean" ||
    !isTimestamp(record.refreshedAtMs)
  ) {
    malformed(`${context} counters are invalid.`);
  }
  if (record.nextOffset !== undefined) {
    if (!isIntegerInRange(record.nextOffset, 0, MAX_STORAGE_KEY_OFFSET)) {
      malformed(`${context} nextOffset is invalid.`);
    }
  }
  if (record.hasMore && record.nextOffset === undefined) {
    malformed(`${context} hasMore requires nextOffset.`);
  }
  if (!record.hasMore && record.nextOffset !== undefined) {
    malformed(`${context} nextOffset requires hasMore.`);
  }
}

function validateStorageRequestPayload(value: unknown): asserts value is StorageRequestPayload {
  const record = requireRecord(value, "control.storage_request payload");
  if (
    !isId(record.requestId) ||
    !isId(record.providerId) ||
    !isStorageOperation(record.operation)
  ) {
    malformed("control.storage_request identifiers are invalid.");
  }
  const operation = record.operation;
  if (operation === "list") {
    assertExactKeys(
      record,
      ["requestId", "providerId", "operation"],
      ["search", "offset", "limit"],
      "control.storage_request payload",
    );
    if (
      record.search !== undefined &&
      (!isBoundedString(record.search, 1, MAX_STORAGE_SEARCH_CHARS) ||
        hasControlCharacter(record.search))
    ) {
      malformed("control.storage_request search is invalid.");
    }
    if (
      record.offset !== undefined &&
      !isIntegerInRange(record.offset, 0, MAX_STORAGE_KEY_OFFSET)
    ) {
      malformed("control.storage_request offset is invalid.");
    }
    if (record.limit !== undefined && !isIntegerInRange(record.limit, 1, MAX_STORAGE_PAGE_LIMIT)) {
      malformed("control.storage_request limit is invalid.");
    }
    return;
  }
  if (operation === "get" || operation === "delete") {
    assertExactKeys(
      record,
      ["requestId", "providerId", "operation", "key"],
      [],
      "control.storage_request payload",
    );
    validateStorageKey(record.key, "control.storage_request");
    return;
  }
  if (operation === "add" || operation === "edit") {
    assertExactKeys(
      record,
      ["requestId", "providerId", "operation", "key", "valueType", "value"],
      [],
      "control.storage_request payload",
    );
    validateStorageKey(record.key, "control.storage_request");
    if (!isStorageWritableType(record.valueType)) {
      malformed("control.storage_request valueType is invalid.");
    }
    validateStorageJsonValue(
      record.value,
      0,
      MAX_STORAGE_WRITE_STRING_CHARS,
      "control.storage_request value",
    );
    const typeMatches =
      record.valueType === "string"
        ? typeof record.value === "string"
        : record.valueType === "number"
          ? typeof record.value === "number"
          : typeof record.value === "boolean";
    if (!typeMatches) {
      malformed("control.storage_request value does not match valueType.");
    }
    return;
  }
  assertExactKeys(
    record,
    ["requestId", "providerId", "operation"],
    [],
    "control.storage_request payload",
  );
}

function validateStorageResponsePayload(value: unknown): asserts value is StorageResponsePayload {
  const record = requireRecord(value, "control.storage_response payload");
  assertExactKeys(
    record,
    ["requestId", "providerId", "operation", "ok"],
    ["error", "list", "item", "changed"],
    "control.storage_response payload",
  );
  if (
    !isId(record.requestId) ||
    !isId(record.providerId) ||
    !isStorageOperation(record.operation) ||
    typeof record.ok !== "boolean"
  ) {
    malformed("control.storage_response identifiers are invalid.");
  }
  if (!record.ok) {
    if (!isBoundedString(record.error, 1, MAX_STORAGE_ERROR_CHARS) || !isSingleLine(record.error)) {
      malformed("control.storage_response error is invalid.");
    }
    if (record.list !== undefined || record.item !== undefined || record.changed !== undefined) {
      malformed("control.storage_response failure must not include result data.");
    }
    return;
  }
  if (record.error !== undefined) {
    malformed("control.storage_response must not include an error when ok.");
  }
  if (record.operation === "list") {
    if (record.list === undefined || record.item !== undefined || record.changed !== undefined) {
      malformed("control.storage_response list result is invalid.");
    }
    validateStorageListPage(record.list, "control.storage_response list");
    if ((record.list as StorageListPage).providerId !== record.providerId) {
      malformed("control.storage_response list provider mismatch.");
    }
    return;
  }
  if (record.operation === "get") {
    if (record.item === undefined || record.list !== undefined || record.changed !== undefined) {
      malformed("control.storage_response get result is invalid.");
    }
    validateStorageValueDetail(record.item, "control.storage_response item");
    return;
  }
  if (
    typeof record.changed !== "boolean" ||
    record.list !== undefined ||
    record.item !== undefined
  ) {
    malformed("control.storage_response mutation result is invalid.");
  }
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

function isQueryOperation(value: unknown): value is QueryOperation {
  return typeof value === "string" && (QUERY_OPERATIONS as readonly string[]).includes(value);
}

function isQueryRemovedKind(value: unknown): value is QueryRemovedKind {
  return typeof value === "string" && (QUERY_REMOVED_KINDS as readonly string[]).includes(value);
}

function isQueryNetworkMode(value: unknown): value is QueryNetworkMode {
  return typeof value === "string" && (QUERY_NETWORK_MODES as readonly string[]).includes(value);
}

function validateQueryJsonValue(
  value: unknown,
  depth: number,
  maxStringChars: number,
  maxItems: number,
  context: string,
): void {
  if (depth > MAX_JSON_DEPTH) {
    malformed(`${context} exceeds the maximum nesting depth.`);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      malformed(`${context} number is invalid.`);
    }
    return;
  }
  if (typeof value === "string") {
    if (charLength(value) > maxStringChars) {
      malformed(`${context} text is too long.`);
    }
    return;
  }
  if (value === null || typeof value === "boolean") {
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > maxItems) {
      malformed(`${context} has too many items.`);
    }
    for (const item of value) {
      validateQueryJsonValue(item, depth + 1, maxStringChars, maxItems, context);
    }
    return;
  }
  if (isRecord(value)) {
    const entries = Object.entries(value);
    if (entries.length > maxItems) {
      malformed(`${context} has too many properties.`);
    }
    for (const [, item] of entries) {
      validateQueryJsonValue(item, depth + 1, maxStringChars, maxItems, context);
    }
    return;
  }
  malformed(`${context} contains an unsupported value.`);
}

function validateQueryKeyValue(value: unknown, context: string): void {
  validateQueryJsonValue(
    value,
    0,
    MAX_QUERY_KEY_STRING_CHARS,
    MAX_QUERY_KEY_ITEMS,
    `${context} key`,
  );
}

function validateQueryMetadataRecord(record: UnknownRecord, context: string): void {
  if (!isId(record.queryId)) {
    malformed(`${context} queryId is invalid.`);
  }
  validateQueryKeyValue(record.queryKey, context);
  if (!isQueryStatus(record.status)) {
    malformed(`${context} status is invalid.`);
  }
  if (!isQueryFetchStatus(record.fetchStatus)) {
    malformed(`${context} fetchStatus is invalid.`);
  }
  if (
    typeof record.stale !== "boolean" ||
    typeof record.invalidated !== "boolean" ||
    typeof record.active !== "boolean" ||
    !isIntegerInRange(record.observerCount, 0, MAX_QUERY_OBSERVERS) ||
    !isIntegerInRange(record.dataUpdatedAt, 0, MAX_SAFE_INTEGER) ||
    !isIntegerInRange(record.errorUpdatedAt, 0, MAX_SAFE_INTEGER) ||
    !isIntegerInRange(record.fetchFailureCount, 0, MAX_QUERY_FAILURE_COUNT) ||
    typeof record.hasData !== "boolean" ||
    typeof record.hasError !== "boolean"
  ) {
    malformed(`${context} metadata is invalid.`);
  }
}

const QUERY_METADATA_KEYS = [
  "queryId",
  "queryKey",
  "status",
  "fetchStatus",
  "stale",
  "invalidated",
  "active",
  "observerCount",
  "dataUpdatedAt",
  "errorUpdatedAt",
  "fetchFailureCount",
  "hasData",
  "hasError",
] as const;

const MUTATION_METADATA_REQUIRED_KEYS = [
  "mutationId",
  "status",
  "paused",
  "submittedAt",
  "failureCount",
  "hasVariables",
  "hasData",
  "hasError",
] as const;

function validateMutationMetadataRecord(record: UnknownRecord, context: string): void {
  if (!isId(record.mutationId)) {
    malformed(`${context} mutationId is invalid.`);
  }
  if (record.mutationKey !== undefined) {
    validateQueryKeyValue(record.mutationKey, context);
  }
  if (!isQueryMutationStatus(record.status)) {
    malformed(`${context} status is invalid.`);
  }
  if (
    typeof record.paused !== "boolean" ||
    !isIntegerInRange(record.submittedAt, 0, MAX_SAFE_INTEGER) ||
    !isIntegerInRange(record.failureCount, 0, MAX_QUERY_FAILURE_COUNT) ||
    typeof record.hasVariables !== "boolean" ||
    typeof record.hasData !== "boolean" ||
    typeof record.hasError !== "boolean"
  ) {
    malformed(`${context} metadata is invalid.`);
  }
}

function validateQueryMetadataPayload(value: unknown): asserts value is QueryMetadataPayload {
  const record = requireRecord(value, "query.query payload");
  assertExactKeys(record, QUERY_METADATA_KEYS, [], "query.query payload");
  validateQueryMetadataRecord(record, "query.query payload");
}

function validateMutationMetadataPayload(value: unknown): asserts value is MutationMetadataPayload {
  const record = requireRecord(value, "query.mutation payload");
  assertExactKeys(
    record,
    MUTATION_METADATA_REQUIRED_KEYS,
    ["mutationKey"],
    "query.mutation payload",
  );
  validateMutationMetadataRecord(record, "query.mutation payload");
}

function validateQueryIntegrationPayload(value: unknown): asserts value is QueryIntegrationPayload {
  const record = requireRecord(value, "query.integration payload");
  assertExactKeys(
    record,
    ["actions", "queriesTruncated", "mutationsTruncated"],
    [],
    "query.integration payload",
  );
  if (!Array.isArray(record.actions) || record.actions.length > 4) {
    malformed("query.integration actions are invalid.");
  }
  const seen = new Set<string>();
  for (const action of record.actions) {
    if (!isQueryAction(action) || seen.has(action)) {
      malformed("query.integration actions are invalid.");
    }
    seen.add(action);
  }
  if (
    typeof record.queriesTruncated !== "boolean" ||
    typeof record.mutationsTruncated !== "boolean"
  ) {
    malformed("query.integration truncation flags are invalid.");
  }
}

function validateQueryRemovedPayload(value: unknown): asserts value is QueryRemovedPayload {
  const record = requireRecord(value, "query.removed payload");
  assertExactKeys(record, ["kind", "targetId"], [], "query.removed payload");
  if (!isQueryRemovedKind(record.kind) || !isId(record.targetId)) {
    malformed("query.removed payload is invalid.");
  }
}

function validateQueryConfigSummary(value: unknown, context: string): void {
  const record = requireRecord(value, context);
  assertExactKeys(
    record,
    [],
    ["staleTimeMs", "gcTimeMs", "retry", "refetchOnWindowFocus", "networkMode"],
    context,
  );
  for (const field of ["staleTimeMs", "gcTimeMs"] as const) {
    if (record[field] !== undefined && !isIntegerInRange(record[field], 0, MAX_SAFE_INTEGER)) {
      malformed(`${context} ${field} is invalid.`);
    }
  }
  if (record.retry !== undefined && !isIntegerInRange(record.retry, 0, 100)) {
    malformed(`${context} retry is invalid.`);
  }
  if (
    record.refetchOnWindowFocus !== undefined &&
    typeof record.refetchOnWindowFocus !== "boolean"
  ) {
    malformed(`${context} refetchOnWindowFocus is invalid.`);
  }
  if (record.networkMode !== undefined && !isQueryNetworkMode(record.networkMode)) {
    malformed(`${context} networkMode is invalid.`);
  }
}

function validateQueryDetailPayload(value: unknown, context: string): asserts value is QueryDetail {
  const record = requireRecord(value, context);
  assertExactKeys(
    record,
    [
      ...QUERY_METADATA_KEYS,
      "data",
      "dataTruncated",
      "dataBytes",
      "error",
      "errorTruncated",
      "config",
      "capturedAtMs",
    ],
    [],
    context,
  );
  validateQueryMetadataRecord(record, context);
  validateQueryJsonValue(
    record.data,
    0,
    MAX_QUERY_VALUE_STRING_CHARS,
    MAX_QUERY_VALUE_ITEMS,
    `${context} data`,
  );
  validateQueryJsonValue(
    record.error,
    0,
    MAX_QUERY_VALUE_STRING_CHARS,
    MAX_QUERY_VALUE_ITEMS,
    `${context} error`,
  );
  if (
    typeof record.dataTruncated !== "boolean" ||
    !isIntegerInRange(record.dataBytes, 0, 1_000_000_000) ||
    typeof record.errorTruncated !== "boolean" ||
    !isTimestamp(record.capturedAtMs)
  ) {
    malformed(`${context} detail fields are invalid.`);
  }
  validateQueryConfigSummary(record.config, `${context} config`);
}

function validateMutationDetailPayload(
  value: unknown,
  context: string,
): asserts value is MutationDetail {
  const record = requireRecord(value, context);
  assertExactKeys(
    record,
    [
      ...MUTATION_METADATA_REQUIRED_KEYS,
      "variables",
      "variablesTruncated",
      "variablesBytes",
      "data",
      "dataTruncated",
      "dataBytes",
      "error",
      "errorTruncated",
      "capturedAtMs",
    ],
    ["mutationKey"],
    context,
  );
  validateMutationMetadataRecord(record, context);
  for (const field of ["variables", "data", "error"] as const) {
    validateQueryJsonValue(
      record[field],
      0,
      MAX_QUERY_VALUE_STRING_CHARS,
      MAX_QUERY_VALUE_ITEMS,
      `${context} ${field}`,
    );
  }
  if (
    typeof record.variablesTruncated !== "boolean" ||
    !isIntegerInRange(record.variablesBytes, 0, 1_000_000_000) ||
    typeof record.dataTruncated !== "boolean" ||
    !isIntegerInRange(record.dataBytes, 0, 1_000_000_000) ||
    typeof record.errorTruncated !== "boolean" ||
    !isTimestamp(record.capturedAtMs)
  ) {
    malformed(`${context} detail fields are invalid.`);
  }
}

function validateQueryRequestPayload(value: unknown): asserts value is QueryRequestPayload {
  const record = requireRecord(value, "control.query_request payload");
  if (!isId(record.requestId) || !isQueryOperation(record.operation)) {
    malformed("control.query_request identifiers are invalid.");
  }
  const operation = record.operation;
  if (operation === "resync") {
    assertExactKeys(record, ["requestId", "operation"], [], "control.query_request payload");
    return;
  }
  if (operation === "get_query") {
    assertExactKeys(
      record,
      ["requestId", "operation", "queryId"],
      [],
      "control.query_request payload",
    );
    if (!isId(record.queryId)) {
      malformed("control.query_request queryId is invalid.");
    }
    return;
  }
  if (operation === "get_mutation") {
    assertExactKeys(
      record,
      ["requestId", "operation", "mutationId"],
      [],
      "control.query_request payload",
    );
    if (!isId(record.mutationId)) {
      malformed("control.query_request mutationId is invalid.");
    }
    return;
  }
  assertExactKeys(
    record,
    ["requestId", "operation", "queryId", "action"],
    [],
    "control.query_request payload",
  );
  if (!isId(record.queryId) || !isQueryAction(record.action)) {
    malformed("control.query_request action fields are invalid.");
  }
}

function isNavigationProvider(value: unknown): value is NavigationProvider {
  return typeof value === "string" && (NAVIGATION_PROVIDERS as readonly string[]).includes(value);
}

function isNavigationNodeKind(value: unknown): value is NavigationNodeKind {
  return typeof value === "string" && (NAVIGATION_NODE_KINDS as readonly string[]).includes(value);
}

function isNavigationNavigatorType(value: unknown): value is NavigationNavigatorType {
  return (
    typeof value === "string" && (NAVIGATION_NAVIGATOR_TYPES as readonly string[]).includes(value)
  );
}

function isNavigationActionKind(value: unknown): value is NavigationActionKind {
  return (
    typeof value === "string" && (NAVIGATION_ACTION_KINDS as readonly string[]).includes(value)
  );
}

function isNavigationText(value: unknown, maxChars: number): value is string {
  return isBoundedString(value, 1, maxChars) && !hasControlCharacter(value);
}

function validateNavigationParams(value: unknown, context: string): void {
  validateQueryJsonValue(
    value,
    0,
    MAX_NAVIGATION_PARAM_STRING_CHARS,
    MAX_NAVIGATION_PARAM_ITEMS,
    context,
  );
}

function validateNavigationIntegrationPayload(
  value: unknown,
): asserts value is NavigationIntegrationPayload {
  const record = requireRecord(value, "navigation.integration payload");
  assertExactKeys(
    record,
    ["provider", "hierarchy", "stack", "tabs", "params"],
    [],
    "navigation.integration payload",
  );
  if (
    !isNavigationProvider(record.provider) ||
    typeof record.hierarchy !== "boolean" ||
    typeof record.stack !== "boolean" ||
    typeof record.tabs !== "boolean" ||
    typeof record.params !== "boolean"
  ) {
    malformed("navigation.integration payload is invalid.");
  }
}

const NAVIGATION_NODE_REQUIRED = [
  "nodeId",
  "kind",
  "name",
  "depth",
  "active",
  "paramsTruncated",
] as const;
const NAVIGATION_NODE_OPTIONAL = [
  "parentId",
  "navigatorType",
  "path",
  "stackIndex",
  "tabIndex",
  "params",
] as const;

function validateNavigationNodeShape(record: UnknownRecord, context: string): void {
  if (!isId(record.nodeId)) {
    malformed(`${context} nodeId is invalid.`);
  }
  if (record.parentId !== undefined && !isId(record.parentId)) {
    malformed(`${context} parentId is invalid.`);
  }
  if (!isNavigationNodeKind(record.kind)) {
    malformed(`${context} kind is invalid.`);
  }
  if (record.kind === "navigator") {
    if (!isNavigationNavigatorType(record.navigatorType)) {
      malformed(`${context} navigatorType is invalid.`);
    }
  } else if (record.navigatorType !== undefined) {
    malformed(`${context} screen must not include navigatorType.`);
  }
  if (!isNavigationText(record.name, MAX_NAVIGATION_NAME_CHARS)) {
    malformed(`${context} name is invalid.`);
  }
  if (record.path !== undefined && !isNavigationText(record.path, MAX_NAVIGATION_PATH_CHARS)) {
    malformed(`${context} path is invalid.`);
  }
  if (!isIntegerInRange(record.depth, 0, MAX_NAVIGATION_DEPTH)) {
    malformed(`${context} depth is invalid.`);
  }
  if (typeof record.active !== "boolean" || typeof record.paramsTruncated !== "boolean") {
    malformed(`${context} flags are invalid.`);
  }
  for (const field of ["stackIndex", "tabIndex"] as const) {
    if (record[field] !== undefined && !isIntegerInRange(record[field], 0, 1000)) {
      malformed(`${context} ${field} is invalid.`);
    }
  }
  if (record.params !== undefined) {
    validateNavigationParams(record.params, `${context} params`);
  }
}

function validateNavigationStatePayload(value: unknown): asserts value is NavigationStatePayload {
  const record = requireRecord(value, "navigation.state payload");
  assertExactKeys(
    record,
    ["stateRevision", "currentRouteId", "capturedAtMs", "routesTruncated", "nodes"],
    ["previousRouteId"],
    "navigation.state payload",
  );
  if (
    !isIntegerInRange(record.stateRevision, 1, MAX_SAFE_INTEGER) ||
    !isId(record.currentRouteId) ||
    (record.previousRouteId !== undefined && !isId(record.previousRouteId)) ||
    !isTimestamp(record.capturedAtMs) ||
    typeof record.routesTruncated !== "boolean" ||
    !Array.isArray(record.nodes) ||
    record.nodes.length < 1 ||
    record.nodes.length > MAX_NAVIGATION_NODES
  ) {
    malformed("navigation.state payload is invalid.");
  }
  const nodes = new Map<string, UnknownRecord>();
  for (const candidate of record.nodes) {
    const node = requireRecord(candidate, "navigation.state node");
    assertExactKeys(
      node,
      NAVIGATION_NODE_REQUIRED,
      NAVIGATION_NODE_OPTIONAL,
      "navigation.state node",
    );
    if (nodes.has(node.nodeId as string)) {
      malformed("navigation.state nodeId must be unique.");
    }
    validateNavigationNodeShape(node, "navigation.state node");
    nodes.set(node.nodeId as string, node);
  }
  for (const node of nodes.values()) {
    if (node.parentId === undefined) {
      if (node.depth !== 0) {
        malformed("navigation.state root nodes must have depth 0.");
      }
      continue;
    }
    const parent = nodes.get(node.parentId as string);
    if (!parent || node.parentId === node.nodeId) {
      malformed("navigation.state node parentId is invalid.");
    }
    if ((node.depth as number) !== (parent.depth as number) + 1) {
      malformed("navigation.state node depth must follow its parent.");
    }
  }
  const current = nodes.get(record.currentRouteId as string);
  if (!current || current.kind !== "screen" || current.active !== true) {
    malformed("navigation.state currentRouteId is invalid.");
  }
  if (
    record.previousRouteId !== undefined &&
    (!nodes.has(record.previousRouteId as string) ||
      record.previousRouteId === record.currentRouteId)
  ) {
    malformed("navigation.state previousRouteId is invalid.");
  }
}

function validateNavigationActionPayload(value: unknown): asserts value is NavigationActionPayload {
  const record = requireRecord(value, "navigation.action payload");
  assertExactKeys(
    record,
    ["actionId", "kind", "toLabel", "toRouteId", "timestampMs"],
    ["fromLabel", "fromPath", "toPath", "stackDepth"],
    "navigation.action payload",
  );
  if (
    !isId(record.actionId) ||
    !isNavigationActionKind(record.kind) ||
    !isNavigationText(record.toLabel, MAX_NAVIGATION_LABEL_CHARS) ||
    !isId(record.toRouteId) ||
    !isTimestamp(record.timestampMs)
  ) {
    malformed("navigation.action payload is invalid.");
  }
  for (const field of ["fromLabel", "toLabel"] as const) {
    const candidate = record[field];
    if (candidate !== undefined && !isNavigationText(candidate, MAX_NAVIGATION_LABEL_CHARS)) {
      malformed(`navigation.action ${field} is invalid.`);
    }
  }
  for (const field of ["fromPath", "toPath"] as const) {
    const candidate = record[field];
    if (candidate !== undefined && !isNavigationText(candidate, MAX_NAVIGATION_PATH_CHARS)) {
      malformed(`navigation.action ${field} is invalid.`);
    }
  }
  if (
    record.stackDepth !== undefined &&
    !isIntegerInRange(record.stackDepth, 0, MAX_NAVIGATION_STACK_DEPTH)
  ) {
    malformed("navigation.action stackDepth is invalid.");
  }
  if (record.kind === "initial") {
    if (record.fromLabel !== undefined || record.fromPath !== undefined) {
      malformed("navigation.action initial must not include previous route fields.");
    }
  } else if (record.fromLabel === undefined) {
    malformed("navigation.action transition requires fromLabel.");
  }
}

function isCommandText(value: unknown, maxChars: number): value is string {
  return isBoundedString(value, 1, maxChars) && !hasControlCharacter(value);
}

function isCommandParameterName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= MAX_COMMAND_PARAM_NAME_CHARS &&
    /^[A-Za-z0-9._-]+$/.test(value)
  );
}

function validateCommandDescriptor(
  value: unknown,
  context: string,
): asserts value is CommandDescriptor {
  const descriptor = requireRecord(value, context);
  assertExactKeys(
    descriptor,
    ["id", "name", "description", "parameters", "destructive", "mutating"],
    ["shortcut"],
    context,
  );
  if (
    !isId(descriptor.id) ||
    !isCommandText(descriptor.name, MAX_COMMAND_NAME_CHARS) ||
    !isCommandText(descriptor.description, MAX_COMMAND_DESCRIPTION_CHARS) ||
    typeof descriptor.destructive !== "boolean" ||
    typeof descriptor.mutating !== "boolean" ||
    (descriptor.shortcut !== undefined &&
      !isCommandText(descriptor.shortcut, MAX_COMMAND_SHORTCUT_CHARS)) ||
    !Array.isArray(descriptor.parameters) ||
    descriptor.parameters.length > MAX_COMMAND_PARAMETERS
  ) {
    malformed(`${context} is invalid.`);
  }
  const names = new Set<string>();
  const parameters = descriptor.parameters as unknown[];
  for (const candidate of parameters) {
    const parameter = requireRecord(candidate, `${context} parameter`);
    assertExactKeys(
      parameter,
      ["name", "label", "type", "required"],
      ["description", "options"],
      `${context} parameter`,
    );
    if (
      !isCommandParameterName(parameter.name) ||
      names.has(parameter.name) ||
      !isCommandText(parameter.label, MAX_COMMAND_PARAM_LABEL_CHARS) ||
      typeof parameter.required !== "boolean" ||
      !(COMMAND_PARAMETER_TYPES as readonly string[]).includes(parameter.type as string) ||
      (parameter.description !== undefined &&
        !isCommandText(parameter.description, MAX_COMMAND_DESCRIPTION_CHARS))
    ) {
      malformed(`${context} parameter is invalid.`);
    }
    names.add(parameter.name);
    if (parameter.type === "select") {
      if (
        !Array.isArray(parameter.options) ||
        parameter.options.length < 1 ||
        parameter.options.length > MAX_COMMAND_PARAM_OPTIONS
      ) {
        malformed(`${context} select options are invalid.`);
      }
      const seen = new Set<string>();
      for (const option of parameter.options) {
        if (!isCommandText(option, MAX_COMMAND_PARAM_OPTION_CHARS) || seen.has(option)) {
          malformed(`${context} select options are invalid.`);
        }
        seen.add(option);
      }
    } else if (parameter.options !== undefined) {
      malformed(`${context} non-select parameter must not include options.`);
    }
  }
}

function validateCommandRegistryPayload(value: unknown): asserts value is CommandRegistryPayload {
  const record = requireRecord(value, "command.registry payload");
  assertExactKeys(
    record,
    ["registryRevision", "capturedAtMs", "truncated", "commands"],
    [],
    "command.registry payload",
  );
  if (
    !isIntegerInRange(record.registryRevision, 1, MAX_SAFE_INTEGER) ||
    !isTimestamp(record.capturedAtMs) ||
    typeof record.truncated !== "boolean" ||
    !Array.isArray(record.commands) ||
    record.commands.length > MAX_COMMAND_REGISTRY_COMMANDS
  ) {
    malformed("command.registry payload is invalid.");
  }
  const ids = new Set<string>();
  for (const candidate of record.commands) {
    validateCommandDescriptor(candidate, "command.registry descriptor");
    const id = (candidate as CommandDescriptor).id;
    if (ids.has(id)) {
      malformed("command.registry command ids must be unique.");
    }
    ids.add(id);
  }
}

function validateCommandRequestPayload(value: unknown): asserts value is CommandRequestPayload {
  const record = requireRecord(value, "control.command_request payload");
  assertExactKeys(
    record,
    ["requestId", "commandId", "params"],
    [],
    "control.command_request payload",
  );
  if (
    !isId(record.requestId) ||
    !isId(record.commandId) ||
    !isRecord(record.params) ||
    Object.keys(record.params).length > MAX_COMMAND_PARAMETERS
  ) {
    malformed("control.command_request payload is invalid.");
  }
  for (const [name, param] of Object.entries(record.params)) {
    if (!isCommandParameterName(name)) {
      malformed("control.command_request parameter name is invalid.");
    }
    if (typeof param === "boolean") {
      continue;
    }
    if (typeof param === "number") {
      if (!Number.isFinite(param)) {
        malformed("control.command_request number is invalid.");
      }
      continue;
    }
    if (typeof param === "string") {
      if (charLength(param) > MAX_COMMAND_PARAM_VALUE_CHARS) {
        malformed("control.command_request string is too long.");
      }
      continue;
    }
    malformed("control.command_request parameter value is unsupported.");
  }
}

function validateCommandResponsePayload(value: unknown): asserts value is CommandResponsePayload {
  const record = requireRecord(value, "control.command_response payload");
  assertExactKeys(
    record,
    ["requestId", "commandId", "ok"],
    ["result", "resultTruncated", "error", "durationMs"],
    "control.command_response payload",
  );
  if (
    !isId(record.requestId) ||
    !isId(record.commandId) ||
    typeof record.ok !== "boolean" ||
    (record.durationMs !== undefined &&
      !isIntegerInRange(record.durationMs, 0, MAX_COMMAND_DURATION_MS))
  ) {
    malformed("control.command_response payload is invalid.");
  }
  if (record.ok) {
    if (record.error !== undefined || typeof record.resultTruncated !== "boolean") {
      malformed("control.command_response success fields are invalid.");
    }
    if (record.result === undefined) {
      malformed("control.command_response result is missing.");
    }
    validateQueryJsonValue(
      record.result,
      0,
      MAX_COMMAND_RESULT_STRING_CHARS,
      MAX_COMMAND_RESULT_ITEMS,
      "control.command_response result",
    );
    if (utf8ByteLength(JSON.stringify(record.result)) > MAX_COMMAND_RESULT_BYTES) {
      malformed("control.command_response result is too large.");
    }
  } else {
    if (record.result !== undefined || record.resultTruncated !== undefined) {
      malformed("control.command_response failure must not include a result.");
    }
    if (!isCommandText(record.error, MAX_COMMAND_ERROR_CHARS)) {
      malformed("control.command_response error is invalid.");
    }
  }
}

function validateQueryResponsePayload(value: unknown): asserts value is QueryResponsePayload {
  const record = requireRecord(value, "control.query_response payload");
  if (
    !isId(record.requestId) ||
    !isQueryOperation(record.operation) ||
    typeof record.ok !== "boolean"
  ) {
    malformed("control.query_response identifiers are invalid.");
  }
  const requireError = () => {
    if (!isBoundedString(record.error, 1, MAX_QUERY_ERROR_CHARS) || !isSingleLine(record.error)) {
      malformed("control.query_response error is invalid.");
    }
  };
  const forbidError = () => {
    if (record.error !== undefined) {
      malformed("control.query_response must not include an error when ok.");
    }
  };
  if (record.operation === "resync") {
    assertExactKeys(
      record,
      ["requestId", "operation", "ok"],
      ["error"],
      "control.query_response payload",
    );
    if (record.ok) {
      forbidError();
    } else {
      requireError();
    }
    return;
  }
  if (record.operation === "get_query") {
    assertExactKeys(
      record,
      ["requestId", "operation", "ok", "queryId"],
      ["error", "query"],
      "control.query_response payload",
    );
    if (!isId(record.queryId)) {
      malformed("control.query_response queryId is invalid.");
    }
    if (record.ok) {
      forbidError();
      if (record.query === undefined) {
        malformed("control.query_response query result is missing.");
      }
      validateQueryDetailPayload(record.query, "control.query_response query");
      if ((record.query as QueryDetail).queryId !== record.queryId) {
        malformed("control.query_response query id mismatch.");
      }
    } else {
      requireError();
      if (record.query !== undefined) {
        malformed("control.query_response failure must not include result data.");
      }
    }
    return;
  }
  if (record.operation === "get_mutation") {
    assertExactKeys(
      record,
      ["requestId", "operation", "ok", "mutationId"],
      ["error", "mutation"],
      "control.query_response payload",
    );
    if (!isId(record.mutationId)) {
      malformed("control.query_response mutationId is invalid.");
    }
    if (record.ok) {
      forbidError();
      if (record.mutation === undefined) {
        malformed("control.query_response mutation result is missing.");
      }
      validateMutationDetailPayload(record.mutation, "control.query_response mutation");
      if ((record.mutation as MutationDetail).mutationId !== record.mutationId) {
        malformed("control.query_response mutation id mismatch.");
      }
    } else {
      requireError();
      if (record.mutation !== undefined) {
        malformed("control.query_response failure must not include result data.");
      }
    }
    return;
  }
  assertExactKeys(
    record,
    ["requestId", "operation", "ok", "queryId", "action"],
    ["error", "changed"],
    "control.query_response payload",
  );
  if (!isId(record.queryId) || !isQueryAction(record.action)) {
    malformed("control.query_response action fields are invalid.");
  }
  if (record.ok) {
    forbidError();
    if (typeof record.changed !== "boolean") {
      malformed("control.query_response action result is invalid.");
    }
  } else {
    requireError();
    if (record.changed !== undefined) {
      malformed("control.query_response failure must not include result data.");
    }
  }
}

function validateCapturePolicyList(value: unknown, maxChars: number, context: string): string[] {
  if (!Array.isArray(value) || value.length > 32) {
    malformed(`${context} is invalid.`);
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (
      typeof item !== "string" ||
      charLength(item) < 1 ||
      charLength(item) > maxChars ||
      /[\r\n]/.test(item) ||
      seen.has(item)
    ) {
      malformed(`${context} is invalid.`);
    }
    seen.add(item);
    result.push(item);
  }
  return result;
}

function validateCapturePolicyPayload(value: unknown): asserts value is CapturePolicyPayload {
  const record = requireRecord(value, "control.capture_policy payload");
  assertExactKeys(
    record,
    [
      "maxMessageChars",
      "maxQueueEvents",
      "maxPayloadBytes",
      "excludedEndpoints",
      "allowNetworkBodies",
    ],
    [],
    "control.capture_policy payload",
  );
  if (
    !isIntegerInRange(record.maxMessageChars, 256, MAX_TEXT_CHARS) ||
    !isIntegerInRange(record.maxQueueEvents, 1, 20_000) ||
    !isIntegerInRange(record.maxPayloadBytes, 1024, MAX_CAPTURE_POLICY_PAYLOAD_BYTES) ||
    typeof record.allowNetworkBodies !== "boolean"
  ) {
    malformed("control.capture_policy limits are invalid.");
  }
  validateCapturePolicyList(record.excludedEndpoints, 256, "capture policy excluded endpoints");
}

function validateEvent(value: unknown): asserts value is Event {
  const record = requireRecord(value, "event");
  assertExactKeys(record, ["id", "type", "timestamp", "payload"], [], "event");
  if (!isId(record.id) || !isTimestamp(record.timestamp)) {
    malformed("Event identity is invalid.");
  }
  if (record.type === "log.entry") {
    validateLogPayload(record.payload);
  } else if (record.type === "device.info") {
    validateDeviceInfoPayload(record.payload);
  } else if (record.type === "network.start") {
    validateNetworkStartPayload(record.payload);
  } else if (record.type === "network.complete") {
    validateNetworkCompletePayload(record.payload);
  } else if (record.type === "network.failure") {
    validateNetworkFailurePayload(record.payload);
  } else if (record.type === "network.cancel") {
    validateNetworkCancelPayload(record.payload);
  } else if (record.type === "network.websocket.start") {
    validateNetworkWebSocketStartPayload(record.payload);
  } else if (record.type === "network.websocket.open") {
    validateNetworkWebSocketOpenPayload(record.payload);
  } else if (record.type === "network.websocket.end") {
    validateNetworkWebSocketEndPayload(record.payload);
  } else if (record.type === "state.snapshot") {
    validateStateSnapshotPayload(record.payload);
  } else if (record.type === "state.update") {
    validateStateUpdatePayload(record.payload);
  } else if (record.type === "storage.provider") {
    validateStorageProviderPayload(record.payload);
  } else if (record.type === "query.integration") {
    validateQueryIntegrationPayload(record.payload);
  } else if (record.type === "query.query") {
    validateQueryMetadataPayload(record.payload);
  } else if (record.type === "query.mutation") {
    validateMutationMetadataPayload(record.payload);
  } else if (record.type === "query.removed") {
    validateQueryRemovedPayload(record.payload);
  } else if (record.type === "navigation.integration") {
    validateNavigationIntegrationPayload(record.payload);
  } else if (record.type === "navigation.state") {
    validateNavigationStatePayload(record.payload);
  } else if (record.type === "navigation.action") {
    validateNavigationActionPayload(record.payload);
  } else if (record.type === "command.registry") {
    validateCommandRegistryPayload(record.payload);
  } else {
    malformed("Unknown event type.");
  }
  if (utf8ByteLength(JSON.stringify(record)) > MAX_EVENT_BYTES) {
    malformed("Event exceeds the maximum serialized size.");
  }
}

function validateBatchPayload(value: unknown): asserts value is EventBatchPayload {
  const record = requireRecord(value, "event.batch payload");
  assertExactKeys(record, ["seq", "events"], ["dropped"], "event.batch payload");
  if (!isIntegerInRange(record.seq, 1, Number.MAX_SAFE_INTEGER)) {
    malformed("Batch sequence must be a positive integer.");
  }
  if (record.dropped !== undefined && !isIntegerInRange(record.dropped, 0, 1_000_000)) {
    malformed("Batch dropped count is invalid.");
  }
  if (!Array.isArray(record.events)) {
    malformed("Batch events must be an array.");
  }
  if (record.events.length > MAX_EVENTS_PER_BATCH) {
    malformed(`Batch exceeds ${MAX_EVENTS_PER_BATCH} events.`);
  }
  let totalBytes = 0;
  for (const event of record.events) {
    validateEvent(event);
    totalBytes += utf8ByteLength(JSON.stringify(event));
    if (totalBytes > MAX_BATCH_BYTES) {
      malformed("Batch exceeds the maximum serialized size.");
    }
  }
}

function validateEnvelope(raw: string): UnknownRecord {
  if (utf8ByteLength(raw) > MAX_FRAME_BYTES) {
    throw new ProtocolValidationError(
      "frame_too_large",
      `Frame exceeds the maximum size of ${MAX_FRAME_BYTES} bytes.`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ProtocolValidationError("malformed", "Message is not valid JSON.");
  }
  const record = requireRecord(parsed, "message envelope");
  assertExactKeys(record, ["v", "type", "id", "timestamp", "payload"], [], "message envelope");
  if (record.v !== PROTOCOL_VERSION) {
    const version = typeof record.v === "number" ? record.v : "unknown";
    throw new ProtocolValidationError(
      "unsupported_protocol",
      `Unsupported protocol version ${version}. Server supports version ${PROTOCOL_VERSION}.`,
    );
  }
  if (!isId(record.id) || !isTimestamp(record.timestamp) || typeof record.type !== "string") {
    malformed("Message envelope fields are invalid.");
  }
  return record;
}

export function isResumeToken(value: unknown): value is string {
  return typeof value === "string" && /^rs_[0-9a-f]{32}$/.test(value) && value.length === 35;
}

export function parseClientMessage(raw: string): ClientMessage {
  const envelope = validateEnvelope(raw);
  const payload = envelope.payload;
  if (envelope.type === "control.hello") {
    const hello = requireRecord(payload, "control.hello payload");
    assertExactKeys(
      hello,
      ["protocolVersion", "client", "capabilities", "pairingToken"],
      ["resumeToken"],
      "control.hello payload",
    );
    if (hello.protocolVersion !== PROTOCOL_VERSION) {
      const version = typeof hello.protocolVersion === "number" ? hello.protocolVersion : "unknown";
      throw new ProtocolValidationError(
        "unsupported_protocol",
        `Unsupported protocol version ${version}. Server supports version ${PROTOCOL_VERSION}.`,
      );
    }
    validateClientMetadata(hello.client);
    validateCapabilityList(hello.capabilities);
    if (!isBoundedString(hello.pairingToken, 1, MAX_PAIRING_TOKEN_CHARS)) {
      malformed("Pairing credential is missing or too long.");
    }
    const resumeToken = hello.resumeToken;
    if (resumeToken !== undefined && resumeToken !== "new" && !isResumeToken(resumeToken)) {
      malformed("Session resume token is invalid.");
    }
    return {
      v: PROTOCOL_VERSION,
      type: "control.hello",
      id: envelope.id as string,
      timestamp: envelope.timestamp as number,
      payload: {
        protocolVersion: PROTOCOL_VERSION,
        client: hello.client,
        capabilities: hello.capabilities,
        pairingToken: hello.pairingToken,
        ...(resumeToken !== undefined ? { resumeToken } : {}),
      },
    };
  }
  if (envelope.type === "event.batch") {
    validateBatchPayload(payload);
    const payloadRecord = payload as EventBatchPayload;
    return {
      v: PROTOCOL_VERSION,
      type: "event.batch",
      id: envelope.id as string,
      timestamp: envelope.timestamp as number,
      payload: {
        seq: payloadRecord.seq,
        dropped: payloadRecord.dropped ?? 0,
        events: payloadRecord.events,
      },
    };
  }
  if (envelope.type === "control.ping") {
    const ping = requireRecord(payload, "control.ping payload");
    assertExactKeys(ping, [], ["nonce"], "control.ping payload");
    if (ping.nonce !== undefined && !isBoundedString(ping.nonce, 1, 64)) {
      malformed("Ping nonce is invalid.");
    }
    return {
      v: PROTOCOL_VERSION,
      type: "control.ping",
      id: envelope.id as string,
      timestamp: envelope.timestamp as number,
      payload: ping.nonce === undefined ? {} : { nonce: ping.nonce },
    };
  }
  if (envelope.type === "control.state_edit_result") {
    validateStateEditResultPayload(payload);
    return {
      v: PROTOCOL_VERSION,
      type: "control.state_edit_result",
      id: envelope.id as string,
      timestamp: envelope.timestamp as number,
      payload: payload as StateEditResultPayload,
    };
  }
  if (envelope.type === "control.storage_response") {
    validateStorageResponsePayload(payload);
    return {
      v: PROTOCOL_VERSION,
      type: "control.storage_response",
      id: envelope.id as string,
      timestamp: envelope.timestamp as number,
      payload: payload as StorageResponsePayload,
    };
  }
  if (envelope.type === "control.query_response") {
    validateQueryResponsePayload(payload);
    return {
      v: PROTOCOL_VERSION,
      type: "control.query_response",
      id: envelope.id as string,
      timestamp: envelope.timestamp as number,
      payload: payload as QueryResponsePayload,
    };
  }
  if (envelope.type === "control.command_response") {
    validateCommandResponsePayload(payload);
    return {
      v: PROTOCOL_VERSION,
      type: "control.command_response",
      id: envelope.id as string,
      timestamp: envelope.timestamp as number,
      payload: payload as CommandResponsePayload,
    };
  }
  malformed("Unknown message type.");
}

export function parseServerMessage(raw: string): ServerMessage {
  const envelope = validateEnvelope(raw);
  const payload = envelope.payload;
  const base = {
    v: PROTOCOL_VERSION as typeof PROTOCOL_VERSION,
    id: envelope.id as string,
    timestamp: envelope.timestamp as number,
  };
  if (envelope.type === "control.welcome") {
    const welcome = requireRecord(payload, "control.welcome payload");
    assertExactKeys(
      welcome,
      [
        "sessionId",
        "protocolVersion",
        "server",
        "heartbeatIntervalMs",
        "heartbeatTimeoutMs",
        "maxFrameBytes",
        "maxBatchEvents",
        "maxQueueEvents",
        "resume",
        "capabilities",
      ],
      ["resumeToken"],
      "control.welcome payload",
    );
    if (welcome.protocolVersion !== PROTOCOL_VERSION) {
      throw new ProtocolValidationError(
        "unsupported_protocol",
        "Server negotiated an unsupported protocol version.",
      );
    }
    if (!isId(welcome.sessionId)) {
      malformed("Welcome session ID is invalid.");
    }
    const server = requireRecord(welcome.server, "server info");
    assertExactKeys(server, ["name", "version"], [], "server info");
    if (!isBoundedString(server.name, 1, 64) || !isBoundedString(server.version, 1, 32)) {
      malformed("Server metadata is invalid.");
    }
    if (
      !isIntegerInRange(welcome.heartbeatIntervalMs, 1000, 120_000) ||
      !isIntegerInRange(welcome.heartbeatTimeoutMs, 2000, 300_000) ||
      !isIntegerInRange(welcome.maxFrameBytes, 1024, MAX_WELCOME_FRAME_BYTES) ||
      !isIntegerInRange(welcome.maxBatchEvents, 1, 200) ||
      !isIntegerInRange(welcome.maxQueueEvents, 1, 10_000) ||
      typeof welcome.resume !== "boolean"
    ) {
      malformed("Welcome limits are invalid.");
    }
    const resumeToken = welcome.resumeToken;
    if ((welcome.resume || resumeToken !== undefined) && !isResumeToken(resumeToken)) {
      malformed("Session resume token is invalid.");
    }
    validateCapabilityList(welcome.capabilities);
    return {
      ...base,
      type: "control.welcome",
      payload: {
        sessionId: welcome.sessionId,
        protocolVersion: PROTOCOL_VERSION,
        server: { name: server.name as string, version: server.version as string },
        heartbeatIntervalMs: welcome.heartbeatIntervalMs,
        heartbeatTimeoutMs: welcome.heartbeatTimeoutMs,
        maxFrameBytes: welcome.maxFrameBytes,
        maxBatchEvents: welcome.maxBatchEvents,
        maxQueueEvents: welcome.maxQueueEvents,
        resume: welcome.resume,
        ...(typeof resumeToken === "string" ? { resumeToken } : {}),
        capabilities: welcome.capabilities,
      },
    };
  }
  if (envelope.type === "control.ack") {
    const ack = requireRecord(payload, "control.ack payload");
    assertExactKeys(
      ack,
      ["ref", "seq", "accepted", "rejected", "duplicates", "dropped"],
      [],
      "control.ack payload",
    );
    if (
      !isId(ack.ref) ||
      !isIntegerInRange(ack.seq, 1, Number.MAX_SAFE_INTEGER) ||
      !isIntegerInRange(ack.accepted, 0, MAX_EVENTS_PER_BATCH) ||
      !isIntegerInRange(ack.rejected, 0, MAX_EVENTS_PER_BATCH) ||
      !isIntegerInRange(ack.duplicates, 0, MAX_EVENTS_PER_BATCH) ||
      !isIntegerInRange(ack.dropped, 0, 1_000_000)
    ) {
      malformed("Ack payload is invalid.");
    }
    return {
      ...base,
      type: "control.ack",
      payload: {
        ref: ack.ref,
        seq: ack.seq,
        accepted: ack.accepted,
        rejected: ack.rejected,
        duplicates: ack.duplicates,
        dropped: ack.dropped,
      },
    };
  }
  if (envelope.type === "control.pong") {
    const pong = requireRecord(payload, "control.pong payload");
    assertExactKeys(pong, ["ref"], ["nonce"], "control.pong payload");
    if (!isId(pong.ref) || (pong.nonce !== undefined && !isBoundedString(pong.nonce, 1, 64))) {
      malformed("Pong payload is invalid.");
    }
    return {
      ...base,
      type: "control.pong",
      payload: pong.nonce === undefined ? { ref: pong.ref } : { ref: pong.ref, nonce: pong.nonce },
    };
  }
  if (envelope.type === "control.rejected") {
    const rejected = requireRecord(payload, "control.rejected payload");
    assertExactKeys(rejected, ["code", "message"], ["retryAfterMs"], "control.rejected payload");
    if (
      !isRejectionCode(rejected.code) ||
      !isBoundedString(rejected.message, 1, MAX_REJECTION_MESSAGE_CHARS) ||
      (rejected.retryAfterMs !== undefined &&
        !isIntegerInRange(rejected.retryAfterMs, 0, 3_600_000))
    ) {
      malformed("Rejection payload is invalid.");
    }
    return {
      ...base,
      type: "control.rejected",
      payload:
        rejected.retryAfterMs === undefined
          ? { code: rejected.code, message: rejected.message }
          : { code: rejected.code, message: rejected.message, retryAfterMs: rejected.retryAfterMs },
    };
  }
  if (envelope.type === "control.state_edit") {
    validateStateEditPayload(payload);
    return {
      ...base,
      type: "control.state_edit",
      payload: payload as StateEditPayload,
    };
  }
  if (envelope.type === "control.state_resync") {
    validateStateResyncPayload(payload);
    return {
      ...base,
      type: "control.state_resync",
      payload:
        (payload as StateResyncPayload).storeId === undefined
          ? { requestId: (payload as StateResyncPayload).requestId }
          : {
              requestId: (payload as StateResyncPayload).requestId,
              storeId: (payload as StateResyncPayload).storeId,
            },
    };
  }
  if (envelope.type === "control.storage_request") {
    validateStorageRequestPayload(payload);
    return {
      ...base,
      type: "control.storage_request",
      payload: payload as StorageRequestPayload,
    };
  }
  if (envelope.type === "control.query_request") {
    validateQueryRequestPayload(payload);
    return {
      ...base,
      type: "control.query_request",
      payload: payload as QueryRequestPayload,
    };
  }
  if (envelope.type === "control.command_request") {
    validateCommandRequestPayload(payload);
    return {
      ...base,
      type: "control.command_request",
      payload: payload as CommandRequestPayload,
    };
  }
  if (envelope.type === "control.capture_policy") {
    validateCapturePolicyPayload(payload);
    return {
      ...base,
      type: "control.capture_policy",
      payload: payload as CapturePolicyPayload,
    };
  }
  malformed("Unknown message type.");
}

export function serializeClientMessage(message: ClientMessage): string {
  return JSON.stringify(message);
}

export function serializeServerMessage(message: ServerMessage): string {
  return JSON.stringify(message);
}
