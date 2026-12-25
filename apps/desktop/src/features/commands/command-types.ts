import type { CommandDescriptor, JsonValue } from "@reactocrown/protocol";

export type CommandExecutionStatus = "success" | "error" | "timeout" | "unknown";

export interface CommandRegistryRecord {
  sessionId: string;
  registryRevision: number;
  truncated: boolean;
  capturedAtMs: number;
  updatedAtMs: number;
  commands: CommandDescriptor[];
}

export interface CommandExecutionRecord {
  sessionId: string;
  requestId: string;
  commandId: string;
  commandName: string;
  params: JsonValue;
  status: CommandExecutionStatus;
  result?: JsonValue;
  resultTruncated: boolean;
  error?: string;
  durationMs?: number;
  startedAtMs: number;
  executedAtMs: number;
}

export interface CommandExecutionResult {
  requestId: string | null;
  commandId: string;
  commandName: string;
  status: CommandExecutionStatus;
  ok: boolean;
  result?: JsonValue;
  resultTruncated: boolean;
  error?: string;
  durationMs?: number;
  executedAtMs: number;
}

export interface CommandsSnapshot {
  registry: CommandRegistryRecord | null;
  history: CommandExecutionRecord[];
}

export type { CommandDescriptor, CommandParameterDescriptor } from "@reactocrown/protocol";
