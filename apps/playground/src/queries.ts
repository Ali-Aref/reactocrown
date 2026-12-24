import {
  MutationObserver,
  QueryClient,
  QueryObserver,
  type QueryKey,
  type QueryObserverOptions,
} from "@tanstack/react-query";
import { createReactQueryExtension, type ReactoCrownExtension } from "@reactocrown/react-query";

export const playgroundQueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      staleTime: 10_000,
      gcTime: 5 * 60_000,
    },
    mutations: {
      retry: false,
    },
  },
});

type PlaygroundObserver = QueryObserver<unknown, Error, unknown, unknown, QueryKey>;

const queryObservers = new Map<string, { observer: PlaygroundObserver; unsubscribe: () => void }>();

export interface PlaygroundQueryExtensionOptions {
  actionsEnabled?: boolean;
}

export function createPlaygroundQueryExtension(
  options: PlaygroundQueryExtensionOptions = {},
): ReactoCrownExtension {
  const actionsEnabled = options.actionsEnabled === true;
  return createReactQueryExtension({
    name: "playground-react-query",
    client: playgroundQueryClient,
    actions: actionsEnabled
      ? {
          enabled: true,
          allowed: ["refetch", "invalidate", "reset", "remove"],
        }
      : { enabled: false, allowed: [] },
    redaction: {
      fields: ["customerEmail"],
      secrets: ["synthetic-query-secret"],
    },
    maxQueries: 50,
    maxMutations: 25,
  });
}

function getOrCreateObserver(
  keyId: string,
  options: QueryObserverOptions<unknown, Error, unknown, unknown, QueryKey>,
): PlaygroundObserver {
  const existing = queryObservers.get(keyId);
  if (existing) {
    return existing.observer;
  }
  const observer = new QueryObserver<unknown, Error, unknown, unknown, QueryKey>(
    playgroundQueryClient,
    options,
  ) as PlaygroundObserver;
  const unsubscribe = observer.subscribe(() => undefined);
  queryObservers.set(keyId, { observer, unsubscribe });
  return observer;
}

export function disposePlaygroundQueryObservers(): void {
  for (const entry of queryObservers.values()) {
    try {
      entry.unsubscribe();
    } catch {
      // Observer teardown is isolated from the rest of the playground.
    }
  }
  queryObservers.clear();
}

export function resetPlaygroundQueries(): void {
  disposePlaygroundQueryObservers();
  playgroundQueryClient.clear();
}

function apiUrl(baseUrl: string, path: string): string {
  return `${baseUrl.trim().replace(/\/+$/, "")}${path}`;
}

async function requestFixtureJson(
  baseUrl: string,
  path: string,
  init?: RequestInit,
): Promise<unknown> {
  const response = await fetch(apiUrl(baseUrl, path), init);
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Synthetic fixture API returned HTTP ${response.status}.`);
  }
  if (text.length === 0) {
    return null;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : { result: value };
}

export async function runSuccessfulQuery(baseUrl: string): Promise<string> {
  const observer = getOrCreateObserver("successful", {
    queryKey: ["playground", "tasks", { status: "open", apiToken: "synthetic-query-token" }],
    queryFn: async () => {
      const data = await requestFixtureJson(baseUrl, "/v1/tasks?limit=3");
      return {
        ...asRecord(data),
        password: "synthetic-query-password",
        customerEmail: "synthetic@example.invalid",
        note: "synthetic-query-secret",
      };
    },
    staleTime: 60_000,
    retry: false,
  });
  const result = await observer.refetch();
  if (result.status === "error") {
    throw new Error("Synthetic successful query unexpectedly failed.");
  }
  return "Successful query captured (active · fresh)";
}

export function runSlowQuery(baseUrl: string): string {
  const observer = getOrCreateObserver("slow", {
    queryKey: ["playground", "tasks", "slow"],
    queryFn: () => requestFixtureJson(baseUrl, "/v1/slow?ms=1500"),
    staleTime: 0,
    retry: false,
  });
  void observer.refetch().catch(() => undefined);
  return "Slow query started (fetching ~1.5 s)";
}

export async function runFailedQuery(baseUrl: string): Promise<string> {
  const observer = getOrCreateObserver("failed", {
    queryKey: ["playground", "tasks", "failed"],
    queryFn: async () => {
      await requestFixtureJson(baseUrl, "/v1/error?token=synthetic-query-query-token");
      return null;
    },
    staleTime: 0,
    retry: false,
  });
  const result = await observer.refetch().catch(() => null);
  if (result?.status === "error") {
    return "Failed query captured (error state)";
  }
  return "Failed query did not report an error state";
}

export async function runStaleQuery(baseUrl: string): Promise<string> {
  const observer = getOrCreateObserver("stale", {
    queryKey: ["playground", "profile", { token: "synthetic-query-token" }],
    queryFn: async () => {
      const data = await requestFixtureJson(baseUrl, "/v1/tasks?limit=1");
      return {
        ...asRecord(data),
        profile: {
          displayName: "Playground Developer",
          sessionSecret: "synthetic-profile-session-secret",
        },
      };
    },
    staleTime: 0,
    retry: false,
  });
  const result = await observer.refetch();
  if (result.status === "error") {
    throw new Error("Synthetic stale query failed.");
  }
  return "Stale query captured (active · stale)";
}

export async function runInactiveQuery(baseUrl: string): Promise<string> {
  await playgroundQueryClient.fetchQuery({
    queryKey: ["playground", "catalog", "inactive"],
    queryFn: () => requestFixtureJson(baseUrl, "/v1/tasks?limit=1"),
    staleTime: 60_000,
    retry: false,
  });
  return "Inactive query cached (no active observers)";
}

export interface PlaygroundMutationVariables {
  title: string;
  password: string;
  customerEmail: string;
}

export async function runSuccessfulMutation(baseUrl: string): Promise<string> {
  const observer = new MutationObserver<
    Record<string, unknown>,
    Error,
    PlaygroundMutationVariables
  >(playgroundQueryClient, {
    mutationKey: ["playground", "createTask"],
    mutationFn: async (variables: PlaygroundMutationVariables) => {
      const data = await requestFixtureJson(baseUrl, "/v1/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: variables.title,
          password: variables.password,
          customerEmail: variables.customerEmail,
          synthetic: true,
        }),
      });
      return asRecord(data);
    },
    retry: false,
  });
  await observer.mutate({
    title: "Synthetic playground mutation task",
    password: "synthetic-mutation-password",
    customerEmail: "synthetic@example.invalid",
  });
  return "Successful mutation captured (success)";
}

export async function runFailedMutation(baseUrl: string): Promise<string> {
  const observer = new MutationObserver<
    Record<string, unknown> | null,
    Error,
    PlaygroundMutationVariables
  >(playgroundQueryClient, {
    mutationKey: ["playground", "failedTask"],
    mutationFn: async (_variables) => {
      await requestFixtureJson(baseUrl, "/v1/missing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "Synthetic failing mutation",
          password: "synthetic-mutation-password",
          synthetic: true,
        }),
      });
      return null;
    },
    retry: false,
  });
  try {
    await observer.mutate({
      title: "Synthetic failing mutation",
      password: "synthetic-mutation-password",
      customerEmail: "synthetic@example.invalid",
    });
    return "Failed mutation unexpectedly succeeded";
  } catch {
    return "Failed mutation captured (error state)";
  }
}
