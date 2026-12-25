import { invoke } from "@tauri-apps/api/core";
import type {
  CommandExecutionRecord,
  CommandExecutionResult,
  CommandRegistryRecord,
} from "@/features/commands/command-types";

/**
 * Typed adapter over local custom command operations. Only explicitly
 * registered commands can be executed; no shell, eval or generic action
 * channel is exposed to the webview.
 */
export async function fetchCommandRegistry(
  sessionId: string,
): Promise<CommandRegistryRecord | null> {
  return invoke<CommandRegistryRecord | null>("get_command_registry", { sessionId });
}

export async function fetchCommandHistory(
  sessionId: string,
  limit = 100,
  offset = 0,
): Promise<CommandExecutionRecord[]> {
  return invoke<CommandExecutionRecord[]>("list_command_history", {
    sessionId,
    limit,
    offset,
  });
}

export async function executeCommand(params: {
  sessionId: string;
  commandId: string;
  params: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<CommandExecutionResult> {
  return invoke<CommandExecutionResult>("execute_command", {
    sessionId: params.sessionId,
    commandId: params.commandId,
    params: params.params,
    timeoutMs: params.timeoutMs,
  });
}
