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
      schemaVersion: 1,
      theme: "dark",
      sidebarCollapsed: false,
      inspectorPosition: "right",
      inspectorWidth: 380,
      inspectorHeight: 300,
      port: 9090,
      workspace: "welcome",
      preserveNetworkRequests: true,
    });
    expect(DEFAULT_INSPECTOR_WIDTH).toBe(380);
    expect(DEFAULT_INSPECTOR_HEIGHT).toBe(300);
  });

  it("falls back to defaults for non-object input", () => {
    expect(normalizePreferences(null)).toEqual(DEFAULT_PREFERENCES);
    expect(normalizePreferences("dark")).toEqual(DEFAULT_PREFERENCES);
    expect(normalizePreferences([1, 2])).toEqual(DEFAULT_PREFERENCES);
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
    expect(normalizePreferences({ schemaVersion: 2, theme: "light", workspace: "demo" })).toEqual(
      DEFAULT_PREFERENCES,
    );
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
