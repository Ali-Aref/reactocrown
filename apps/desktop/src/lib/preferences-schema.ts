export type ThemePreference = "dark" | "light" | "system";
export type ResolvedTheme = "dark" | "light";
export type InspectorPosition = "right" | "bottom";
export type WorkspacePreference = "welcome" | "demo";

export interface AppPreferences {
  schemaVersion: 1;
  theme: ThemePreference;
  sidebarCollapsed: boolean;
  inspectorPosition: InspectorPosition;
  inspectorWidth: number;
  inspectorHeight: number;
  port: number;
  workspace: WorkspacePreference;
  preserveNetworkRequests: boolean;
}

export const PREFERENCES_SCHEMA_VERSION = 1 as const;
export const DEFAULT_PORT = 9090;
export const MIN_PORT = 1024;
export const MAX_PORT = 65535;
export const MIN_INSPECTOR_WIDTH = 320;
export const MAX_INSPECTOR_WIDTH = 760;
export const DEFAULT_INSPECTOR_WIDTH = 380;
export const MIN_INSPECTOR_HEIGHT = 200;
export const MAX_INSPECTOR_HEIGHT = 560;
export const DEFAULT_INSPECTOR_HEIGHT = 300;

export const PREFERENCES_STORAGE_KEY = "reactocrown.preferences.v1";
export const THEME_CACHE_KEY = "reactocrown.theme-cache.v1";

export const DEFAULT_PREFERENCES: AppPreferences = {
  schemaVersion: PREFERENCES_SCHEMA_VERSION,
  theme: "dark",
  sidebarCollapsed: false,
  inspectorPosition: "right",
  inspectorWidth: DEFAULT_INSPECTOR_WIDTH,
  inspectorHeight: DEFAULT_INSPECTOR_HEIGHT,
  port: DEFAULT_PORT,
  workspace: "welcome",
  preserveNetworkRequests: true,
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

function parseTheme(value: unknown): ThemePreference {
  return value === "dark" || value === "light" || value === "system" ? value : "dark";
}

function parseInspectorPosition(value: unknown): InspectorPosition {
  return value === "right" || value === "bottom" ? value : "right";
}

function parseWorkspace(value: unknown): WorkspacePreference {
  return value === "welcome" || value === "demo" ? value : "welcome";
}

/**
 * Mirrors the Rust normalizer so web previews and hand-edited preference files
 * cannot put the shell into an unsupported state.
 */
export function normalizePreferences(input: unknown): AppPreferences {
  if (!isRecord(input)) {
    return { ...DEFAULT_PREFERENCES };
  }

  if (typeof input.schemaVersion === "number" && input.schemaVersion > PREFERENCES_SCHEMA_VERSION) {
    return { ...DEFAULT_PREFERENCES };
  }

  const port =
    typeof input.port === "number" && isValidPort(input.port) ? input.port : DEFAULT_PORT;

  return {
    schemaVersion: PREFERENCES_SCHEMA_VERSION,
    theme: parseTheme(input.theme),
    sidebarCollapsed:
      typeof input.sidebarCollapsed === "boolean"
        ? input.sidebarCollapsed
        : DEFAULT_PREFERENCES.sidebarCollapsed,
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
    preserveNetworkRequests:
      typeof input.preserveNetworkRequests === "boolean"
        ? input.preserveNetworkRequests
        : DEFAULT_PREFERENCES.preserveNetworkRequests,
  };
}

export function websocketAddress(port: number): string {
  return `ws://127.0.0.1:${isValidPort(port) ? port : DEFAULT_PORT}`;
}
