import {
  buildNavigationRedactor,
  resolveNavigationBounds,
  sanitizeNavigationActionPayload,
  sanitizeNavigationIntegrationPayload,
  sanitizeNavigationNodePayload,
  sanitizeNavigationPath,
  sanitizeNavigationStatePayload,
  sanitizeNavigationText,
  type ExtensionContext,
  type ExtensionRedactionPolicy,
  type NavigationBoundsConfig,
  type ReactoCrownExtension,
  type RedactionConfig,
} from "@reactocrown/core";
import {
  MAX_NAVIGATION_DEPTH,
  MAX_NAVIGATION_NAME_CHARS,
  type JsonValue,
  type NavigationActionKind,
  type NavigationActionPayload,
  type NavigationIntegrationPayload,
  type NavigationNodePayload,
  type NavigationProvider,
  type NavigationStatePayload,
} from "@reactocrown/protocol";

const DEFAULT_EXTENSION_NAME = "navigation";
const MAX_NAME_CHARS = 64;

export interface RawNavigationRoute {
  key?: string;
  name?: string;
  path?: string;
  params?: unknown;
  state?: RawNavigationState;
  [key: string]: unknown;
}

export interface RawNavigationState {
  index?: number;
  type?: string;
  key?: string;
  routeNames?: string[];
  routes?: RawNavigationRoute[];
  [key: string]: unknown;
}

/**
 * Structural subset of React Navigation's public NavigationContainerRef and
 * Expo Router's `useNavigationContainerRef()` result. The package never reads
 * private React Navigation internals.
 */
export interface NavigationRefLike {
  isReady?: () => boolean;
  getRootState?: () => RawNavigationState | undefined;
  addListener?: (event: "state", callback: () => void) => () => void;
}

export interface NavigationObservation {
  state?: RawNavigationState | null;
  pathname?: string | null;
}

export interface NavigationExtensionConfig extends NavigationBoundsConfig {
  /** Defaults to "navigation". Must be unique per client. */
  name?: string;
  /** Client redaction rules applied in addition to core defaults. */
  redaction?: RedactionConfig;
  /** React Navigation ref or Expo Router `useNavigationContainerRef()` result. */
  navigationRef?: NavigationRefLike;
  /** Explicit alternate state source (e.g. hook-backed observation). */
  getState?: () => RawNavigationState | null | undefined;
  /** Explicit change subscription for `getState` sources. */
  subscribe?: (listener: () => void) => () => void;
  /** Optional hook-backed active pathname getter (Expo Router `usePathname`). */
  getPathname?: () => string | null | undefined;
}

export interface NormalizedNavigationCapabilities {
  hierarchy: boolean;
  stack: boolean;
  tabs: boolean;
  params: boolean;
}

export interface NormalizedNavigationSnapshot {
  nodes: NavigationNodePayload[];
  currentRouteId: string;
  current: NavigationNodePayload;
  routesTruncated: boolean;
  activePathIds: string[];
  stackDepth?: number;
  capabilities: NormalizedNavigationCapabilities;
}

export interface NormalizeNavigationOptions {
  provider: NavigationProvider;
  redactor: ReturnType<typeof buildNavigationRedactor>;
  bounds?: ReturnType<typeof resolveNavigationBounds>;
  pathname?: string | null;
  maxParamBytes?: number;
}

/** Extension handle with an explicit report method for hook-driven bridges. */
export interface ReactoCrownNavigationExtension extends ReactoCrownExtension {
  readonly provider: NavigationProvider;
  /** Reports a hook-observed state/path (or re-reads the attached ref). */
  report(observation?: NavigationObservation): void;
}

type ResolvedExtensionConfig = {
  name: string;
  provider: NavigationProvider;
  navigationRef?: NavigationRefLike;
  getState?: () => RawNavigationState | null | undefined;
  subscribe?: (listener: () => void) => () => void;
  getPathname?: () => string | null | undefined;
  redactor: ReturnType<typeof buildNavigationRedactor>;
  bounds: ReturnType<typeof resolveNavigationBounds>;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRawState(value: unknown): value is RawNavigationState {
  return isRecord(value) && Array.isArray(value.routes);
}

function normalizedNavigatorType(state: RawNavigationState, depth: number): string {
  const raw = typeof state.type === "string" ? state.type.toLowerCase() : "";
  if (raw.includes("stack")) {
    return "stack";
  }
  if (raw.includes("tab")) {
    return "tabs";
  }
  if (raw.includes("drawer")) {
    return "drawer";
  }
  return depth === 0 ? "root" : "other";
}

function navigatorName(navigatorType: string, depth: number): string {
  if (depth === 0) {
    return "Root";
  }
  switch (navigatorType) {
    case "stack":
      return "Stack";
    case "tabs":
      return "Tabs";
    case "drawer":
      return "Drawer";
    default:
      return "Navigator";
  }
}

function safePathname(
  raw: string | null | undefined,
  redactor: ReturnType<typeof buildNavigationRedactor>,
): string | undefined {
  if (typeof raw !== "string" || raw.length === 0) {
    return undefined;
  }
  const withoutQuery = raw.split(/[?#]/)[0] ?? "";
  if (withoutQuery.length === 0) {
    return undefined;
  }
  return sanitizeNavigationPath(withoutQuery, redactor);
}

/**
 * Normalizes a public React Navigation state tree (also returned by Expo
 * Router's `useRootNavigationState()` and navigation container refs) into a
 * bounded route hierarchy. Navigator type/index metadata is only mapped when
 * present; missing metadata is left absent rather than invented.
 */
export function normalizeNavigationState(
  raw: RawNavigationState | null | undefined,
  options: NormalizeNavigationOptions,
): NormalizedNavigationSnapshot | null {
  if (!isRawState(raw) || !raw.routes) {
    return null;
  }
  const bounds = options.bounds ?? resolveNavigationBounds();
  const maxParamBytes = options.maxParamBytes ?? bounds.maxParamBytes;
  const redactor = options.redactor;
  const collected: NavigationNodePayload[] = [];
  let truncated = false;
  let activeLeaf: NavigationNodePayload | null = null;
  const seenIds = new Set<string>();

  const visitState = (
    state: RawNavigationState,
    parentId: string | undefined,
    depth: number,
    branchActive: boolean,
    stateKey: string,
  ): void => {
    if (depth > MAX_NAVIGATION_DEPTH) {
      truncated = true;
      return;
    }
    if (!Array.isArray(state.routes) || state.routes.length === 0) {
      return;
    }
    const navigatorType = normalizedNavigatorType(state, depth);
    const stateNodeId = `n_${hash128(`state:${parentId ?? "root"}:${stateKey}:${navigatorType}`)}`;
    if (seenIds.has(stateNodeId)) {
      return;
    }
    const rawNavigator: NavigationNodePayload = {
      nodeId: stateNodeId,
      kind: "navigator",
      navigatorType: navigatorType as NavigationNodePayload["navigatorType"],
      name: navigatorName(navigatorType, depth),
      depth,
      active: branchActive,
      paramsTruncated: false,
    };
    if (parentId !== undefined) {
      rawNavigator.parentId = parentId;
    }
    const sanitizedNavigator = sanitizeNavigationNodePayload(rawNavigator, redactor, maxParamBytes);
    if (!sanitizedNavigator) {
      return;
    }
    seenIds.add(stateNodeId);
    collected.push(sanitizedNavigator);

    const routes = state.routes ?? [];
    const rawIndex =
      typeof state.index === "number" && Number.isFinite(state.index) ? Math.floor(state.index) : 0;
    const focusedIndex = Math.min(routes.length - 1, Math.max(0, rawIndex));
    if (rawIndex < 0 || rawIndex >= routes.length) {
      truncated = true;
    }
    if (routes.length > 500) {
      truncated = true;
    }
    const cap = Math.min(routes.length, 500);
    for (let routeIndex = 0; routeIndex < cap; routeIndex += 1) {
      const route = routes[routeIndex];
      if (!isRecord(route)) {
        truncated = true;
        continue;
      }
      const routeDepth = depth + 1;
      if (routeDepth > MAX_NAVIGATION_DEPTH) {
        truncated = true;
        continue;
      }
      const routeActive = branchActive && routeIndex === focusedIndex;
      const routeNameRaw =
        typeof route.name === "string" && route.name.length > 0 ? route.name : "(unnamed route)";
      const routeName =
        sanitizeNavigationText(routeNameRaw, redactor, MAX_NAVIGATION_NAME_CHARS) ??
        "(unnamed route)";
      const routeIdentity =
        typeof route.key === "string" && route.key.length > 0
          ? `key:${route.key}`
          : `index:${routeIndex}:${routeNameRaw}`;
      const routeNodeId = `n_${hash128(`route:${stateNodeId}:${routeIdentity}`)}`;
      if (seenIds.has(routeNodeId)) {
        continue;
      }
      const childState = isRecord(route.state) && isRawState(route.state) ? route.state : null;
      const hasChildState =
        childState !== null && Array.isArray(childState.routes) && childState.routes.length > 0;
      let rawPath: string | undefined =
        typeof route.path === "string" && route.path.length > 0 ? route.path : undefined;
      if (!hasChildState && routeActive && options.pathname) {
        rawPath = safePathname(options.pathname, redactor) ?? rawPath;
      } else if (rawPath !== undefined) {
        rawPath = safePathname(rawPath, redactor);
      }
      const rawScreen: NavigationNodePayload = {
        nodeId: routeNodeId,
        parentId: stateNodeId,
        kind: "screen",
        name: routeName,
        depth: routeDepth,
        active: routeActive,
        paramsTruncated: false,
      };
      if (rawPath !== undefined) {
        rawScreen.path = rawPath;
      }
      if (navigatorType === "stack") {
        rawScreen.stackIndex = routeIndex;
      }
      if (navigatorType === "tabs") {
        rawScreen.tabIndex = routeIndex;
      }
      if (route.params !== undefined) {
        rawScreen.params = route.params as JsonValue;
      }
      const sanitizedScreen = sanitizeNavigationNodePayload(rawScreen, redactor, maxParamBytes);
      if (!sanitizedScreen) {
        truncated = true;
        continue;
      }
      seenIds.add(routeNodeId);
      collected.push(sanitizedScreen);
      if (hasChildState) {
        visitState(
          childState,
          routeNodeId,
          routeDepth + 1,
          routeActive,
          typeof route.key === "string" && route.key.length > 0
            ? route.key
            : `route:${routeIndex}:${routeNameRaw}`,
        );
      } else if (routeActive && activeLeaf === null) {
        activeLeaf = sanitizedScreen;
      }
    }
  };

  visitState(raw, undefined, 0, true, "root");
  if (!activeLeaf) {
    return null;
  }
  const activeLeafId = (activeLeaf as NavigationNodePayload).nodeId;
  const rawStatePayload: NavigationStatePayload = {
    stateRevision: 1,
    currentRouteId: activeLeafId,
    capturedAtMs: Date.now(),
    routesTruncated: truncated,
    nodes: collected,
  };
  const sanitizedState = sanitizeNavigationStatePayload(rawStatePayload, redactor, bounds);
  if (!sanitizedState) {
    return null;
  }
  const byId = new Map(sanitizedState.nodes.map((node) => [node.nodeId, node]));
  const current = byId.get(sanitizedState.currentRouteId);
  if (!current) {
    return null;
  }
  const activePathIds: string[] = [];
  let cursor: NavigationNodePayload | undefined = current;
  let guard = 0;
  while (cursor && guard < 64) {
    activePathIds.unshift(cursor.nodeId);
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
    guard += 1;
  }
  let stackDepth: number | undefined;
  if (activePathIds.some((id) => byId.get(id)?.stackIndex !== undefined)) {
    stackDepth = activePathIds.filter((id) => byId.get(id)?.stackIndex !== undefined).length;
  }
  const capabilities: NormalizedNavigationCapabilities = {
    hierarchy: true,
    stack: sanitizedState.nodes.some((node) => node.stackIndex !== undefined),
    tabs: sanitizedState.nodes.some((node) => node.tabIndex !== undefined),
    params: true,
  };
  return {
    nodes: sanitizedState.nodes,
    currentRouteId: sanitizedState.currentRouteId,
    current,
    routesTruncated: sanitizedState.routesTruncated,
    activePathIds,
    ...(stackDepth !== undefined ? { stackDepth } : {}),
    capabilities,
  };
}

function validateName(value: unknown): string {
  const name =
    typeof value === "string" && value.trim().length > 0 ? value.trim() : DEFAULT_EXTENSION_NAME;
  if (name.length > MAX_NAME_CHARS || hasControlCharacter(name)) {
    throw new Error("A navigation extension name must be 1–64 printable characters.");
  }
  return name;
}

/**
 * Creates the shared first-party navigation inspection extension. Prefer the
 * provider-specific factories below; both use only supported public hooks/refs.
 */
export function createNavigationExtension(
  provider: NavigationProvider,
  config: NavigationExtensionConfig,
): ReactoCrownNavigationExtension {
  const resolved: ResolvedExtensionConfig = {
    name: validateName(config.name),
    provider,
    navigationRef: config.navigationRef,
    getState: config.getState,
    subscribe: config.subscribe,
    getPathname: config.getPathname,
    redactor: buildNavigationRedactor(config),
    bounds: resolveNavigationBounds(config),
  };
  const applyRedactionPolicy = (policy: ExtensionRedactionPolicy): void => {
    resolved.redactor.configure({
      fields: [...(config.redaction?.fields ?? []), ...policy.fields],
      headers: [...(config.redaction?.headers ?? []), ...policy.headers],
      queryParams: [...(config.redaction?.queryParams ?? []), ...policy.queryParams],
      secrets: config.redaction?.secrets,
      builtInDefaults: config.redaction?.builtInDefaults === true || policy.builtInDefaults,
    });
  };
  let disposed = false;
  let contextRef: ExtensionContext | null = null;
  let unsubscribeRedaction: (() => void) | null = null;
  const unsubscribers: Array<() => void> = [];
  let cachedObservation: NavigationObservation | null = null;
  let lastSessionId: string | null = null;
  let lastIntegrationFingerprint = "";
  let lastSnapshotFingerprint = "";
  let lastCurrent: {
    routeId: string;
    label: string;
    path?: string;
    signature: string;
    ancestorIds: Set<string>;
  } | null = null;
  let lastSnapshot: NormalizedNavigationSnapshot | null = null;
  let stateRevision = 0;
  let actionCounter = 0;

  function readRefState(): RawNavigationState | undefined {
    const ref = resolved.navigationRef;
    if (!ref) {
      return undefined;
    }
    try {
      if (typeof ref.isReady === "function" && !ref.isReady()) {
        return undefined;
      }
      if (typeof ref.getRootState === "function") {
        const state = ref.getRootState();
        return isRawState(state) ? state : undefined;
      }
    } catch {
      return undefined;
    }
    return undefined;
  }

  function currentPathname(observation: NavigationObservation | null): string | undefined {
    if (observation && observation.pathname !== undefined) {
      return observation.pathname ?? undefined;
    }
    if (resolved.getPathname) {
      try {
        const value = resolved.getPathname();
        return value ?? undefined;
      } catch {
        return undefined;
      }
    }
    return undefined;
  }

  function resolveState(observation: NavigationObservation | null): RawNavigationState | undefined {
    if (observation && observation.state !== undefined) {
      return isRawState(observation.state) ? observation.state : undefined;
    }
    if (resolved.getState) {
      try {
        const value = resolved.getState();
        if (isRawState(value)) {
          return value;
        }
      } catch {
        // Isolate application getter errors from instrumentation.
      }
    }
    return readRefState();
  }

  function currentSignature(snapshot: NormalizedNavigationSnapshot): string {
    return JSON.stringify({
      route: snapshot.current,
      path: snapshot.activePathIds,
    });
  }

  function buildAction(
    kind: NavigationActionKind,
    from: typeof lastCurrent,
    snapshot: NormalizedNavigationSnapshot,
    now: number,
  ): NavigationActionPayload | null {
    const path = sanitizeNavigationPath(snapshot.current.path, resolved.redactor);
    const payload: NavigationActionPayload = {
      actionId: `nav_${now.toString(36)}_${actionCounter}`,
      kind,
      toLabel: snapshot.current.name,
      toRouteId: snapshot.current.nodeId,
      timestampMs: Math.max(1, now),
    };
    if (kind !== "initial") {
      if (!from) {
        return null;
      }
      payload.fromLabel = from.label;
      if (from.path) {
        payload.fromPath = from.path;
      }
    }
    if (path) {
      payload.toPath = path;
    }
    if (typeof snapshot.stackDepth === "number") {
      payload.stackDepth = Math.min(64, Math.max(0, snapshot.stackDepth));
    }
    return sanitizeNavigationActionPayload(payload, resolved.redactor);
  }

  function publishAction(action: NavigationActionPayload | null): void {
    if (!action || !contextRef) {
      return;
    }
    contextRef.publish({ type: "navigation.action", payload: action });
  }

  function observe(force: boolean): void {
    if (disposed || !contextRef) {
      return;
    }
    const status = contextRef.status();
    const sessionId = status.sessionId;
    if (status.state !== "connected" || !sessionId) {
      return;
    }
    const observation = cachedObservation;
    const rawState = resolveState(observation);
    if (!rawState) {
      return;
    }
    const pathname = currentPathname(observation);
    const snapshot = normalizeNavigationState(rawState, {
      provider: resolved.provider,
      redactor: resolved.redactor,
      bounds: resolved.bounds,
      pathname,
    });
    if (!snapshot) {
      return;
    }
    const sessionChanged = lastSessionId !== sessionId;
    if (sessionChanged) {
      lastSessionId = sessionId;
      stateRevision = 0;
      lastIntegrationFingerprint = "";
      lastSnapshotFingerprint = "";
      lastCurrent = null;
      lastSnapshot = null;
    }

    const integrationPayload: NavigationIntegrationPayload = {
      provider: resolved.provider,
      hierarchy: snapshot.capabilities.hierarchy,
      stack: snapshot.capabilities.stack,
      tabs: snapshot.capabilities.tabs,
      params: snapshot.capabilities.params,
    };
    const sanitizedIntegration = sanitizeNavigationIntegrationPayload(integrationPayload);
    if (!sanitizedIntegration) {
      return;
    }
    const integrationFingerprint = JSON.stringify(sanitizedIntegration);
    if (force || sessionChanged || integrationFingerprint !== lastIntegrationFingerprint) {
      const published = contextRef.publish({
        type: "navigation.integration",
        payload: sanitizedIntegration,
      });
      if (published !== null) {
        lastIntegrationFingerprint = integrationFingerprint;
      }
    }

    const now = Date.now();
    let previousRouteId: string | undefined;
    if (
      lastCurrent &&
      lastCurrent.routeId !== snapshot.currentRouteId &&
      snapshot.nodes.some((node) => node.nodeId === lastCurrent?.routeId)
    ) {
      previousRouteId = lastCurrent.routeId;
    }
    const previousForFingerprint = previousRouteId ?? "";
    const snapshotFingerprint = JSON.stringify({
      currentRouteId: snapshot.currentRouteId,
      routesTruncated: snapshot.routesTruncated,
      nodes: snapshot.nodes,
      previousRouteId: previousForFingerprint,
    });
    if (force || sessionChanged || snapshotFingerprint !== lastSnapshotFingerprint) {
      stateRevision += 1;
      const payload: NavigationStatePayload = {
        stateRevision,
        currentRouteId: snapshot.currentRouteId,
        capturedAtMs: Math.max(1, now),
        routesTruncated: snapshot.routesTruncated,
        nodes: snapshot.nodes,
      };
      if (previousRouteId !== undefined) {
        payload.previousRouteId = previousRouteId;
      }
      const sanitizedState = sanitizeNavigationStatePayload(
        payload,
        resolved.redactor,
        resolved.bounds,
      );
      if (sanitizedState) {
        const published = contextRef.publish({
          type: "navigation.state",
          payload: sanitizedState,
        });
        if (published !== null) {
          lastSnapshotFingerprint = snapshotFingerprint;
        }
      }
    }

    const signature = currentSignature(snapshot);
    if (!lastCurrent) {
      actionCounter += 1;
      publishAction(buildAction("initial", null, snapshot, now));
      lastCurrent = {
        routeId: snapshot.currentRouteId,
        label: snapshot.current.name,
        path: snapshot.current.path,
        signature,
        ancestorIds: new Set(snapshot.activePathIds),
      };
      lastSnapshot = snapshot;
      return;
    }
    if (lastCurrent.signature !== signature) {
      let isBack = false;
      if (lastSnapshot) {
        const nextById = new Map(snapshot.nodes.map((node) => [node.nodeId, node]));
        for (const previousNode of lastSnapshot.nodes) {
          if (previousNode.kind !== "navigator" || previousNode.navigatorType !== "stack") {
            continue;
          }
          const nextNode = nextById.get(previousNode.nodeId);
          if (!nextNode || nextNode.navigatorType !== "stack") {
            continue;
          }
          const previousActive = lastSnapshot.nodes.find(
            (node) =>
              node.parentId === previousNode.nodeId && node.active && node.stackIndex !== undefined,
          );
          const nextActive = snapshot.nodes.find(
            (node) =>
              node.parentId === previousNode.nodeId && node.active && node.stackIndex !== undefined,
          );
          if (
            previousActive &&
            nextActive &&
            previousActive.nodeId !== nextActive.nodeId &&
            nextActive.stackIndex !== undefined &&
            previousActive.stackIndex !== undefined &&
            nextActive.stackIndex < previousActive.stackIndex
          ) {
            isBack = true;
            break;
          }
        }
        if (
          !isBack &&
          lastCurrent.routeId !== snapshot.currentRouteId &&
          lastCurrent.ancestorIds.has(snapshot.currentRouteId) &&
          lastCurrent.ancestorIds.size >= snapshot.activePathIds.length
        ) {
          isBack = true;
        }
      }
      actionCounter += 1;
      publishAction(buildAction(isBack ? "back" : "route_change", lastCurrent, snapshot, now));
      lastCurrent = {
        routeId: snapshot.currentRouteId,
        label: snapshot.current.name,
        path: snapshot.current.path,
        signature,
        ancestorIds: new Set(snapshot.activePathIds),
      };
    }
    lastSnapshot = snapshot;
  }

  function handleChange(): void {
    observe(false);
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
        // Continue releasing remaining navigation subscriptions.
      }
    }
    contextRef = null;
    cachedObservation = null;
    lastCurrent = null;
    lastSnapshot = null;
  }

  return {
    name: resolved.name,
    provider: resolved.provider,
    capabilities: ["navigation"],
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
      if (resolved.navigationRef && typeof resolved.navigationRef.addListener === "function") {
        try {
          const unsubscribe = resolved.navigationRef.addListener("state", handleChange);
          if (typeof unsubscribe === "function") {
            unsubscribers.push(unsubscribe);
          }
        } catch {
          // Navigation ref listener attachment is isolated from the SDK.
        }
      }
      if (resolved.subscribe) {
        try {
          const unsubscribe = resolved.subscribe(handleChange);
          if (typeof unsubscribe === "function") {
            unsubscribers.push(unsubscribe);
          }
        } catch {
          // Custom source subscription failures are isolated from the SDK.
        }
      }
      observe(false);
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
      observe(false);
    },
    report(observation) {
      if (disposed) {
        return;
      }
      if (observation) {
        cachedObservation = {
          ...(cachedObservation ?? {}),
          ...(observation.state !== undefined ? { state: observation.state } : {}),
          ...(observation.pathname !== undefined ? { pathname: observation.pathname } : {}),
        };
      }
      observe(false);
    },
  };
}

export function createReactNavigationExtension(
  config: NavigationExtensionConfig,
): ReactoCrownNavigationExtension {
  if (!config.navigationRef && !config.getState && !config.subscribe) {
    throw new Error(
      "A React Navigation extension requires a NavigationContainer ref or explicit state source.",
    );
  }
  return createNavigationExtension("react-navigation", config);
}

export function createExpoRouterNavigationExtension(
  config: NavigationExtensionConfig = {},
): ReactoCrownNavigationExtension {
  return createNavigationExtension("expo-router", config);
}
