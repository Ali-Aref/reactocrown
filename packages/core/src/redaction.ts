import type { RedactionConfig } from "./types";

const DEFAULT_SENSITIVE_KEYS = [
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "api-key",
  "apikey",
  "api_key",
  "apiToken",
  "api_token",
  "apitoken",
  "password",
  "passwd",
  "pin",
  "pincode",
  "token",
  "access_token",
  "accessToken",
  "refresh_token",
  "refreshToken",
  "id_token",
  "secret",
  "client_secret",
  "sessionid",
  "session_id",
  "creditcard",
  "credit_card",
  "ssn",
];

/** Configurable query/header fields masked in free-form strings. */
const DEFAULT_QUERY_KEYS = [
  "token",
  "access_token",
  "refresh_token",
  "id_token",
  "password",
  "passwd",
  "pin",
  "secret",
  "api_key",
  "apikey",
  "authorization",
  "cookie",
];

const REDACTED = "[redacted]";

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const MAX_CONFIGURED_KEYS = 64;
const MAX_CONFIGURED_KEY_CHARS = 64;
const MAX_CONFIGURED_SECRETS = 32;
const MAX_SECRET_CHARS = 256;

function normalizeConfigList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") {
      continue;
    }
    const trimmed = item.trim();
    let hasControl = false;
    for (const char of trimmed) {
      const code = char.charCodeAt(0);
      if (code <= 0x1f || code === 0x7f) {
        hasControl = true;
        break;
      }
    }
    if (
      trimmed.length === 0 ||
      Array.from(trimmed).length > MAX_CONFIGURED_KEY_CHARS ||
      hasControl
    ) {
      continue;
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
    if (result.length >= MAX_CONFIGURED_KEYS) {
      break;
    }
  }
  return result;
}

export interface RedactorOptions extends RedactionConfig {
  /** Extra literals (for example the pairing credential) to mask in strings. */
  secrets?: string[];
}

export function isDefaultSensitiveKey(key: string): boolean {
  const normalized = normalizeKey(key);
  return normalized.length > 0 && DEFAULT_SENSITIVE_KEYS.includes(normalized);
}

export class Redactor {
  private sensitiveKeys = new Set<string>();
  private secrets: string[] = [];
  private queryPattern = /$^/g;
  private builtInDefaults = true;

  constructor(options: RedactorOptions = {}) {
    this.configure(options);
  }

  /**
   * Recomputes this redactor in place with the supplied options. Keeping the
   * same instance lets long-lived capture listeners pick up server policy
   * additions without reinstalling hooks.
   */
  configure(options: RedactorOptions = {}): void {
    const builtInDefaults = options.builtInDefaults !== false;
    this.builtInDefaults = builtInDefaults;
    const fields = normalizeConfigList(options.fields);
    const headers = normalizeConfigList(options.headers);
    const queryParams = normalizeConfigList(options.queryParams);
    const keys = [
      ...(builtInDefaults ? DEFAULT_SENSITIVE_KEYS : []),
      ...fields,
      ...headers,
      ...queryParams,
    ];
    this.sensitiveKeys = new Set(keys.map(normalizeKey).filter((key) => key.length > 0));
    const rawSecrets = Array.isArray(options.secrets) ? options.secrets : [];
    this.secrets = Array.from(
      new Set(
        rawSecrets
          .filter(
            (secret): secret is string =>
              typeof secret === "string" &&
              secret.length > 0 &&
              Array.from(secret).length <= MAX_SECRET_CHARS,
          )
          .slice(0, MAX_CONFIGURED_SECRETS)
          .sort((a, b) => b.length - a.length),
      ),
    );
    const textKeys = Array.from(
      new Set([
        ...(builtInDefaults ? DEFAULT_QUERY_KEYS : []),
        ...queryParams,
        ...fields,
        ...headers,
      ]),
    );
    this.queryPattern =
      textKeys.length > 0
        ? new RegExp(
            `(^|[?&\\s,;])((?:${textKeys.map((key) => escapeRegExp(key)).join("|")})=)([^&#\\s,;]+)`,
            "gi",
          )
        : /$^/g;
  }

  isSensitiveKey(key: string): boolean {
    return this.sensitiveKeys.has(normalizeKey(key));
  }

  redactString(value: string): string {
    let result = value;
    for (const secret of this.secrets) {
      if (result.includes(secret)) {
        result = result.split(secret).join(REDACTED);
      }
    }
    if (this.builtInDefaults) {
      result = result.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, `Bearer ${REDACTED}`);
      result = result.replace(
        /\b(password|passwd|pin|token|access_token|refresh_token|secret|api[_-]?key|authorization|cookie)\s*([:=])\s*([^\s&;,]+)/gi,
        `$1$2${REDACTED}`,
      );
    }
    result = result.replace(this.queryPattern, `$1$2${REDACTED}`);
    return result;
  }
}

/** Default redactor masks auth headers, cookies, tokens, passwords and PINs by key. */
export function createRedactor(options: RedactorOptions = {}): Redactor {
  return new Redactor(options);
}

export { DEFAULT_SENSITIVE_KEYS, REDACTED };
