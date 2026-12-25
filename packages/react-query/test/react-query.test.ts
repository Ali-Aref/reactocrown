import { MutationObserver, QueryClient, QueryObserver } from "@tanstack/react-query";
import {
  PROTOCOL_VERSION,
  serializeServerMessage,
  type MutationDetail,
  type MutationMetadataPayload,
  type QueryDetail,
  type QueryMetadataPayload,
} from "@reactocrown/protocol";
import { describe, expect, it, vi } from "vitest";
import type {
  ExtensionActionOutcome,
  ExtensionActionRequest,
  ExtensionContext,
  PublishableEvent,
} from "@reactocrown/core";
import { createReactoCrown, type Transport, type TransportFactory } from "@reactocrown/core";
import { createReactQueryExtension } from "../src/index";

interface CapturedContext {
  context: ExtensionContext;
  published: PublishableEvent[];
  setSession: (sessionId: string) => void;
}

function createContext(sessionId = "sess_queries_1"): CapturedContext {
  let currentSession = sessionId;
  const published: PublishableEvent[] = [];
  const context: ExtensionContext = {
    clientInfo: { name: "@reactocrown/react-native", version: "0.1.0" },
    capabilities: ["queries"],
    status: () =>
      ({
        state: "connected",
        sessionId: currentSession,
        attempt: 0,
        maxAttempts: 5,
        lastError: null,
        lastRejectionCode: null,
        reconnectDelayMs: null,
        queueSize: 0,
        queueBytes: 0,
        droppedEvents: 0,
        server: null,
      }) as unknown as ReturnType<ExtensionContext["status"]>,
    publish: (event) => {
      published.push(event);
      return `evt-${published.length}`;
    },
    redaction: () => ({ builtInDefaults: false, fields: [], headers: [], queryParams: [] }),
    onRedactionChange: () => () => undefined,
    info: () => undefined,
  };
  return {
    context,
    published,
    setSession: (next) => {
      currentSession = next;
    },
  };
}

function queryAction(
  requestId: string,
  queryId: string,
  action: "refetch" | "invalidate" | "reset" | "remove",
): ExtensionActionRequest {
  return { type: "query.action", payload: { requestId, queryId, action } };
}

function detailAction(
  requestId: string,
  target: "query" | "mutation",
  targetId: string,
): ExtensionActionRequest {
  return { type: "query.detail", payload: { requestId, target, targetId } };
}

function resyncAction(requestId: string): ExtensionActionRequest {
  return { type: "query.resync", payload: { requestId } };
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function queryEvents(published: PublishableEvent[]) {
  return published.filter((event) => event.type === "query.query") as Array<{
    type: "query.query";
    payload: QueryMetadataPayload;
  }>;
}

function queryKeyFirst(key: QueryMetadataPayload["queryKey"]): unknown {
  return Array.isArray(key) ? key[0] : undefined;
}

function mutationEvents(published: PublishableEvent[]) {
  return published.filter((event) => event.type === "query.mutation") as Array<{
    type: "query.mutation";
    payload: MutationMetadataPayload;
  }>;
}

function integrationEvents(published: PublishableEvent[]) {
  return published.filter((event) => event.type === "query.integration");
}

function expectOk(outcome: ExtensionActionOutcome | undefined) {
  if (!outcome || !outcome.ok) {
    throw new Error(`expected ok outcome, got ${outcome ? outcome.error : "undefined"}`);
  }
  return outcome;
}

describe("createReactQueryExtension", () => {
  it("validates configuration and disables cache actions by default", () => {
    expect(() => createReactQueryExtension({ client: null as unknown as QueryClient })).toThrow(
      /QueryClient/,
    );
    expect(() =>
      createReactQueryExtension({
        client: new QueryClient(),
        actions: { enabled: true, allowed: [] },
      }),
    ).toThrow(/allowed action/);
    expect(() =>
      createReactQueryExtension({
        client: new QueryClient(),
        actions: { enabled: true, allowed: ["bogus" as never] },
      }),
    ).toThrow(/unknown action/);
    expect(() =>
      createReactQueryExtension({
        client: new QueryClient(),
        name: "bad\nname",
      }),
    ).toThrow(/printable/);

    const client = new QueryClient();
    const extension = createReactQueryExtension({ client, redaction: { builtInDefaults: true } });
    const captured = createContext();
    const teardown = extension.start?.(captured.context);
    expect(typeof teardown).toBe("function");
    const integration = integrationEvents(captured.published)[0];
    expect(integration?.type).toBe("query.integration");
    expect(integration && integration.type === "query.integration").toBe(true);
    if (integration && integration.type === "query.integration") {
      expect(integration.payload.actions).toEqual([]);
    }
  });

  it("maps query status, fetch status, stale state, observers and timestamps", async () => {
    const client = new QueryClient();
    const captured = createContext();
    const extension = createReactQueryExtension({ client, redaction: { builtInDefaults: true } });
    const teardown = await Promise.resolve(extension.start?.(captured.context));

    await client.fetchQuery({
      queryKey: ["tasks", { status: "open" }],
      queryFn: async () => ({ items: [{ id: "synthetic-task" }] }),
      staleTime: 60_000,
    });
    await settle();
    let latest = queryEvents(captured.published).at(-1)?.payload;
    expect(latest).toBeDefined();
    expect(latest?.queryKey).toEqual(["tasks", { status: "open" }]);
    expect(latest?.status).toBe("success");
    expect(latest?.fetchStatus).toBe("idle");
    expect(latest?.stale).toBe(false);
    expect(latest?.invalidated).toBe(false);
    expect(latest?.active).toBe(false);
    expect(latest?.observerCount).toBe(0);
    expect(latest?.hasData).toBe(true);
    expect(latest?.hasError).toBe(false);
    expect(latest?.dataUpdatedAt).toBeGreaterThan(0);
    expect(latest?.errorUpdatedAt).toBe(0);
    const queryId = latest!.queryId;
    expect(queryId).toMatch(/^q_[0-9a-f]{32}$/);

    // Observer becomes active; metadata updates without copying cached data.
    const observer = new QueryObserver(client, {
      queryKey: ["tasks", { status: "open" }],
      queryFn: async () => ({ items: [{ id: "synthetic-task" }] }),
      staleTime: 60_000,
      retry: false,
    });
    const unsubscribeObserver = observer.subscribe(() => undefined);
    await settle();
    latest = queryEvents(captured.published).at(-1)?.payload;
    expect(latest?.queryId).toBe(queryId);
    expect(latest?.active).toBe(true);
    expect(latest?.observerCount).toBe(1);
    expect(JSON.stringify(captured.published)).not.toContain("synthetic-task");

    await client.invalidateQueries({
      queryKey: ["tasks", { status: "open" }],
      exact: true,
      refetchType: "none",
    });
    await settle();
    latest = queryEvents(captured.published).at(-1)?.payload;
    expect(latest?.queryId).toBe(queryId);
    expect(latest?.invalidated).toBe(true);
    expect(latest?.stale).toBe(true);

    // Stable serialized query identity is independent of object key order.
    const sameKeyId = queryEvents(captured.published).find(
      (event) => event.payload.queryId === queryId,
    )?.payload.queryId;
    await client.fetchQuery({
      queryKey: ["tasks", { status: "open" }],
      queryFn: async () => ({ items: [] }),
      staleTime: 60_000,
    });
    expect(
      queryEvents(captured.published).filter((event) => event.payload.queryId === sameKeyId).length,
    ).toBeGreaterThan(0);

    // Error status, failure count and error timestamp.
    await client
      .fetchQuery({
        queryKey: ["failing"],
        queryFn: async () => {
          throw new Error("synthetic query failure");
        },
        retry: false,
      })
      .catch(() => undefined);
    await settle();
    const failing = queryEvents(captured.published)
      .filter((event) => queryKeyFirst(event.payload.queryKey) === "failing")
      .at(-1)?.payload;
    expect(failing?.status).toBe("error");
    expect(failing?.hasError).toBe(true);
    expect(failing?.hasData).toBe(false);
    expect(failing?.errorUpdatedAt).toBeGreaterThan(0);
    expect(failing?.fetchFailureCount).toBeGreaterThanOrEqual(0);

    // Fetching and paused mapping through public Query.setState.
    const streaming = client.getQueryCache().build(client, {
      queryKey: ["streaming"],
      queryFn: () => new Promise(() => undefined),
      retry: false,
    });
    streaming.setState({ status: "pending", fetchStatus: "fetching" });
    await settle();
    expect(
      queryEvents(captured.published)
        .filter((event) => queryKeyFirst(event.payload.queryKey) === "streaming")
        .at(-1)?.payload.fetchStatus,
    ).toBe("fetching");
    streaming.setState({ fetchStatus: "paused" });
    await settle();
    expect(
      queryEvents(captured.published)
        .filter((event) => queryKeyFirst(event.payload.queryKey) === "streaming")
        .at(-1)?.payload.fetchStatus,
    ).toBe("paused");
    void streaming.cancel();

    unsubscribeObserver();
    await settle();
    latest = queryEvents(captured.published)
      .filter((event) => event.payload.queryId === queryId)
      .at(-1)?.payload;
    expect(latest?.observerCount).toBe(0);
    expect(latest?.active).toBe(false);

    // Teardown detaches subscriptions and stops publishing.
    const eventsBeforeStop = captured.published.length;
    observer.destroy();
    extension.stop?.();
    await client.fetchQuery({
      queryKey: ["after-stop"],
      queryFn: async () => ({ hidden: true }),
    });
    client.setQueryData(["tasks", { status: "open" }], { items: [] });
    await settle();
    expect(captured.published.length).toBe(eventsBeforeStop);
    if (typeof teardown === "function") {
      teardown();
    }
  });

  it("coalesces metadata updates and captures mutation lifecycle read-only", async () => {
    const client = new QueryClient();
    const captured = createContext();
    const extension = createReactQueryExtension({ client, redaction: { builtInDefaults: true } });
    extension.start?.(captured.context);

    client.setQueryData(["counter"], 1);
    await settle();
    const before = queryEvents(captured.published).length;
    client.setQueryData(["counter"], 2);
    client.setQueryData(["counter"], 3);
    client.setQueryData(["counter"], 4);
    await settle();
    const updates = queryEvents(captured.published).slice(before);
    expect(updates).toHaveLength(1);
    expect(updates[0]?.payload.hasData).toBe(true);
    expect("data" in updates[0]!.payload).toBe(false);
    expect(JSON.stringify(updates)).not.toContain("counter-data-sentinel");

    const mutationObserver = new MutationObserver(client, {
      mutationKey: ["createTask", "form"],
      mutationFn: async (variables: { title: string; password: string }) => {
        await Promise.resolve();
        return { id: "task-1", title: variables.title, token: "synthetic-token-value" };
      },
    });
    await mutationObserver.mutate({
      title: "Synthetic task",
      password: "synthetic-mutation-password",
    });
    await settle();
    const mutations = mutationEvents(captured.published);
    expect(mutations.length).toBeGreaterThan(0);
    const latest = mutations.at(-1)!.payload;
    expect(latest.mutationId).toMatch(/^m_[0-9a-f]{32}$/);
    expect(latest.mutationKey).toEqual(["createTask", "form"]);
    expect(latest.status).toBe("success");
    expect(latest.paused).toBe(false);
    expect(latest.failureCount).toBe(0);
    expect(latest.hasVariables).toBe(true);
    expect(latest.hasData).toBe(true);
    expect(latest.hasError).toBe(false);
    expect(latest.submittedAt).toBeGreaterThan(0);
    expect(JSON.stringify(mutations)).not.toContain("synthetic-mutation-password");
    expect(JSON.stringify(mutations)).not.toContain("synthetic-token-value");

    const detailOutcome = expectOk(
      await extension.handleAction?.(
        detailAction("detail-mutation-1", "mutation", latest.mutationId),
        captured.context,
      ),
    );
    const detail = detailOutcome.mutation as MutationDetail;
    expect(detail.variables).toEqual({
      title: "Synthetic task",
      password: "[redacted]",
    });
    expect(detail.data).toEqual({
      id: "task-1",
      title: "Synthetic task",
      token: "[redacted]",
    });
    expect(detail.error).toBeNull();
    expect(detail.hasError).toBe(false);
    expect(JSON.stringify(detail)).not.toContain("synthetic-mutation-password");
    expect(JSON.stringify(detail)).not.toContain("synthetic-token-value");

    // Mutations are read-only: replay/execution actions are rejected.
    const rejected = await extension.handleAction?.(
      queryAction("action-mutation-1", latest.mutationId, "refetch"),
      captured.context,
    );
    expect(rejected?.ok).toBe(false);
  });

  it("redacts keys, cached data, errors and variables and bounds large values", async () => {
    const client = new QueryClient();
    const captured = createContext();
    const extension = createReactQueryExtension({
      client,
      redaction: {
        builtInDefaults: true,
        secrets: ["integration-literal-secret"],
        fields: ["customerEmail"],
      },
      maxValueBytes: 1024,
    });
    extension.start?.(captured.context);

    const sensitiveKey = [
      "users",
      { token: "raw-query-token", safe: "visible", customerEmail: "raw@example.invalid" },
    ];
    await client
      .fetchQuery({
        queryKey: sensitiveKey,
        queryFn: async () => ({
          profile: {
            name: "Synthetic Developer",
            password: "raw-cached-password",
            apiToken: "integration-literal-secret",
            customerEmail: "raw@example.invalid",
          },
        }),
        retry: false,
      })
      .catch(() => undefined);
    await client
      .fetchQuery({
        queryKey: ["large-cache"],
        queryFn: async () => ({ large: "x".repeat(20_000), password: "raw-large-password" }),
        retry: false,
      })
      .catch(() => undefined);
    await settle();

    const metadataEvents = queryEvents(captured.published);
    const metadata = metadataEvents
      .filter(
        (event) => Array.isArray(event.payload.queryKey) && event.payload.queryKey[0] === "users",
      )
      .at(-1)!.payload;
    expect(JSON.stringify(metadata.queryKey)).not.toContain("raw-query-token");
    expect(metadata.queryKey).toEqual([
      "users",
      { token: "[redacted]", safe: "visible", customerEmail: "[redacted]" },
    ]);
    const serializedEvents = JSON.stringify(captured.published);
    expect(serializedEvents).not.toContain("raw-query-token");
    expect(serializedEvents).not.toContain("raw-cached-password");
    expect(serializedEvents).not.toContain("integration-literal-secret");
    expect(serializedEvents).not.toContain("raw@example.invalid");
    expect(serializedEvents).not.toContain("Synthetic Developer");
    expect(serializedEvents).not.toContain("x".repeat(200));

    const detailOutcome = expectOk(
      await extension.handleAction?.(
        detailAction("detail-query-1", "query", metadata.queryId),
        captured.context,
      ),
    );
    const detail = detailOutcome.query as QueryDetail;
    expect(detail.data).toMatchObject({
      profile: {
        name: "Synthetic Developer",
        password: "[redacted]",
        apiToken: "[redacted]",
        customerEmail: "[redacted]",
      },
    });
    expect(detail.dataTruncated).toBe(false);
    expect(JSON.stringify(detail)).not.toContain("raw-cached-password");
    expect(JSON.stringify(detail)).not.toContain("integration-literal-secret");
    expect(JSON.stringify(detail)).not.toContain("raw@example.invalid");

    const largeMetadata = metadataEvents
      .filter(
        (event) =>
          Array.isArray(event.payload.queryKey) && event.payload.queryKey[0] === "large-cache",
      )
      .at(-1)!.payload;
    const largeDetail = expectOk(
      await extension.handleAction?.(
        detailAction("detail-query-large", "query", largeMetadata.queryId),
        captured.context,
      ),
    ).query as QueryDetail;
    expect(largeDetail.dataTruncated).toBe(true);
    expect(largeDetail.dataBytes).toBeLessThanOrEqual(1024);
    expect(JSON.stringify(largeDetail)).not.toContain("raw-large-password");
    expect(JSON.stringify(largeDetail)).not.toContain("x".repeat(500));

    // Error objects are sanitized before capture.
    const errorQuery = client.getQueryCache().build(client, {
      queryKey: ["errored", { token: "raw-error-key-token" }],
      queryFn: async () => {
        throw Object.assign(new Error("visible synthetic error"), {
          password: "raw-error-password",
          detail: "authorization: Bearer raw-bearer-token",
          meta: { customerEmail: "raw@example.invalid" },
        });
      },
      retry: false,
    });
    await errorQuery.fetch().catch(() => undefined);
    await settle();
    const errorMetadata = queryEvents(captured.published)
      .filter((event) => queryKeyFirst(event.payload.queryKey) === "errored")
      .at(-1)!.payload;
    expect(errorMetadata.hasError).toBe(true);
    const errorDetail = expectOk(
      await extension.handleAction?.(
        detailAction("detail-query-2", "query", errorMetadata.queryId),
        captured.context,
      ),
    ).query as QueryDetail;
    expect(errorDetail.hasError).toBe(true);
    const serializedError = JSON.stringify(errorDetail.error);
    expect(serializedError).toContain("visible synthetic error");
    expect(serializedError).not.toContain("raw-error-password");
    expect(serializedError).not.toContain("raw-bearer-token");
    expect(serializedError).not.toContain("raw@example.invalid");
    expect(serializedError).not.toContain("raw-error-key-token");
  });

  it("enforces explicit action authorization and publishes action results", async () => {
    const queryFn = vi.fn(async () => ({ value: "from-app" }));
    const client = new QueryClient();
    const disabledContext = createContext();
    const disabled = createReactQueryExtension({ client });
    disabled.start?.(disabledContext.context);
    await client.fetchQuery({ queryKey: ["tasks"], queryFn, retry: false });
    await settle();
    const wireQueryId = queryEvents(disabledContext.published).at(-1)!.payload.queryId;
    const denied = await disabled.handleAction?.(
      queryAction("disabled-1", wireQueryId, "refetch"),
      disabledContext.context,
    );
    expect(denied).toEqual({
      ok: false,
      error: "Query cache actions are disabled for this client.",
    });

    const client2 = new QueryClient();
    const captured = createContext();
    const refetchSpy = vi.fn(async () => ({ value: `refetched-${refetchSpy.mock.calls.length}` }));
    const extension = createReactQueryExtension({
      client: client2,
      actions: { enabled: true, allowed: ["refetch", "invalidate", "reset", "remove"] },
      redaction: { builtInDefaults: true },
    });
    const teardown = extension.start?.(captured.context);
    await client2.fetchQuery({ queryKey: ["tasks"], queryFn: refetchSpy, retry: false });
    await settle();
    const metadata = queryEvents(captured.published).at(-1)!.payload;
    const targetId = metadata.queryId;
    const initialCalls = refetchSpy.mock.calls.length;

    const refetched = expectOk(
      await extension.handleAction?.(
        queryAction("action-refetch-1", targetId, "refetch"),
        captured.context,
      ),
    );
    expect(refetched.changed).toBe(true);
    expect(refetchSpy.mock.calls.length).toBe(initialCalls + 1);
    expect(client2.getQueryData(["tasks"])).toEqual({
      value: `refetched-${refetchSpy.mock.calls.length}`,
    });

    expectOk(
      await extension.handleAction?.(
        queryAction("action-invalidate-1", targetId, "invalidate"),
        captured.context,
      ),
    );
    expect(client2.getQueryState(["tasks"])?.isInvalidated).toBe(true);
    expect(queryEvents(captured.published).at(-1)!.payload.invalidated).toBe(true);

    expectOk(
      await extension.handleAction?.(
        queryAction("action-reset-1", targetId, "reset"),
        captured.context,
      ),
    );
    expect(client2.getQueryData(["tasks"])).toBeUndefined();
    expect(client2.getQueryState(["tasks"])?.status).toBe("pending");

    expectOk(
      await extension.handleAction?.(
        queryAction("action-remove-1", targetId, "remove"),
        captured.context,
      ),
    );
    expect(client2.getQueryData(["tasks"])).toBeUndefined();
    expect(client2.getQueryCache().getAll()).toHaveLength(0);
    expect(
      captured.published.some(
        (event) =>
          event.type === "query.removed" &&
          event.payload.kind === "query" &&
          event.payload.targetId === targetId,
      ),
    ).toBe(true);
    const missing = await extension.handleAction?.(
      detailAction("detail-missing-1", "query", targetId),
      captured.context,
    );
    expect(missing).toEqual({ ok: false, error: "Query was not found in the cache." });

    // Allowed subsets reject other actions without touching the cache.
    const client3 = new QueryClient();
    const restrictedContext = createContext();
    const restricted = createReactQueryExtension({
      client: client3,
      actions: { enabled: true, allowed: ["invalidate"] },
    });
    restricted.start?.(restrictedContext.context);
    await client3.fetchQuery({
      queryKey: ["restricted"],
      queryFn: async () => ({ ok: true }),
      retry: false,
    });
    await settle();
    const restrictedId = queryEvents(restrictedContext.published).at(-1)!.payload.queryId;
    const disallowed = await restricted.handleAction?.(
      queryAction("action-disallowed-1", restrictedId, "remove"),
      restrictedContext.context,
    );
    expect(disallowed).toEqual({
      ok: false,
      error: "This query cache action is not enabled for this client.",
    });
    expect(client3.getQueryCache().getAll()).toHaveLength(1);

    // Refetch failures are reported safely and update query error state.
    const client4 = new QueryClient();
    const failureContext = createContext();
    const failureExtension = createReactQueryExtension({
      client: client4,
      actions: { enabled: true, allowed: ["refetch"] },
      redaction: { builtInDefaults: true },
    });
    failureExtension.start?.(failureContext.context);
    const failingFn = vi
      .fn<() => Promise<{ ok: boolean }>>()
      .mockRejectedValue(new Error("password=synthetic-refetch-secret"));
    await client4
      .fetchQuery({
        queryKey: ["retryable"],
        queryFn: failingFn,
        retry: false,
      })
      .catch(() => undefined);
    await settle();
    const failingId = queryEvents(failureContext.published).at(-1)!.payload.queryId;
    failureContext.published.length = 0;
    const failure = await failureExtension.handleAction?.(
      queryAction("action-failing-1", failingId, "refetch"),
      failureContext.context,
    );
    expect(failure?.ok).toBe(false);
    if (failure && !failure.ok) {
      expect(failure.error).toContain("Query refetch failed");
      expect(failure.error).not.toContain("synthetic-refetch-secret");
    }
    expect(failingFn).toHaveBeenCalledTimes(2);
    expect(client4.getQueryState(["retryable"])?.status).toBe("error");
    expect(queryEvents(failureContext.published).at(-1)?.payload.hasError).toBe(true);

    if (typeof teardown === "function") {
      teardown();
    }
  });

  it("resyncs bounded snapshots, removes stale entries and isolates clients", async () => {
    const clientA = new QueryClient();
    const clientB = new QueryClient();
    const capturedA = createContext("sess_a");
    const capturedB = createContext("sess_b");
    const extensionA = createReactQueryExtension({ client: clientA, maxQueries: 2 });
    const extensionB = createReactQueryExtension({ client: clientB });
    extensionA.start?.(capturedA.context);
    extensionB.start?.(capturedB.context);

    await Promise.all([
      clientA.fetchQuery({ queryKey: ["a-1"], queryFn: async () => 1 }),
      clientA.fetchQuery({ queryKey: ["a-2"], queryFn: async () => 2 }),
      clientA.fetchQuery({ queryKey: ["a-3"], queryFn: async () => 3 }),
      clientB.fetchQuery({ queryKey: ["b-1"], queryFn: async () => 1 }),
    ]);
    await settle();
    expect(JSON.stringify(capturedA.published)).not.toContain("b-1");
    expect(JSON.stringify(capturedB.published)).not.toContain("a-1");
    const integrationA = integrationEvents(capturedA.published).at(-1);
    expect(
      integrationA && integrationA.type === "query.integration"
        ? integrationA.payload.queriesTruncated
        : null,
    ).toBe(true);
    const idsA = new Set(queryEvents(capturedA.published).map((event) => event.payload.queryId));
    expect(idsA.size).toBe(2);
    const idsB = new Set(queryEvents(capturedB.published).map((event) => event.payload.queryId));
    expect(idsB.size).toBe(1);

    // Cross-client lookup is rejected.
    const cross = await extensionB.handleAction?.(
      detailAction("cross-detail-1", "query", [...idsA][0]!),
      capturedB.context,
    );
    expect(cross).toEqual({ ok: false, error: "Query was not found in the cache." });

    // Resync republishes integration + all tracked descriptors.
    capturedA.published.length = 0;
    expectOk(await extensionA.handleAction?.(resyncAction("resync-1"), capturedA.context));
    expect(integrationEvents(capturedA.published)).toHaveLength(1);
    expect(queryEvents(capturedA.published)).toHaveLength(2);
    expect(queryEvents(capturedA.published).every((event) => idsA.has(event.payload.queryId))).toBe(
      true,
    );

    // Reconnect with a new session publishes a fresh snapshot without tombstones.
    const nextContext = createContext("sess_a_reconnected");
    extensionA.onConnect?.(nextContext.context);
    expect(integrationEvents(nextContext.published)).toHaveLength(1);
    expect(queryEvents(nextContext.published)).toHaveLength(2);
    expect(nextContext.published.some((event) => event.type === "query.removed")).toBe(false);
    const reconnectIds = new Set(
      queryEvents(nextContext.published).map((event) => event.payload.queryId),
    );
    expect(reconnectIds).toEqual(idsA);

    // Same-session resync removes descriptors no longer in the cache.
    clientA.removeQueries({ queryKey: ["a-1"] });
    await settle();
    nextContext.published.length = 0;
    expectOk(await extensionA.handleAction?.(resyncAction("resync-2"), nextContext.context));
    expect(queryEvents(nextContext.published).map((event) => event.payload.queryId).length).toBe(2);
    expect(
      queryEvents(nextContext.published).some(
        (event) => queryKeyFirst(event.payload.queryKey) === "a-1",
      ),
    ).toBe(false);
  });

  it("dispatches correlated detail and action responses through the core SDK", async () => {
    const client = new QueryClient();
    const sent: string[] = [];
    let transport: Transport | null = null;
    const factory: TransportFactory = () => {
      transport = {
        connect: () => undefined,
        send: (data: string) => {
          sent.push(data);
        },
        close: () => undefined,
      };
      return transport;
    };
    const sdk = createReactoCrown({
      url: "ws://127.0.0.1:9090",
      token: "rc_query_pairing_token",
      client: { name: "@reactocrown/react-native", version: "0.1.0" },
      consoleCapture: false,
      networkCapture: false,
      reconnect: { enabled: false },
      batching: { intervalMs: 10, maxEvents: 20 },
      transportFactory: factory,
    });
    sdk.use(
      createReactQueryExtension({
        client,
        actions: { enabled: true, allowed: ["invalidate"] },
        redaction: { builtInDefaults: true },
      }),
    );
    await client.fetchQuery({
      queryKey: ["sdk", { token: "raw-sdk-key-token" }],
      queryFn: async () => ({ password: "raw-sdk-data-password", safe: "visible" }),
    });
    const connectPromise = sdk.connect();
    await Promise.resolve();
    transport!.onOpen?.();
    transport!.onMessage?.(
      serializeServerMessage({
        v: PROTOCOL_VERSION,
        type: "control.welcome",
        id: "welcome-1",
        timestamp: Date.now(),
        payload: {
          sessionId: "sess_sdk_query",
          protocolVersion: PROTOCOL_VERSION,
          server: { name: "ReactoCrown", version: "0.1.0" },
          heartbeatIntervalMs: 15000,
          heartbeatTimeoutMs: 45000,
          maxFrameBytes: 256 * 1024,
          maxBatchEvents: 100,
          maxQueueEvents: 500,
          resume: false,
          capabilities: ["logs", "queries"],
        },
      }),
    );
    await connectPromise;
    await sdk.flush();
    const nonHelloText = sent
      .filter((raw) => (JSON.parse(raw) as { type: string }).type !== "control.hello")
      .join("\n");
    expect(sent.join("\n")).toContain('"capabilities":["logs","queries"]');
    expect(nonHelloText).not.toContain("raw-sdk-key-token");
    expect(nonHelloText).not.toContain("raw-sdk-data-password");
    expect(nonHelloText).not.toContain("rc_query_pairing_token");
    const batch = sent
      .map(
        (raw) =>
          JSON.parse(raw) as {
            type: string;
            payload: {
              events?: Array<{ type: string; payload: { queryId?: string; queryKey?: unknown } }>;
            };
          },
      )
      .find((message) => message.type === "event.batch");
    const queryEvent = batch?.payload.events?.find((event) => event.type === "query.query");
    expect(queryEvent?.payload.queryKey).toEqual(["sdk", { token: "[redacted]" }]);
    const queryId = queryEvent?.payload.queryId;
    expect(queryId).toBeTruthy();

    // Request detail and an action via control.query_request.
    sent.length = 0;
    transport!.onMessage?.(
      serializeServerMessage({
        v: PROTOCOL_VERSION,
        type: "control.query_request",
        id: "req-detail-1",
        timestamp: Date.now(),
        payload: {
          requestId: "req-detail-1",
          operation: "get_query",
          queryId: queryId!,
        },
      }),
    );
    transport!.onMessage?.(
      serializeServerMessage({
        v: PROTOCOL_VERSION,
        type: "control.query_request",
        id: "req-action-1",
        timestamp: Date.now(),
        payload: {
          requestId: "req-action-1",
          operation: "action",
          queryId: queryId!,
          action: "refetch",
        },
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    const responses = sent
      .map((raw) => JSON.parse(raw) as { type: string; payload: Record<string, unknown> })
      .filter((message) => message.type === "control.query_response")
      .map((message) => message.payload);
    const detailResponse = responses.find((payload) => payload.requestId === "req-detail-1");
    expect(detailResponse).toMatchObject({
      operation: "get_query",
      ok: true,
      queryId,
    });
    const detail = detailResponse?.query as QueryDetail;
    expect(detail.data).toEqual({ password: "[redacted]", safe: "visible" });
    expect(JSON.stringify(detailResponse)).not.toContain("raw-sdk-data-password");
    const actionResponse = responses.find((payload) => payload.requestId === "req-action-1");
    expect(actionResponse).toEqual({
      requestId: "req-action-1",
      operation: "action",
      ok: false,
      queryId,
      action: "refetch",
      error: "This query cache action is not enabled for this client.",
    });
    sdk.disconnect();
    client.clear();
  });
});
