import type { Capability, LogLevel, RejectionCode } from "@reactocrown/protocol";

export type ServerState = "running" | "stopped" | "port_in_use" | "error";

export interface PairingStatus {
  token: string;
  expiresAtMs: number;
}

export type LiveDeviceStatus = "connected" | "disconnected";

export interface LiveDevice {
  sessionId: string;
  identityKey?: string;
  localAlias?: string | null;
  name: string;
  clientName: string;
  clientVersion: string;
  platform: string | null;
  deviceName: string | null;
  deviceId: string | null;
  appName: string | null;
  appVersion: string | null;
  osVersion: string | null;
  runtimeVersion: string | null;
  capabilities: Capability[];
  status: LiveDeviceStatus;
  connectedAtMs: number;
  disconnectedAtMs: number | null;
  lastActivityAtMs: number;
  eventsReceived: number;
  droppedReported: number;
}

export interface LiveHandshakeFailure {
  code: RejectionCode;
  message: string;
  atMs: number;
}

export interface ConnectingClient {
  clientName: string;
  startedAtMs: number;
  identityKey?: string | null;
}

export interface StorageHealth {
  ok: boolean;
  error: string | null;
  droppedWrites: number;
  writeBatches: number;
  logEventsWritten: number;
  networkRequestsWritten?: number;
}

export interface ServerStatus {
  state: ServerState;
  port: number;
  address: string;
  protocolVersion: number;
  serverVersion: string;
  startedAtMs: number | null;
  error: string | null;
  suggestedPort: number | null;
  pairing: PairingStatus;
  devices: LiveDevice[];
  connectedDevices: number;
  totalEvents: number;
  totalDropped: number;
  handshakeAttempts: number;
  handshakeFailures: number;
  lastFailure: LiveHandshakeFailure | null;
  connecting: ConnectingClient | null;
  lastEventAtMs: number | null;
  storage: StorageHealth | null;
  revokedIdentities?: string[];
}

export interface ClearAllLocalDataResult {
  deletedSessions: number;
  deletedLogs: number;
  deletedNetworkRequests: number;
  deletedDeviceAliases: number;
  deletedApplications: number;
  deletedDevices: number;
  clearedAtMs: number;
}

export interface LiveLogPreview {
  id: string;
  sessionId: string;
  deviceName: string;
  appName: string | null;
  timestamp: number;
  receivedAt: number;
  level: LogLevel;
  message: string;
  source: string | null;
  truncated: boolean;
}

export type LiveUpdate =
  | { kind: "snapshot"; status: ServerStatus; events: LiveLogPreview[] }
  | { kind: "status"; status: ServerStatus }
  | { kind: "logs"; events: LiveLogPreview[]; dropped: number }
  | { kind: "network"; events: number }
  | { kind: "state"; events: number }
  | { kind: "storage"; events: number }
  | { kind: "queries"; events: number }
  | { kind: "navigation"; events: number }
  | { kind: "commands"; events: number };

export const MAX_LIVE_PREVIEW_LOGS = 200;
