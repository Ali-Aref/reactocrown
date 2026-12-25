import type { JsonValue } from "@reactocrown/protocol";

export type NavigationProvider = "expo-router" | "react-navigation";
export type NavigationNodeKind = "navigator" | "screen";
export type NavigationNavigatorType = "root" | "stack" | "tabs" | "drawer" | "other";
export type NavigationActionKind = "initial" | "route_change" | "back";

export interface NavigationIntegrationSummary {
  sessionId: string;
  provider: NavigationProvider;
  hierarchy: boolean;
  stack: boolean;
  tabs: boolean;
  params: boolean;
  capturedNodes: number;
  capturedHistory: number;
  updatedAtMs: number;
}

export interface NavigationNodeRecord {
  sessionId: string;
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
  params: JsonValue;
  paramsTruncated: boolean;
}

export interface NavigationStateRecord {
  sessionId: string;
  stateRevision: number;
  currentRouteId: string;
  previousRouteId?: string;
  routesTruncated: boolean;
  capturedAtMs: number;
  updatedAtMs: number;
  nodes: NavigationNodeRecord[];
}

export interface NavigationHistoryEntry {
  sessionId: string;
  eventId: string;
  kind: NavigationActionKind;
  fromLabel?: string;
  fromPath?: string;
  toLabel: string;
  toPath?: string;
  toRouteId: string;
  stackDepth?: number;
  timestampMs: number;
  receivedAtMs: number;
}

export interface NavigationInspectorSnapshot {
  integration: NavigationIntegrationSummary | null;
  state: NavigationStateRecord | null;
  history: NavigationHistoryEntry[];
}
