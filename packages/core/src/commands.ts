import {
  COMMAND_PARAMETER_TYPES,
  MAX_COMMAND_DESCRIPTION_CHARS,
  MAX_COMMAND_NAME_CHARS,
  MAX_COMMAND_PARAM_OPTIONS,
  MAX_COMMAND_PARAM_LABEL_CHARS,
  MAX_COMMAND_PARAM_NAME_CHARS,
  MAX_COMMAND_PARAM_OPTION_CHARS,
  MAX_COMMAND_PARAM_VALUE_CHARS,
  MAX_COMMAND_PARAMETERS,
  MAX_COMMAND_REGISTRY_COMMANDS,
  MAX_COMMAND_RESULT_BYTES,
  MAX_COMMAND_RESULT_ITEMS,
  MAX_COMMAND_RESULT_STRING_CHARS,
  MAX_COMMAND_SHORTCUT_CHARS,
  type CommandDescriptor,
  type CommandParameterDescriptor,
  type CommandParameterType,
  type JsonValue,
} from "@reactocrown/protocol";
import { safeSerialize, truncateChars } from "./serialize";
import type { Redactor } from "./redaction";

export interface CommandParameterDefinition {
  name: string;
  label?: string;
  type: CommandParameterType;
  required?: boolean;
  description?: string;
  options?: string[];
}

export interface CommandPermissions {
  destructive?: boolean;
  mutating?: boolean;
}

export interface CommandDefinition {
  id: string;
  name: string;
  description: string;
  parameters?: CommandParameterDefinition[];
  permissions?: CommandPermissions;
  shortcut?: string;
  handler: (params: Record<string, JsonValue>) => unknown | Promise<unknown>;
}

export interface NormalizedCommand {
  descriptor: CommandDescriptor;
  handler: CommandDefinition["handler"];
}

export type CommandParamValidation =
  { ok: true; params: Record<string, JsonValue> } | { ok: false; error: string };

const COMMAND_ID_PATTERN = /^[A-Za-z0-9._:-]{1,64}$/;
const PARAM_NAME_PATTERN = /^[A-Za-z0-9._-]{1,32}$/;

function isControlChar(char: string): boolean {
  const code = char.charCodeAt(0);
  return code <= 0x1f || code === 0x7f;
}

function hasControlCharacter(value: string): boolean {
  for (const char of value) {
    if (isControlChar(char)) {
      return true;
    }
  }
  return false;
}

function isValidText(value: unknown, maxChars: number): value is string {
  return (
    typeof value === "string" &&
    Array.from(value).length >= 1 &&
    Array.from(value).length <= maxChars &&
    !hasControlCharacter(value)
  );
}

function isParameterType(value: unknown): value is CommandParameterType {
  return (
    typeof value === "string" && (COMMAND_PARAMETER_TYPES as readonly string[]).includes(value)
  );
}

function normalizeParameter(
  parameter: CommandParameterDefinition,
  index: number,
): CommandParameterDescriptor {
  if (!parameter || typeof parameter !== "object") {
    throw new Error(`Command parameter ${index + 1} must be an object.`);
  }
  if (typeof parameter.name !== "string" || !PARAM_NAME_PATTERN.test(parameter.name)) {
    throw new Error(`Command parameter ${index + 1} has an invalid name.`);
  }
  const label = parameter.label ?? parameter.name;
  if (!isValidText(label, MAX_COMMAND_PARAM_LABEL_CHARS)) {
    throw new Error(`Command parameter "${parameter.name}" has an invalid label.`);
  }
  if (!isParameterType(parameter.type)) {
    throw new Error(
      `Command parameter "${parameter.name}" uses an unsupported type. Supported types: string, number, boolean, select.`,
    );
  }
  if (
    parameter.description !== undefined &&
    !isValidText(parameter.description, MAX_COMMAND_DESCRIPTION_CHARS)
  ) {
    throw new Error(`Command parameter "${parameter.name}" has an invalid description.`);
  }
  const descriptor: CommandParameterDescriptor = {
    name: parameter.name,
    label,
    type: parameter.type,
    required: Boolean(parameter.required),
  };
  if (parameter.description !== undefined) {
    descriptor.description = parameter.description;
  }
  if (parameter.type === "select") {
    if (
      !Array.isArray(parameter.options) ||
      parameter.options.length === 0 ||
      parameter.options.length > MAX_COMMAND_PARAM_OPTIONS
    ) {
      throw new Error(
        `Command parameter "${parameter.name}" requires 1 to ${MAX_COMMAND_PARAM_OPTIONS} select options.`,
      );
    }
    const seen = new Set<string>();
    const options: string[] = [];
    for (const option of parameter.options) {
      if (typeof option !== "string" || !isValidText(option, MAX_COMMAND_PARAM_OPTION_CHARS)) {
        throw new Error(`Command parameter "${parameter.name}" has an invalid select option.`);
      }
      if (seen.has(option)) {
        throw new Error(`Command parameter "${parameter.name}" has duplicate select options.`);
      }
      seen.add(option);
      options.push(option);
    }
    descriptor.options = options;
  } else if (parameter.options !== undefined) {
    throw new Error(
      `Command parameter "${parameter.name}" only supports options for the select type.`,
    );
  }
  return descriptor;
}

export function normalizeCommandDefinition(definition: CommandDefinition): NormalizedCommand {
  if (!definition || typeof definition !== "object") {
    throw new Error("A command definition is required.");
  }
  if (typeof definition.id !== "string" || !COMMAND_ID_PATTERN.test(definition.id)) {
    throw new Error("Command id must match [A-Za-z0-9._:-]{1,64}.");
  }
  if (!isValidText(definition.name, MAX_COMMAND_NAME_CHARS)) {
    throw new Error(
      `Command "${definition.id}" requires a name up to ${MAX_COMMAND_NAME_CHARS} characters.`,
    );
  }
  if (!isValidText(definition.description, MAX_COMMAND_DESCRIPTION_CHARS)) {
    throw new Error(
      `Command "${definition.id}" requires a description up to ${MAX_COMMAND_DESCRIPTION_CHARS} characters.`,
    );
  }
  if (typeof definition.handler !== "function") {
    throw new Error(`Command "${definition.id}" requires a handler function.`);
  }
  const rawParameters = definition.parameters ?? [];
  if (!Array.isArray(rawParameters)) {
    throw new Error(`Command "${definition.id}" parameters must be an array.`);
  }
  if (rawParameters.length > MAX_COMMAND_PARAMETERS) {
    throw new Error(`Command "${definition.id}" declares too many parameters.`);
  }
  const names = new Set<string>();
  const parameters = rawParameters.map((parameter, index) => {
    const normalized = normalizeParameter(parameter, index);
    if (names.has(normalized.name)) {
      throw new Error(
        `Command "${definition.id}" declares duplicate parameter "${normalized.name}".`,
      );
    }
    names.add(normalized.name);
    return normalized;
  });
  let shortcut: string | undefined;
  if (definition.shortcut !== undefined) {
    if (!isValidText(definition.shortcut, MAX_COMMAND_SHORTCUT_CHARS)) {
      throw new Error(`Command "${definition.id}" has an invalid shortcut label.`);
    }
    shortcut = definition.shortcut;
  }
  const permissions = definition.permissions ?? {};
  const descriptor: CommandDescriptor = {
    id: definition.id,
    name: definition.name,
    description: definition.description,
    parameters,
    destructive: Boolean(permissions.destructive),
    mutating: Boolean(permissions.mutating),
  };
  if (shortcut !== undefined) {
    descriptor.shortcut = shortcut;
  }
  return { descriptor, handler: definition.handler };
}

export function validateCommandParams(
  descriptor: CommandDescriptor,
  rawParams: unknown,
): CommandParamValidation {
  if (rawParams === null || typeof rawParams !== "object" || Array.isArray(rawParams)) {
    return { ok: false, error: "Command parameters must be an object." };
  }
  const input = rawParams as Record<string, unknown>;
  const known = new Set(descriptor.parameters.map((parameter) => parameter.name));
  for (const key of Object.keys(input)) {
    if (!known.has(key)) {
      return { ok: false, error: `Unknown parameter "${key}".` };
    }
  }
  const params: Record<string, JsonValue> = {};
  for (const parameter of descriptor.parameters) {
    const value = input[parameter.name];
    if (value === undefined) {
      if (parameter.required) {
        return { ok: false, error: `Parameter "${parameter.label}" is required.` };
      }
      continue;
    }
    switch (parameter.type) {
      case "string": {
        if (typeof value !== "string") {
          return { ok: false, error: `Parameter "${parameter.label}" must be text.` };
        }
        if (Array.from(value).length > MAX_COMMAND_PARAM_VALUE_CHARS) {
          return {
            ok: false,
            error: `Parameter "${parameter.label}" must be at most ${MAX_COMMAND_PARAM_VALUE_CHARS} characters.`,
          };
        }
        if (parameter.required && value.trim().length === 0) {
          return { ok: false, error: `Parameter "${parameter.label}" is required.` };
        }
        params[parameter.name] = value;
        break;
      }
      case "number": {
        if (typeof value !== "number" || !Number.isFinite(value)) {
          return { ok: false, error: `Parameter "${parameter.label}" must be a finite number.` };
        }
        params[parameter.name] = value;
        break;
      }
      case "boolean": {
        if (typeof value !== "boolean") {
          return { ok: false, error: `Parameter "${parameter.label}" must be true or false.` };
        }
        params[parameter.name] = value;
        break;
      }
      case "select": {
        if (typeof value !== "string" || !(parameter.options ?? []).includes(value)) {
          return {
            ok: false,
            error: `Parameter "${parameter.label}" must be one of the available options.`,
          };
        }
        params[parameter.name] = value;
        break;
      }
      default:
        return { ok: false, error: `Parameter "${parameter.label}" has an unsupported type.` };
    }
  }
  return { ok: true, params };
}

export function buildCommandErrorMessage(
  error: unknown,
  fallback: string,
  redactor: Redactor,
): string {
  const raw =
    typeof error === "string"
      ? error
      : error instanceof Error && error.message.length > 0
        ? error.message
        : fallback;
  const cleaned = Array.from(redactor.redactString(raw), (char) =>
    isControlChar(char) ? " " : char,
  )
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  const bounded = truncateChars(cleaned.length > 0 ? cleaned : fallback, 240);
  return bounded.length > 0 ? bounded : "Command failed.";
}

export interface SanitizedCommandResult {
  value: JsonValue;
  truncated: boolean;
}

export function sanitizeCommandResult(result: unknown, redactor: Redactor): SanitizedCommandResult {
  const serialized = safeSerialize(result === undefined ? null : result, {
    redactor,
    maxDepth: 7,
    maxStringChars: MAX_COMMAND_RESULT_STRING_CHARS - 16,
    maxArrayItems: MAX_COMMAND_RESULT_ITEMS - 1,
    maxObjectKeys: MAX_COMMAND_RESULT_ITEMS - 1,
    maxBytes: MAX_COMMAND_RESULT_BYTES,
  });
  let encoded = "";
  try {
    encoded = JSON.stringify(serialized);
  } catch {
    encoded = "";
  }
  if (encoded.length > MAX_COMMAND_RESULT_BYTES) {
    return {
      value: `[Command result truncated: exceeded ${MAX_COMMAND_RESULT_BYTES} bytes]`,
      truncated: true,
    };
  }
  const truncated =
    encoded.includes("…[truncated]") || encoded.includes("[+") || encoded.includes("[MaxDepth]");
  return { value: serialized, truncated };
}

export function sanitizeCommandDescriptor(
  descriptor: CommandDescriptor,
  redactor: Redactor,
): CommandDescriptor {
  const clean = (value: string, max: number) => truncateChars(redactor.redactString(value), max);
  const parameters = descriptor.parameters.slice(0, MAX_COMMAND_PARAMETERS).map((parameter) => {
    const next: CommandParameterDescriptor = {
      name: parameter.name.slice(0, MAX_COMMAND_PARAM_NAME_CHARS),
      label: clean(parameter.label, MAX_COMMAND_PARAM_LABEL_CHARS),
      type: parameter.type,
      required: parameter.required,
    };
    if (parameter.description !== undefined) {
      next.description = clean(parameter.description, MAX_COMMAND_DESCRIPTION_CHARS);
    }
    if (parameter.options !== undefined) {
      next.options = parameter.options
        .slice(0, MAX_COMMAND_PARAM_OPTIONS)
        .map((option) => clean(option, MAX_COMMAND_PARAM_OPTION_CHARS));
    }
    return next;
  });
  const sanitized: CommandDescriptor = {
    id: descriptor.id,
    name: clean(descriptor.name, MAX_COMMAND_NAME_CHARS),
    description: clean(descriptor.description, MAX_COMMAND_DESCRIPTION_CHARS),
    parameters,
    destructive: descriptor.destructive,
    mutating: descriptor.mutating,
  };
  if (descriptor.shortcut !== undefined) {
    sanitized.shortcut = clean(descriptor.shortcut, MAX_COMMAND_SHORTCUT_CHARS);
  }
  return sanitized;
}

export function exceedsCommandRegistryLimit(count: number): boolean {
  return count > MAX_COMMAND_REGISTRY_COMMANDS;
}
