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

export interface RedactorOptions extends RedactionConfig {
  /** Extra literals (for example the pairing credential) to mask in strings. */
  secrets?: string[];
}

export class Redactor {
  private sensitiveKeys = new Set<string>();
  private secrets: string[] = [];
  private queryPattern = /$^/g;

  constructor(options: RedactorOptions = {}) {
    this.configure(options);
  }

  /**
   * Recomputes this redactor in place with the supplied options. Keeping the
   * same instance lets long-lived capture listeners pick up server policy
   * additions without reinstalling hooks.
   */
  configure(options: RedactorOptions = {}): void {
    const keys = [
      ...DEFAULT_SENSITIVE_KEYS,
      ...(options.fields ?? []),
      ...(options.headers ?? []),
      ...(options.queryParams ?? []),
    ];
    this.sensitiveKeys = new Set(keys.map(normalizeKey).filter((key) => key.length > 0));
    this.secrets = Array.from(
      new Set(
        (options.secrets ?? [])
          .filter((secret) => typeof secret === "string" && secret.length > 0)
          .sort((a, b) => b.length - a.length),
      ),
    );
    const textKeys = DEFAULT_QUERY_KEYS.concat(
      options.queryParams ?? [],
      options.fields ?? [],
      options.headers ?? [],
    );
    this.queryPattern = new RegExp(
      `(^|[?&\\s,;])((?:${textKeys.map((key) => escapeRegExp(key)).join("|")})=)([^&#\\s,;]+)`,
      "gi",
    );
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
    result = result.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, `Bearer ${REDACTED}`);
    result = result.replace(
      /\b(password|passwd|pin|token|access_token|refresh_token|secret|api[_-]?key|authorization|cookie)\s*([:=])\s*([^\s&;,]+)/gi,
      `$1$2${REDACTED}`,
    );
    result = result.replace(this.queryPattern, `$1$2${REDACTED}`);
    return result;
  }
}

/** Default redactor masks auth headers, cookies, tokens, passwords and PINs by key. */
export function createRedactor(options: RedactorOptions = {}): Redactor {
  return new Redactor(options);
}

export { DEFAULT_SENSITIVE_KEYS, REDACTED };
