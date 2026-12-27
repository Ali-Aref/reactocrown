import { describe, expect, it } from "vitest";
import {
  DEFAULT_INSPECTOR_HEIGHT,
  DEFAULT_INSPECTOR_WIDTH,
  DEFAULT_PREFERENCES,
  MAX_INSPECTOR_HEIGHT,
  MAX_INSPECTOR_WIDTH,
  MAX_PORT,
  MIN_INSPECTOR_HEIGHT,
  MIN_INSPECTOR_WIDTH,
  MIN_PORT,
  normalizePreferences,
  parsePortInput,
  websocketAddress,
} from "@/lib/preferences-schema";

describe("preferences schema", () => {
  it("uses Figma-matched stable defaults", () => {
    expect(DEFAULT_PREFERENCES).toEqual({
      schemaVersion: 4,
      theme: "dark",
      density: "comfortable",
      fontSize: "medium",
      accent: "teal",
      sidebarCollapsed: false,
      inspectorPosition: "right",
      inspectorWidth: 380,
      inspectorHeight: 300,
      port: 9090,
      workspace: "welcome",
      preserveNetworkRequests: true,
      startupWorkspace: "previous",
      autoStartServer: true,
      reopenPreviousSession: false,
      rememberedSessionId: null,
      pairingTtlMinutes: 480,
      maxLogsPerSession: 100_000,
      maxRequestsPerSession: 50_000,
      retentionDays: 14,
      autoCleanup: true,
      maxSessions: 200,
      maxTotalSessionMb: 512,
      maxMessageChars: 8192,
      maxPayloadKb: 32,
      maxImportMb: 64,
      sdkMaxQueueEvents: 20_000,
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
    });
    expect(DEFAULT_INSPECTOR_WIDTH).toBe(380);
    expect(DEFAULT_INSPECTOR_HEIGHT).toBe(300);
  });

  it("falls back to defaults for non-object input without sharing mutable array defaults", () => {
    expect(normalizePreferences(null)).toEqual(DEFAULT_PREFERENCES);
    expect(normalizePreferences("dark")).toEqual(DEFAULT_PREFERENCES);
    expect(normalizePreferences([1, 2])).toEqual(DEFAULT_PREFERENCES);
    const fallback = normalizePreferences(null);
    fallback.redactionFields.push("mutated");
    expect(DEFAULT_PREFERENCES.redactionFields).toEqual([]);
    expect(normalizePreferences(null).redactionFields).toEqual([]);
  });

  it("normalizes invalid enum and boolean values", () => {
    const normalized = normalizePreferences({
      theme: "neon",
      sidebarCollapsed: "yes",
      inspectorPosition: "left",
      workspace: "device",
    });
    expect(normalized.theme).toBe("dark");
    expect(normalized.sidebarCollapsed).toBe(false);
    expect(normalized.inspectorPosition).toBe("right");
    expect(normalized.workspace).toBe("welcome");
  });

  it("clamps inspector dimensions and rounds fractional values", () => {
    expect(normalizePreferences({ inspectorWidth: 9999, inspectorHeight: 1 }).inspectorWidth).toBe(
      MAX_INSPECTOR_WIDTH,
    );
    expect(normalizePreferences({ inspectorHeight: 1 }).inspectorHeight).toBe(MIN_INSPECTOR_HEIGHT);
    expect(normalizePreferences({ inspectorWidth: 1 }).inspectorWidth).toBe(MIN_INSPECTOR_WIDTH);
    expect(normalizePreferences({ inspectorHeight: 9999 }).inspectorHeight).toBe(
      MAX_INSPECTOR_HEIGHT,
    );
    expect(normalizePreferences({ inspectorWidth: 412.6 }).inspectorWidth).toBe(413);
    expect(normalizePreferences({ inspectorWidth: Number.NaN }).inspectorWidth).toBe(
      DEFAULT_INSPECTOR_WIDTH,
    );
  });

  it("rejects invalid ports and resets them to the default", () => {
    expect(normalizePreferences({ port: 80 }).port).toBe(9090);
    expect(normalizePreferences({ port: 0 }).port).toBe(9090);
    expect(normalizePreferences({ port: 70000 }).port).toBe(9090);
    expect(normalizePreferences({ port: 1024.5 }).port).toBe(9090);
    expect(normalizePreferences({ port: MIN_PORT }).port).toBe(MIN_PORT);
    expect(normalizePreferences({ port: MAX_PORT }).port).toBe(MAX_PORT);
    expect(normalizePreferences({ port: 9191 }).port).toBe(9191);
  });

  it("discards fields from unsupported future schema versions", () => {
    expect(normalizePreferences({ schemaVersion: 5, theme: "light", workspace: "demo" })).toEqual(
      DEFAULT_PREFERENCES,
    );
  });

  it("migrates schema v1 values and defaults new settings safely", () => {
    const migrated = normalizePreferences({
      schemaVersion: 1,
      theme: "light",
      sidebarCollapsed: true,
      port: 9150,
    });
    expect(migrated.schemaVersion).toBe(4);
    expect(migrated.theme).toBe("light");
    expect(migrated.sidebarCollapsed).toBe(true);
    expect(migrated.port).toBe(9150);
    expect(migrated.autoStartServer).toBe(true);
    expect(migrated.maxSessions).toBe(200);
    expect(migrated.revealSensitiveValues).toBe(true);
    expect(migrated.pairingTtlMinutes).toBe(480);
  });

  it("migrates schema v2 preferences to reveal sensitive values by default", () => {
    const migrated = normalizePreferences({
      schemaVersion: 2,
      theme: "light",
      allowNetworkBodyCapture: false,
    });
    expect(migrated.schemaVersion).toBe(4);
    expect(migrated.theme).toBe("light");
    expect(migrated.allowNetworkBodyCapture).toBe(false);
    expect(migrated.revealSensitiveValues).toBe(true);

    const explicit = normalizePreferences({ schemaVersion: 4, revealSensitiveValues: false });
    expect(explicit.revealSensitiveValues).toBe(false);
  });

  it("migrates the legacy 30-minute pairing default to 8 hours", () => {
    expect(
      normalizePreferences({ schemaVersion: 3, pairingTtlMinutes: 30 }).pairingTtlMinutes,
    ).toBe(480);
    expect(
      normalizePreferences({ schemaVersion: 4, pairingTtlMinutes: 30 }).pairingTtlMinutes,
    ).toBe(30);
    expect(normalizePreferences({ pairingTtlMinutes: 99999 }).pairingTtlMinutes).toBe(1440);
  });

  it("normalizes capture, privacy and shortcut preferences", () => {
    const normalized = normalizePreferences({
      density: "compact",
      fontSize: "large",
      accent: "violet",
      startupWorkspace: "demo",
      pairingTtlMinutes: 1,
      maxLogsPerSession: 1,
      maxRequestsPerSession: 99999999,
      retentionDays: 999,
      maxSessions: 99999,
      maxTotalSessionMb: 5,
      maxMessageChars: 10,
      maxPayloadKb: 999,
      maxImportMb: 999,
      sdkMaxQueueEvents: 1,
      redactionFields: [" customerEmail ", "customerEmail", "", "bad\nfield"],
      redactionHeaders: ["x-tenant-secret"],
      redactionQueryParams: ["shareToken", "shareToken"],
      excludedEndpoints: [" /v1/health ", "/v1/health"],
      shortcutPalette: "p",
      shortcutSidebar: "z",
      shortcutSearch: "g",
      rememberedSessionId: "../unsafe",
    });
    expect(normalized.density).toBe("compact");
    expect(normalized.fontSize).toBe("large");
    expect(normalized.accent).toBe("teal");
    expect(normalized.startupWorkspace).toBe("demo");
    expect(normalized.pairingTtlMinutes).toBe(5);
    expect(normalized.maxLogsPerSession).toBe(100);
    expect(normalized.maxRequestsPerSession).toBe(500_000);
    expect(normalized.retentionDays).toBe(365);
    expect(normalized.maxSessions).toBe(5000);
    expect(normalized.maxTotalSessionMb).toBe(16);
    expect(normalized.maxMessageChars).toBe(256);
    expect(normalized.maxPayloadKb).toBe(64);
    expect(normalized.maxImportMb).toBe(256);
    expect(normalized.sdkMaxQueueEvents).toBe(10);
    expect(normalized.redactionFields).toEqual(["customerEmail"]);
    expect(normalized.redactionHeaders).toEqual(["x-tenant-secret"]);
    expect(normalized.redactionQueryParams).toEqual(["shareToken"]);
    expect(normalized.excludedEndpoints).toEqual(["/v1/health"]);
    expect(normalized.shortcutPalette).toBe("p");
    expect(normalized.shortcutSidebar).toBe("b");
    expect(normalized.shortcutSearch).toBe("g");
    expect(normalized.rememberedSessionId).toBeNull();
  });

  it("parses only whole ports in the allowed range", () => {
    expect(parsePortInput("9090")).toBe(9090);
    expect(parsePortInput(" 1024 ")).toBe(1024);
    expect(parsePortInput("65535")).toBe(65535);
    expect(parsePortInput("1023")).toBeNull();
    expect(parsePortInput("65536")).toBeNull();
    expect(parsePortInput("9090.5")).toBeNull();
    expect(parsePortInput("abc")).toBeNull();
    expect(parsePortInput("")).toBeNull();
    expect(parsePortInput("-1")).toBeNull();
  });

  it("builds a loopback WebSocket address", () => {
    expect(websocketAddress(9090)).toBe("ws://127.0.0.1:9090");
    expect(websocketAddress(9123)).toBe("ws://127.0.0.1:9123");
    expect(websocketAddress(80)).toBe("ws://127.0.0.1:9090");
  });
});
