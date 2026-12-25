import {
  MAX_NAVIGATION_DEPTH,
  MAX_NAVIGATION_LABEL_CHARS,
  MAX_NAVIGATION_NAME_CHARS,
  MAX_NAVIGATION_NODES,
  MAX_NAVIGATION_PARAM_ITEMS,
  MAX_NAVIGATION_PARAM_STRING_CHARS,
  MAX_NAVIGATION_PATH_CHARS,
  MAX_NAVIGATION_STACK_DEPTH,
  MAX_SAFE_INTEGER,
  NAVIGATION_ACTION_KINDS,
  NAVIGATION_NAVIGATOR_TYPES,
  NAVIGATION_NODE_KINDS,
  NAVIGATION_PROVIDERS,
  utf8ByteLength,
  type JsonValue,
  type NavigationActionKind,
  type NavigationActionPayload,
  type NavigationIntegrationPayload,
  type NavigationNavigatorType,
  type NavigationNodeKind,
  type NavigationNodePayload,
  type NavigationProvider,
  type NavigationStatePayload,
} from "@reactocrown/protocol";
import { createRedactor, type Redactor } from "./redaction";
import { safeSerialize } from "./serialize";
import type { RedactionConfig } from "./types";

const TRUNCATION_MARKER = "…[truncated]";
const TRUNCATION_MARKER_CHARS = Array.from(TRUNCATION_MARKER).length;
const NAVIGATION_ID_PATTERN = /^[A-Za-z0-9._:-]{1,64}$/;
const MAX_NAVIGATION_STATE_BYTES = 56 * 1024;
const MAX_NAVIGATION_PARAM_BYTES_CEILING = 8 * 1024;
const DEFAULT_MAX_NAVIGATION_PARAM_BYTES = 2048;
const MAX_NAVIGATION_TRACKED_NODES_CEILING = MAX_NAVIGATION_NODES;
const DEFAULT_MAX_NAVIGATION_NODES = 100;

export interface NavigationBoundsConfig {
  /** Maximum normalized nodes retained per snapshot (default 100, ceiling 200). */
  maxNodes?: number;
  /** Maximum serialized bytes captured per route params object (default 2048, ceiling 8192). */
  maxParamBytes?: number;
  /** Client-side redaction rules applied to route names, paths and params. */
  redaction?: RedactionConfig;
}

export interface ResolvedNavigationBounds {
  maxNodes: number;
  maxParamBytes: number;
}

export function resolveNavigationBounds(config?: NavigationBoundsConfig): ResolvedNavigationBounds {
  const maxNodes =
    typeof config?.maxNodes === "number" && Number.isFinite(config.maxNodes)
      ? Math.min(MAX_NAVIGATION_TRACKED_NODES_CEILING, Math.max(1, Math.round(config.maxNodes)))
      : DEFAULT_MAX_NAVIGATION_NODES;
  const maxParamBytes =
    typeof config?.maxParamBytes === "number" && Number.isFinite(config.maxParamBytes)
      ? Math.min(
          MAX_NAVIGATION_PARAM_BYTES_CEILING,
          Math.max(256, Math.round(config.maxParamBytes)),
        )
      : DEFAULT_MAX_NAVIGATION_PARAM_BYTES;
  return { maxNodes, maxParamBytes };
}

export function buildNavigationRedactor(config?: NavigationBoundsConfig): Redactor {
  return createRedactor({
    fields: config?.redaction?.fields,
    headers: config?.redaction?.headers,
    queryParams: config?.redaction?.queryParams,
    secrets: config?.redaction?.secrets,
    builtInDefaults: config?.redaction?.builtInDefaults === true,
  });
}

function isProvider(value: unknown): value is NavigationProvider {
  return typeof value === "string" && (NAVIGATION_PROVIDERS as readonly string[]).includes(value);
}

function isNodeKind(value: unknown): value is NavigationNodeKind {
  return typeof value === "string" && (NAVIGATION_NODE_KINDS as readonly string[]).includes(value);
}

function isNavigatorType(value: unknown): value is NavigationNavigatorType {
  return (
    typeof value === "string" && (NAVIGATION_NAVIGATOR_TYPES as readonly string[]).includes(value)
  );
}

function isActionKind(value: unknown): value is NavigationActionKind {
  return (
    typeof value === "string" && (NAVIGATION_ACTION_KINDS as readonly string[]).includes(value)
  );
}

function isNavigationId(value: unknown): value is string {
  return typeof value === "string" && NAVIGATION_ID_PATTERN.test(value);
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

function stripControlCharacters(value: string): string {
  let result = "";
  for (const char of value) {
    const code = char.charCodeAt(0);
    result += code <= 0x1f || code === 0x7f ? " " : char;
  }
  return result;
}

export function sanitizeNavigationText(
  value: unknown,
  redactor: Redactor,
  maxChars: number,
): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const redacted = redactor.redactString(value);
  const cleaned = stripControlCharacters(redacted).replace(/\s+/g, " ").trim();
  if (cleaned.length === 0) {
    return undefined;
  }
  return boundedChars(cleaned, maxChars);
}

export function sanitizeNavigationPath(value: unknown, redactor: Redactor): string | undefined {
  return sanitizeNavigationText(value, redactor, MAX_NAVIGATION_PATH_CHARS);
}

function hasTruncationMarker(text: string): boolean {
  return (
    text.includes("[Object truncated") ||
    text.includes(TRUNCATION_MARKER) ||
    text.includes("[MaxDepth]") ||
    text.includes("[Navigation params truncated") ||
    /\[\+\d+ (items|keys|entries)\]/.test(text)
  );
}

interface SanitizedParams {
  params?: JsonValue;
  truncated: boolean;
}

function sanitizeNavigationParams(
  raw: unknown,
  redactor: Redactor,
  maxBytes: number,
): SanitizedParams {
  if (raw === undefined) {
    return { truncated: false };
  }
  if (
    raw !== null &&
    typeof raw === "object" &&
    !Array.isArray(raw) &&
    Object.keys(raw as Record<string, unknown>).length === 0
  ) {
    return { truncated: false };
  }
  const limit = Math.max(128, Math.floor(maxBytes));
  const safe = safeSerialize(raw, {
    redactor,
    maxDepth: 7,
    maxStringChars: Math.max(16, MAX_NAVIGATION_PARAM_STRING_CHARS - TRUNCATION_MARKER_CHARS),
    maxArrayItems: Math.max(1, MAX_NAVIGATION_PARAM_ITEMS - 1),
    maxObjectKeys: Math.max(1, MAX_NAVIGATION_PARAM_ITEMS - 1),
    maxBytes: limit,
  });
  const serialized = JSON.stringify(safe) ?? "null";
  if (utf8ByteLength(serialized) > limit) {
    const marker = `[Navigation params truncated: exceeded ${limit} bytes]`;
    return { params: marker, truncated: true };
  }
  return {
    params: safe,
    truncated: hasTruncationMarker(serialized),
  };
}

function safeInteger(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.floor(value)));
}

export function sanitizeNavigationIntegrationPayload(
  input: NavigationIntegrationPayload,
): NavigationIntegrationPayload | null {
  if (!input || typeof input !== "object" || !isProvider(input.provider)) {
    return null;
  }
  return {
    provider: input.provider,
    hierarchy: Boolean(input.hierarchy),
    stack: Boolean(input.stack),
    tabs: Boolean(input.tabs),
    params: Boolean(input.params),
  };
}

export function sanitizeNavigationNodePayload(
  input: NavigationNodePayload,
  redactor: Redactor,
  maxParamBytes: number,
): NavigationNodePayload | null {
  if (!input || typeof input !== "object" || !isNavigationId(input.nodeId)) {
    return null;
  }
  if (!isNodeKind(input.kind)) {
    return null;
  }
  if (input.parentId !== undefined && !isNavigationId(input.parentId)) {
    return null;
  }
  let navigatorType: NavigationNavigatorType | undefined;
  if (input.kind === "navigator") {
    if (!isNavigatorType(input.navigatorType)) {
      return null;
    }
    navigatorType = input.navigatorType;
  } else if (input.navigatorType !== undefined) {
    return null;
  }
  const name = sanitizeNavigationText(input.name, redactor, MAX_NAVIGATION_NAME_CHARS);
  if (!name) {
    return null;
  }
  const depth = safeInteger(input.depth, -1, 0, MAX_NAVIGATION_DEPTH);
  if (depth < 0) {
    return null;
  }
  const node: NavigationNodePayload = {
    nodeId: input.nodeId,
    kind: input.kind,
    name,
    depth,
    active: Boolean(input.active),
    paramsTruncated: Boolean(input.paramsTruncated),
  };
  if (input.parentId !== undefined) {
    node.parentId = input.parentId;
  }
  if (navigatorType !== undefined) {
    node.navigatorType = navigatorType;
  }
  const path = sanitizeNavigationPath(input.path, redactor);
  if (path !== undefined) {
    node.path = path;
  }
  if (input.stackIndex !== undefined) {
    node.stackIndex = safeInteger(input.stackIndex, 0, 0, 1000);
  }
  if (input.tabIndex !== undefined) {
    node.tabIndex = safeInteger(input.tabIndex, 0, 0, 1000);
  }
  if (input.params !== undefined) {
    const sanitizedParams = sanitizeNavigationParams(input.params, redactor, maxParamBytes);
    if (sanitizedParams.params !== undefined) {
      node.params = sanitizedParams.params;
    }
    node.paramsTruncated = node.paramsTruncated || sanitizedParams.truncated;
  }
  return node;
}

export function sanitizeNavigationStatePayload(
  input: NavigationStatePayload,
  redactor: Redactor,
  bounds: ResolvedNavigationBounds = resolveNavigationBounds(),
): NavigationStatePayload | null {
  if (!input || typeof input !== "object") {
    return null;
  }
  if (!isNavigationId(input.currentRouteId)) {
    return null;
  }
  if (input.previousRouteId !== undefined && !isNavigationId(input.previousRouteId)) {
    return null;
  }
  const stateRevision = safeInteger(input.stateRevision, 0, 1, MAX_SAFE_INTEGER);
  if (stateRevision < 1) {
    return null;
  }
  const capturedAtMs = safeInteger(input.capturedAtMs, 0, 1, MAX_SAFE_INTEGER);
  if (capturedAtMs < 1 || !Array.isArray(input.nodes) || input.nodes.length === 0) {
    return null;
  }

  const sanitizedNodes: NavigationNodePayload[] = [];
  const seen = new Set<string>();
  for (const candidate of input.nodes) {
    const node = sanitizeNavigationNodePayload(candidate, redactor, bounds.maxParamBytes);
    if (!node || seen.has(node.nodeId)) {
      return null;
    }
    seen.add(node.nodeId);
    sanitizedNodes.push(node);
  }

  // Enforce the configured node cap while preserving parent closure.
  let truncated = Boolean(input.routesTruncated);
  let selected = sanitizedNodes;
  if (selected.length > bounds.maxNodes) {
    const allById = new Map(selected.map((node) => [node.nodeId, node]));
    const keep = new Set<string>();
    const chosen: NavigationNodePayload[] = [];
    // Active path nodes first so current route metadata is never dropped.
    const ordered = [...selected].sort((left, right) => Number(right.active) - Number(left.active));
    for (const node of ordered) {
      if (chosen.length >= bounds.maxNodes) {
        break;
      }
      if (keep.has(node.nodeId)) {
        continue;
      }
      // Collect ancestor chain; skip when it would exceed the cap.
      const chain: NavigationNodePayload[] = [];
      let current: NavigationNodePayload | undefined = node;
      while (current && !keep.has(current.nodeId)) {
        chain.unshift(current);
        current = current.parentId ? allById.get(current.parentId) : undefined;
      }
      if (chain.length === 0 || chosen.length + chain.length > bounds.maxNodes) {
        continue;
      }
      for (const item of chain) {
        keep.add(item.nodeId);
        chosen.push(item);
      }
    }
    if (!keep.has(input.currentRouteId)) {
      return null;
    }
    selected = selected.filter((node) => keep.has(node.nodeId));
    truncated = true;
  }

  const byId = new Map(selected.map((node) => [node.nodeId, node]));
  for (const node of selected) {
    if (!node.parentId) {
      if (node.depth !== 0) {
        return null;
      }
      continue;
    }
    const parent = byId.get(node.parentId);
    if (!parent || node.parentId === node.nodeId || node.depth !== parent.depth + 1) {
      return null;
    }
  }
  const current = byId.get(input.currentRouteId);
  if (!current || current.kind !== "screen" || !current.active) {
    return null;
  }
  let previousRouteId: string | undefined;
  if (
    input.previousRouteId !== undefined &&
    input.previousRouteId !== input.currentRouteId &&
    byId.has(input.previousRouteId)
  ) {
    previousRouteId = input.previousRouteId;
  }

  const result: NavigationStatePayload = {
    stateRevision,
    currentRouteId: input.currentRouteId,
    capturedAtMs,
    routesTruncated: truncated,
    nodes: selected,
  };
  if (previousRouteId !== undefined) {
    result.previousRouteId = previousRouteId;
  }

  // Keep one event well below the 64 KiB event limit; strip params first.
  if (utf8ByteLength(JSON.stringify(result)) > MAX_NAVIGATION_STATE_BYTES) {
    result.nodes = result.nodes.map((node) => {
      if (node.params === undefined) {
        return node;
      }
      const copy: NavigationNodePayload = {
        ...node,
        params: "[Navigation params omitted: snapshot size limit]",
        paramsTruncated: true,
      };
      return copy;
    });
    if (utf8ByteLength(JSON.stringify(result)) > MAX_NAVIGATION_STATE_BYTES) {
      return null;
    }
  }
  return result;
}

export function sanitizeNavigationActionPayload(
  input: NavigationActionPayload,
  redactor: Redactor,
): NavigationActionPayload | null {
  if (!input || typeof input !== "object" || !isNavigationId(input.actionId)) {
    return null;
  }
  if (!isActionKind(input.kind) || !isNavigationId(input.toRouteId)) {
    return null;
  }
  const timestampMs = safeInteger(input.timestampMs, 0, 1, MAX_SAFE_INTEGER);
  if (timestampMs < 1) {
    return null;
  }
  const toLabel = sanitizeNavigationText(input.toLabel, redactor, MAX_NAVIGATION_LABEL_CHARS);
  if (!toLabel) {
    return null;
  }
  const payload: NavigationActionPayload = {
    actionId: input.actionId,
    kind: input.kind,
    toLabel,
    toRouteId: input.toRouteId,
    timestampMs,
  };
  const fromLabel =
    input.fromLabel === undefined
      ? undefined
      : sanitizeNavigationText(input.fromLabel, redactor, MAX_NAVIGATION_LABEL_CHARS);
  const fromPath = sanitizeNavigationPath(input.fromPath, redactor);
  const toPath = sanitizeNavigationPath(input.toPath, redactor);
  if (input.kind === "initial") {
    if (input.fromLabel !== undefined || input.fromPath !== undefined) {
      return null;
    }
  } else if (!fromLabel) {
    return null;
  }
  if (fromLabel) {
    payload.fromLabel = fromLabel;
  }
  if (fromPath) {
    payload.fromPath = fromPath;
  }
  if (toPath) {
    payload.toPath = toPath;
  }
  if (input.stackDepth !== undefined) {
    payload.stackDepth = safeInteger(input.stackDepth, 0, 0, MAX_NAVIGATION_STACK_DEPTH);
  }
  return payload;
}
