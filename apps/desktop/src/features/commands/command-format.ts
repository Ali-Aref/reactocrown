import type { CommandExecutionStatus } from "@/features/commands/command-types";

export function executionStatusLabel(status: CommandExecutionStatus): string {
  switch (status) {
    case "success":
      return "Success";
    case "error":
      return "Error";
    case "timeout":
      return "Timed out · outcome unknown";
    case "unknown":
      return "Outcome unknown";
  }
}

export function executionStatusTone(
  status: CommandExecutionStatus,
): "success" | "error" | "warning" | "neutral" {
  switch (status) {
    case "success":
      return "success";
    case "error":
      return "error";
    case "timeout":
    case "unknown":
      return "warning";
  }
}

export function executionResultText(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  try {
    return JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    return "[Result could not be formatted]";
  }
}

export function parameterTypeLabel(type: string): string {
  switch (type) {
    case "string":
      return "Text";
    case "number":
      return "Number";
    case "boolean":
      return "Boolean";
    case "select":
      return "Select";
    default:
      return type;
  }
}
