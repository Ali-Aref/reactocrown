import type { HttpMethod, LogLevel, RequestState } from "@/lib/technical";

export interface DemoLogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  source: string;
  message: string;
  data?: Record<string, unknown>;
  stack?: string;
}

export interface DemoRequest {
  id: string;
  startTime: string;
  method: HttpMethod;
  url: string;
  path: string;
  type: "fetch" | "xhr";
  state: RequestState;
  status: number | null;
  durationMs: number | null;
  requestSize: number | null;
  responseSize: number | null;
  requestHeaders: Record<string, string>;
  responseHeaders: Record<string, string>;
  requestBody: unknown | null;
  responseBody: unknown | null;
  responseBodyUnavailable: string | null;
  responseNote: string | null;
  errorMessage: string | null;
}

export const DEMO_SESSION = {
  id: "demo-fixture",
  label: "Demo fixture",
  application: "Ledger Lantern (Demo)",
  device: "Pixel 8 Emulator (fictional)",
  platform: "Android",
  connectionLabel: "Not connected",
  fixture: true,
} as const;

export const DEMO_LOGS: readonly DemoLogEntry[] = [
  {
    id: "demo-log-001",
    timestamp: "2026-12-18T09:41:12.482Z",
    level: "info",
    source: "app/bootstrap",
    message: "ReactoCrown demo fixture booted",
    data: {
      application: "Ledger Lantern (Demo)",
      environment: "fixture",
      synthetic: true,
      features: { checkoutPreview: true, offlineQueue: false },
    },
  },
  {
    id: "demo-log-002",
    timestamp: "2026-12-18T09:41:12.640Z",
    level: "debug",
    source: "store/cart",
    message: "Hydrated cart store from demo fixture",
    data: { items: 2, total: 42.5, currency: "USD", source: "synthetic-seed" },
  },
  {
    id: "demo-log-003",
    timestamp: "2026-12-18T09:41:13.107Z",
    level: "info",
    source: "api/client",
    message: "GET /v1/catalog completed",
    data: { status: 200, durationMs: 284, cached: false, requestId: "demo-req-002" },
  },
  {
    id: "demo-log-004",
    timestamp: "2026-12-18T09:41:13.561Z",
    level: "warning",
    source: "api/client",
    message: "PATCH /v1/cart/items/42 rejected with 422",
    data: {
      status: 422,
      requestId: "demo-req-005",
      field: "quantity",
      reason: "Demo quantity must be between 1 and 9.",
    },
  },
  {
    id: "demo-log-005",
    timestamp: "2026-12-18T09:41:14.003Z",
    level: "debug",
    source: "ui/CartScreen",
    message: "Cart row rendered from fixture state",
    data: { sku: "DEMO-SKU-042", quantity: 3, rowIndex: 0, synthetic: true },
  },
  {
    id: "demo-log-006",
    timestamp: "2026-12-18T09:41:14.482Z",
    level: "info",
    source: "auth/session",
    message: "Demo session refreshed",
    data: { expiresInSec: 900, token: "demo-session-token-abc123", userId: "demo-user-7" },
  },
  {
    id: "demo-log-007",
    timestamp: "2026-12-18T09:41:15.020Z",
    level: "trace",
    source: "router/navigation",
    message: "Demo route changed",
    data: { from: "/catalog", to: "/cart", navigationCount: 2 },
  },
  {
    id: "demo-log-008",
    timestamp: "2026-12-18T09:41:15.511Z",
    level: "error",
    source: "api/client",
    message: "POST /v1/orders/preview failed with 500",
    data: {
      status: 500,
      requestId: "demo-req-006",
      durationMs: 412,
      retryable: false,
      response: { code: "DEMO_FIXTURE_FAILURE", message: "Synthetic upstream failure" },
    },
    stack: [
      "Error: Demo order preview rejected by fixture API",
      "    at previewOrder (src/features/checkout/order-service.ts:84:13)",
      "    at async submitOrder (src/features/checkout/CartScreen.tsx:42:7)",
      "    at async handleSubmit (src/features/checkout/CheckoutButton.tsx:27:5)",
    ].join("\n"),
  },
  {
    id: "demo-log-009",
    timestamp: "2026-12-18T09:41:16.094Z",
    level: "info",
    source: "store/cart",
    message: "Cart total recalculated",
    data: { previousTotal: 42.5, nextTotal: 38.0, currency: "USD", changedBy: "demo-fixture" },
  },
  {
    id: "demo-log-010",
    timestamp: "2026-12-18T09:41:16.830Z",
    level: "warning",
    source: "sync/queue",
    message: "Fixture sync paused while demo checkout is open",
    data: { queuedWrites: 0, reason: "synthetic-fixture", paused: true },
  },
  {
    id: "demo-log-011",
    timestamp: "2026-12-18T09:41:17.205Z",
    level: "debug",
    source: "sync/engine",
    message: "Fixture sync snapshot applied",
    data: {
      revision: 12,
      pendingWrites: 0,
      nested: { applied: true, synthetic: true, tags: ["demo", "fixture", "layout-preview"] },
    },
  },
  {
    id: "demo-log-012",
    timestamp: "2026-12-18T09:41:17.888Z",
    level: "info",
    source: "ui/Toast",
    message: "Displayed demo toast",
    data: { message: "Saved to demo workspace (fictional)", durationMs: 2500 },
  },
  {
    id: "demo-log-013",
    timestamp: "2026-12-18T09:41:18.314Z",
    level: "trace",
    source: "storage/cache",
    message: "Demo cache read",
    data: { key: "demo:preferences", hit: true, bytes: 184, synthetic: true },
  },
  {
    id: "demo-log-014",
    timestamp: "2026-12-18T09:41:19.002Z",
    level: "error",
    source: "boundary/DemoErrorBoundary",
    message: "Recovered from synthetic render failure",
    data: { recoverable: true, boundary: "CheckoutPreview", fallback: "DemoPreviewCard" },
    stack: [
      "Error: Synthetic render failure for fixture preview",
      "    at CheckoutPreview (src/features/checkout/CheckoutPreview.tsx:19:9)",
      "    at DemoErrorBoundary.componentDidCatch (src/features/demo/DemoErrorBoundary.tsx:31:11)",
    ].join("\n"),
  },
];

const JSON_HEADERS = {
  accept: "application/json",
  "x-demo-client": "ledger-lantern-fixture",
} as const;

export const DEMO_REQUESTS: readonly DemoRequest[] = [
  {
    id: "demo-req-001",
    startTime: "2026-12-18T09:41:13.102Z",
    method: "GET",
    url: "https://api.demo.invalid/v1/session",
    path: "/v1/session",
    type: "fetch",
    state: "success",
    status: 200,
    durationMs: 142,
    requestSize: 312,
    responseSize: 1840,
    requestHeaders: { ...JSON_HEADERS, authorization: "Bearer demo-auth-token-7f3a" },
    responseHeaders: {
      "content-type": "application/json",
      "x-request-id": "demo-req-001",
      "set-cookie": "demo_session=fixture-session-1234; Path=/; HttpOnly",
    },
    requestBody: null,
    responseBody: {
      sessionId: "demo-session-001",
      user: { id: "demo-user-7", displayName: "Demo Tester" },
      synthetic: true,
    },
    responseBodyUnavailable: null,
    responseNote: null,
    errorMessage: null,
  },
  {
    id: "demo-req-002",
    startTime: "2026-12-18T09:41:13.338Z",
    method: "GET",
    url: "https://api.demo.invalid/v1/catalog?page=1",
    path: "/v1/catalog?page=1",
    type: "fetch",
    state: "success",
    status: 200,
    durationMs: 284,
    requestSize: 296,
    responseSize: 24600,
    requestHeaders: JSON_HEADERS,
    responseHeaders: {
      "content-type": "application/json",
      "content-encoding": "gzip",
      "x-request-id": "demo-req-002",
    },
    requestBody: null,
    responseBody: {
      items: [
        { sku: "DEMO-SKU-041", name: "Fictional Canvas Tote", price: 24.5, inStock: true },
        { sku: "DEMO-SKU-042", name: "Fictional Travel Mug", price: 18, inStock: true },
      ],
      page: 1,
      nextPage: 2,
    },
    responseBodyUnavailable: null,
    responseNote:
      "Fixture preview is trimmed. Captured response bodies load on demand in the request inspector.",
    errorMessage: null,
  },
  {
    id: "demo-req-003",
    startTime: "2026-12-18T09:41:13.905Z",
    method: "POST",
    url: "https://api.demo.invalid/v1/cart/items",
    path: "/v1/cart/items",
    type: "fetch",
    state: "success",
    status: 201,
    durationMs: 186,
    requestSize: 148,
    responseSize: 612,
    requestHeaders: { ...JSON_HEADERS, "content-type": "application/json" },
    responseHeaders: {
      "content-type": "application/json",
      location: "/v1/cart/items/42",
      "x-request-id": "demo-req-003",
    },
    requestBody: { sku: "DEMO-SKU-042", quantity: 3 },
    responseBody: {
      cartId: "demo-cart-1",
      itemCount: 3,
      total: 42.5,
      currency: "USD",
    },
    responseBodyUnavailable: null,
    responseNote: null,
    errorMessage: null,
  },
  {
    id: "demo-req-004",
    startTime: "2026-12-18T09:41:14.120Z",
    method: "GET",
    url: "https://api.demo.invalid/v1/cart",
    path: "/v1/cart",
    type: "fetch",
    state: "success",
    status: 200,
    durationMs: 96,
    requestSize: 304,
    responseSize: 2400,
    requestHeaders: JSON_HEADERS,
    responseHeaders: {
      "content-type": "application/json",
      "x-request-id": "demo-req-004",
    },
    requestBody: null,
    responseBody: {
      cartId: "demo-cart-1",
      items: [
        { sku: "DEMO-SKU-042", quantity: 3, unitPrice: 12.5 },
        { sku: "DEMO-SKU-051", quantity: 1, unitPrice: 5 },
      ],
      total: 42.5,
      currency: "USD",
    },
    responseBodyUnavailable: null,
    responseNote: null,
    errorMessage: null,
  },
  {
    id: "demo-req-005",
    startTime: "2026-12-18T09:41:14.402Z",
    method: "PATCH",
    url: "https://api.demo.invalid/v1/cart/items/42",
    path: "/v1/cart/items/42",
    type: "fetch",
    state: "success",
    status: 422,
    durationMs: 121,
    requestSize: 184,
    responseSize: 388,
    requestHeaders: { ...JSON_HEADERS, "content-type": "application/json" },
    responseHeaders: {
      "content-type": "application/json",
      "x-request-id": "demo-req-005",
    },
    requestBody: { quantity: 12 },
    responseBody: {
      error: {
        code: "DEMO_VALIDATION",
        field: "quantity",
        message: "Demo quantity must be between 1 and 9.",
      },
    },
    responseBodyUnavailable: null,
    responseNote: null,
    errorMessage: null,
  },
  {
    id: "demo-req-006",
    startTime: "2026-12-18T09:41:15.088Z",
    method: "POST",
    url: "https://api.demo.invalid/v1/orders/preview",
    path: "/v1/orders/preview",
    type: "fetch",
    state: "success",
    status: 500,
    durationMs: 412,
    requestSize: 256,
    responseSize: 540,
    requestHeaders: { ...JSON_HEADERS, "content-type": "application/json" },
    responseHeaders: {
      "content-type": "application/json",
      "x-request-id": "demo-req-006",
    },
    requestBody: { cartId: "demo-cart-1", paymentToken: "demo-payment-token-9c2e" },
    responseBody: {
      error: {
        code: "DEMO_FIXTURE_FAILURE",
        message: "Synthetic upstream failure for inspector preview.",
        requestId: "demo-req-006",
      },
    },
    responseBodyUnavailable: null,
    responseNote: null,
    errorMessage: "Upstream returned HTTP 500 (synthetic fixture).",
  },
  {
    id: "demo-req-007",
    startTime: "2026-12-18T09:41:16.201Z",
    method: "GET",
    url: "https://api.demo.invalid/v1/profile/theme",
    path: "/v1/profile/theme",
    type: "xhr",
    state: "success",
    status: 304,
    durationMs: 41,
    requestSize: 192,
    responseSize: 0,
    requestHeaders: {
      accept: "application/json",
      "if-none-match": '"demo-theme-v3"',
    },
    responseHeaders: {
      etag: '"demo-theme-v3"',
      "cache-control": "no-cache",
      "x-request-id": "demo-req-007",
    },
    requestBody: null,
    responseBody: null,
    responseBodyUnavailable: "304 Not Modified — the fixture returned no response body.",
    responseNote: null,
    errorMessage: null,
  },
  {
    id: "demo-req-008",
    startTime: "2026-12-18T09:41:17.030Z",
    method: "PUT",
    url: "https://api.demo.invalid/v1/checkout/session",
    path: "/v1/checkout/session",
    type: "fetch",
    state: "cancelled",
    status: null,
    durationMs: 64,
    requestSize: 188,
    responseSize: null,
    requestHeaders: { ...JSON_HEADERS, "content-type": "application/json" },
    responseHeaders: {},
    requestBody: { cartId: "demo-cart-1", paymentToken: "demo-payment-token-9c2e" },
    responseBody: null,
    responseBodyUnavailable: "The request was cancelled before a response was received.",
    responseNote: null,
    errorMessage: "Aborted by caller (synthetic cancellation).",
  },
  {
    id: "demo-req-009",
    startTime: "2026-12-18T09:41:17.500Z",
    method: "DELETE",
    url: "https://api.demo.invalid/v1/cart/items/17",
    path: "/v1/cart/items/17",
    type: "fetch",
    state: "failed",
    status: null,
    durationMs: 2010,
    requestSize: 112,
    responseSize: null,
    requestHeaders: { ...JSON_HEADERS, authorization: "Bearer demo-auth-token-7f3a" },
    responseHeaders: {},
    requestBody: null,
    responseBody: null,
    responseBodyUnavailable: "The request failed before a response was received.",
    responseNote: null,
    errorMessage: "Network request failed (synthetic timeout in demo fixture).",
  },
  {
    id: "demo-req-010",
    startTime: "2026-12-18T09:41:18.940Z",
    method: "GET",
    url: "https://api.demo.invalid/v1/recommendations?limit=4",
    path: "/v1/recommendations?limit=4",
    type: "fetch",
    state: "pending",
    status: null,
    durationMs: null,
    requestSize: 128,
    responseSize: null,
    requestHeaders: JSON_HEADERS,
    responseHeaders: {},
    requestBody: null,
    responseBody: null,
    responseBodyUnavailable: "The request is still pending in the demo fixture.",
    responseNote: null,
    errorMessage: null,
  },
];
