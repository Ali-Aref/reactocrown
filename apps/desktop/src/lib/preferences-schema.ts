export type ThemePreference = "dark" | "light" | "system";
export type ResolvedTheme = "dark" | "light";
export type InspectorPosition = "right" | "bottom";
export type WorkspacePreference = "welcome" | "demo";
export type DensityPreference = "compact" | "comfortable";
export type FontSizePreference = "small" | "medium" | "large";
export type AccentPreference = "teal";
export type StartupWorkspacePreference = "previous" | "welcome" | "demo";
export type PaletteShortcutKey = "k" | "p";
export type SidebarShortcutKey = "b" | "s";
export type SearchShortcutKey = "f" | "g";

export interface AppPreferences {
  schemaVersion: 4;
  theme: ThemePreference;
  density: DensityPreference;
  fontSize: FontSizePreference;
  accent: AccentPreference;
  sidebarCollapsed: boolean;
  inspectorPosition: InspectorPosition;
  inspectorWidth: number;
  inspectorHeight: number;
  port: number;
  workspace: WorkspacePreference;
  preserveNetworkRequests: boolean;
  startupWorkspace: StartupWorkspacePreference;
  autoStartServer: boolean;
  reopenPreviousSession: boolean;
  rememberedSessionId: string | null;
  pairingTtlMinutes: number;
  maxLogsPerSession: number;
  maxRequestsPerSession: number;
  retentionDays: number;
  autoCleanup: boolean;
  maxSessions: number;
  maxTotalSessionMb: number;
  maxMessageChars: number;
  maxPayloadKb: number;
  maxImportMb: number;
  sdkMaxQueueEvents: number;
  allowNetworkBodyCapture: boolean;
  revealSensitiveValues: boolean;
  redactionFields: string[];
  redactionHeaders: string[];
  redactionQueryParams: string[];
  excludedEndpoints: string[];
  shortcutsEnabled: boolean;
  shortcutPalette: PaletteShortcutKey;
  shortcutSidebar: SidebarShortcutKey;
  shortcutSearch: SearchShortcutKey;
}

export const PREFERENCES_SCHEMA_VERSION = 4 as const;
export const DEFAULT_PORT = 9090;
export const MIN_PORT = 1024;
export const MAX_PORT = 65535;
export const MIN_INSPECTOR_WIDTH = 320;
export const MAX_INSPECTOR_WIDTH = 760;
export const DEFAULT_INSPECTOR_WIDTH = 380;
export const MIN_INSPECTOR_HEIGHT = 200;
export const MAX_INSPECTOR_HEIGHT = 560;
export const DEFAULT_INSPECTOR_HEIGHT = 300;
export const DEFAULT_PAIRING_TTL_MINUTES = 480;
export const MIN_PAIRING_TTL_MINUTES = 5;
export const MAX_PAIRING_TTL_MINUTES = 1440;
export const DEFAULT_MAX_LOGS_PER_SESSION = 100_000;
export const DEFAULT_MAX_REQUESTS_PER_SESSION = 50_000;
export const DEFAULT_RETENTION_DAYS = 14;
export const DEFAULT_MAX_SESSIONS = 200;
export const DEFAULT_MAX_TOTAL_SESSION_MB = 512;
export const DEFAULT_MAX_MESSAGE_CHARS = 8192;
export const DEFAULT_MAX_PAYLOAD_KB = 32;
export const DEFAULT_MAX_IMPORT_MB = 64;
export const DEFAULT_SDK_MAX_QUEUE_EVENTS = 20_000;

export const MAX_RULE_LIST_ITEMS = 32;
export const MAX_RULE_ITEM_CHARS = 64;
export const MAX_EXCLUDED_ENDPOINT_CHARS = 256;

export const PREFERENCES_STORAGE_KEY = "reactocrown.preferences.v1";
export const THEME_CACHE_KEY = "reactocrown.theme-cache.v1";

function clonePreferences(preferences: AppPreferences): AppPreferences {
  return {
    ...preferences,
    redactionFields: [...preferences.redactionFields],
    redactionHeaders: [...preferences.redactionHeaders],
    redactionQueryParams: [...preferences.redactionQueryParams],
    excludedEndpoints: [...preferences.excludedEndpoints],
  };
}

export const DEFAULT_PREFERENCES: AppPreferences = {
  schemaVersion: PREFERENCES_SCHEMA_VERSION,
  theme: "dark",
  density: "comfortable",
  fontSize: "medium",
  accent: "teal",
  sidebarCollapsed: false,
  inspectorPosition: "right",
  inspectorWidth: DEFAULT_INSPECTOR_WIDTH,
  inspectorHeight: DEFAULT_INSPECTOR_HEIGHT,
  port: DEFAULT_PORT,
  workspace: "welcome",
  preserveNetworkRequests: true,
  startupWorkspace: "previous",
  autoStartServer: true,
  reopenPreviousSession: false,
  rememberedSessionId: null,
  pairingTtlMinutes: DEFAULT_PAIRING_TTL_MINUTES,
  maxLogsPerSession: DEFAULT_MAX_LOGS_PER_SESSION,
  maxRequestsPerSession: DEFAULT_MAX_REQUESTS_PER_SESSION,
  retentionDays: DEFAULT_RETENTION_DAYS,
  autoCleanup: true,
  maxSessions: DEFAULT_MAX_SESSIONS,
  maxTotalSessionMb: DEFAULT_MAX_TOTAL_SESSION_MB,
  maxMessageChars: DEFAULT_MAX_MESSAGE_CHARS,
  maxPayloadKb: DEFAULT_MAX_PAYLOAD_KB,
  maxImportMb: DEFAULT_MAX_IMPORT_MB,
  sdkMaxQueueEvents: DEFAULT_SDK_MAX_QUEUE_EVENTS,
  allowNetworkBodyCapture: true,
  revealSensitiveValues: true,
  redactionFields: [],
  redactionHeaders: [],
  redactionQueryParams: [],
  excludedEndpoints: [],
  shortcutsEnabled: true,
  shortcutPalette: "k",
  shortcutSidebar: "b",
  shortcutSearch: "f",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isValidPort(value: number): boolean {
  return Number.isInteger(value) && value >= MIN_PORT && value <= MAX_PORT;
}

export function parsePortInput(input: string): number | null {
  const trimmed = input.trim();
  if (!/^\d{1,5}$/.test(trimmed)) {
    return null;
  }
  const parsed = Number.parseInt(trimmed, 10);
  return isValidPort(parsed) ? parsed : null;
}

function clampInteger(value: unknown, minimum: number, maximum: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(maximum, Math.max(minimum, Math.round(value)));
}

function parseBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

export function parseRuleList(
  input: unknown,
  maxChars = MAX_RULE_ITEM_CHARS,
  maxItems = MAX_RULE_LIST_ITEMS,
): string[] {
  const rawItems =
    typeof input === "string" ? input.split(/[\n,]+/) : Array.isArray(input) ? input : [];
  const result: string[] = [];
  for (const item of rawItems) {
    if (typeof item !== "string") {
      continue;
    }
    const cleaned = item.trim();
    let hasControl = false;
    for (const char of cleaned) {
      const code = char.charCodeAt(0);
      if (code <= 0x1f || code === 0x7f) {
        hasControl = true;
        break;
      }
    }
    if (cleaned.length === 0 || Array.from(cleaned).length > maxChars || hasControl) {
      continue;
    }
    if (!result.includes(cleaned)) {
      result.push(cleaned);
    }
    if (result.length >= maxItems) {
      break;
    }
  }
  return result;
}

function parseTheme(value: unknown): ThemePreference {
  return value === "dark" || value === "light" || value === "system" ? value : "dark";
}

function parseDensity(value: unknown): DensityPreference {
  return value === "compact" || value === "comfortable" ? value : "comfortable";
}

function parseFontSize(value: unknown): FontSizePreference {
  return value === "small" || value === "medium" || value === "large" ? value : "medium";
}

function parseInspectorPosition(value: unknown): InspectorPosition {
  return value === "right" || value === "bottom" ? value : "right";
}

function parseWorkspace(value: unknown): WorkspacePreference {
  return value === "welcome" || value === "demo" ? value : "welcome";
}

function parseStartupWorkspace(value: unknown): StartupWorkspacePreference {
  return value === "previous" || value === "welcome" || value === "demo" ? value : "previous";
}

function parseRememberedSessionId(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return /^[A-Za-z0-9._:-]{1,64}$/.test(trimmed) ? trimmed : null;
}

function parseShortcut<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

/**
 * Mirrors the Rust normalizer so web previews and hand-edited preference files
 * cannot put the shell into an unsupported state. Schema v1 documents migrate
 * in place by falling back to safe defaults for the new fields.
 */
export function normalizePreferences(input: unknown): AppPreferences {
  if (!isRecord(input)) {
    return clonePreferences(DEFAULT_PREFERENCES);
  }

  if (typeof input.schemaVersion === "number" && input.schemaVersion > PREFERENCES_SCHEMA_VERSION) {
    return clonePreferences(DEFAULT_PREFERENCES);
  }

  const port =
    typeof input.port === "number" && isValidPort(input.port) ? input.port : DEFAULT_PORT;
  const isLegacySchema = typeof input.schemaVersion !== "number" || input.schemaVersion < 4;

  return {
    schemaVersion: PREFERENCES_SCHEMA_VERSION,
    theme: parseTheme(input.theme),
    density: parseDensity(input.density),
    fontSize: parseFontSize(input.fontSize),
    accent: "teal",
    sidebarCollapsed: parseBoolean(input.sidebarCollapsed, DEFAULT_PREFERENCES.sidebarCollapsed),
    inspectorPosition: parseInspectorPosition(input.inspectorPosition),
    inspectorWidth: clampInteger(
      input.inspectorWidth,
      MIN_INSPECTOR_WIDTH,
      MAX_INSPECTOR_WIDTH,
      DEFAULT_INSPECTOR_WIDTH,
    ),
    inspectorHeight: clampInteger(
      input.inspectorHeight,
      MIN_INSPECTOR_HEIGHT,
      MAX_INSPECTOR_HEIGHT,
      DEFAULT_INSPECTOR_HEIGHT,
    ),
    port,
    workspace: parseWorkspace(input.workspace),
    preserveNetworkRequests: parseBoolean(
      input.preserveNetworkRequests,
      DEFAULT_PREFERENCES.preserveNetworkRequests,
    ),
    startupWorkspace: parseStartupWorkspace(input.startupWorkspace),
    autoStartServer: parseBoolean(input.autoStartServer, DEFAULT_PREFERENCES.autoStartServer),
    reopenPreviousSession: parseBoolean(
      input.reopenPreviousSession,
      DEFAULT_PREFERENCES.reopenPreviousSession,
    ),
    rememberedSessionId: parseRememberedSessionId(input.rememberedSessionId),
    pairingTtlMinutes: clampInteger(
      isLegacySchema && input.pairingTtlMinutes === 30
        ? DEFAULT_PAIRING_TTL_MINUTES
        : input.pairingTtlMinutes,
      MIN_PAIRING_TTL_MINUTES,
      MAX_PAIRING_TTL_MINUTES,
      DEFAULT_PAIRING_TTL_MINUTES,
    ),
    maxLogsPerSession: clampInteger(
      input.maxLogsPerSession,
      100,
      1_000_000,
      DEFAULT_MAX_LOGS_PER_SESSION,
    ),
    maxRequestsPerSession: clampInteger(
      input.maxRequestsPerSession,
      100,
      500_000,
      DEFAULT_MAX_REQUESTS_PER_SESSION,
    ),
    retentionDays: clampInteger(input.retentionDays, 1, 365, DEFAULT_RETENTION_DAYS),
    autoCleanup: parseBoolean(input.autoCleanup, DEFAULT_PREFERENCES.autoCleanup),
    maxSessions: clampInteger(input.maxSessions, 1, 5000, DEFAULT_MAX_SESSIONS),
    maxTotalSessionMb: clampInteger(
      input.maxTotalSessionMb,
      16,
      8192,
      DEFAULT_MAX_TOTAL_SESSION_MB,
    ),
    maxMessageChars: clampInteger(
      input.maxMessageChars,
      256,
      DEFAULT_MAX_MESSAGE_CHARS,
      DEFAULT_MAX_MESSAGE_CHARS,
    ),
    maxPayloadKb: clampInteger(input.maxPayloadKb, 1, 64, DEFAULT_MAX_PAYLOAD_KB),
    maxImportMb: clampInteger(input.maxImportMb, 1, 256, DEFAULT_MAX_IMPORT_MB),
    sdkMaxQueueEvents: clampInteger(
      input.sdkMaxQueueEvents,
      10,
      DEFAULT_SDK_MAX_QUEUE_EVENTS,
      DEFAULT_SDK_MAX_QUEUE_EVENTS,
    ),
    allowNetworkBodyCapture: parseBoolean(
      input.allowNetworkBodyCapture,
      DEFAULT_PREFERENCES.allowNetworkBodyCapture,
    ),
    revealSensitiveValues: parseBoolean(
      input.revealSensitiveValues,
      DEFAULT_PREFERENCES.revealSensitiveValues,
    ),
    redactionFields: parseRuleList(input.redactionFields),
    redactionHeaders: parseRuleList(input.redactionHeaders),
    redactionQueryParams: parseRuleList(input.redactionQueryParams),
    excludedEndpoints: parseRuleList(
      input.excludedEndpoints,
      MAX_EXCLUDED_ENDPOINT_CHARS,
      MAX_RULE_LIST_ITEMS,
    ),
    shortcutsEnabled: parseBoolean(input.shortcutsEnabled, DEFAULT_PREFERENCES.shortcutsEnabled),
    shortcutPalette: parseShortcut(input.shortcutPalette, ["k", "p"] as const, "k"),
    shortcutSidebar: parseShortcut(input.shortcutSidebar, ["b", "s"] as const, "b"),
    shortcutSearch: parseShortcut(input.shortcutSearch, ["f", "g"] as const, "f"),
  };
}

export function websocketAddress(port: number): string {
  return `ws://127.0.0.1:${isValidPort(port) ? port : DEFAULT_PORT}`;
}
