export type LogLevel = "error" | "warning" | "info" | "debug" | "trace";

export const LOG_LEVEL_LABELS: Record<LogLevel, string> = {
  error: "Error",
  warning: "Warning",
  info: "Info",
  debug: "Debug",
  trace: "Trace",
};

export const LOG_LEVEL_SHORT_LABELS: Record<LogLevel, string> = {
  error: "error",
  warning: "warn",
  info: "info",
  debug: "debug",
  trace: "trace",
};

export const LOG_LEVELS: readonly LogLevel[] = ["trace", "debug", "info", "warning", "error"];

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export const HTTP_METHODS: readonly HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

export type RequestState = "success" | "pending" | "open" | "failed" | "cancelled" | "interrupted";

export type StatusTone = "success" | "info" | "warning" | "error" | "debug" | "neutral" | "muted";

export function httpStatusTone(status: number): StatusTone {
  if (status >= 200 && status <= 299) {
    return "success";
  }
  if (status >= 300 && status <= 399) {
    return "info";
  }
  if (status >= 400 && status <= 499) {
    return "warning";
  }
  if (status >= 500) {
    return "error";
  }
  return "neutral";
}

export function httpMethodTone(method: HttpMethod): Exclude<StatusTone, "neutral" | "muted"> {
  switch (method) {
    case "GET":
      return "success";
    case "POST":
      return "info";
    case "PUT":
      return "warning";
    case "PATCH":
      return "debug";
    case "DELETE":
      return "error";
  }
}
