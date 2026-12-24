import type { BadgeTone } from "@/components/ui/badge";
import {
  queryStateKind,
  type QueryFetchStatus,
  type QueryMutationStatus,
  type QueryStatus,
  type QuerySummary,
} from "@/features/queries/query-types";

export interface BadgeMeta {
  label: string;
  tone: BadgeTone;
}

export function queryStateBadge(
  query: Pick<
    QuerySummary,
    "status" | "fetchStatus" | "stale" | "invalidated" | "active" | "hasError"
  >,
): BadgeMeta {
  switch (queryStateKind(query)) {
    case "error":
      return { label: "Error", tone: "error" };
    case "paused":
      return { label: "Paused", tone: "warning" };
    case "fetching":
      return { label: "Fetching", tone: "info" };
    case "inactive":
      return { label: "Inactive", tone: "neutral" };
    case "stale":
      return { label: "Stale", tone: "warning" };
    case "fresh":
      return { label: "Fresh", tone: "success" };
    default:
      return { label: "Pending", tone: "neutral" };
  }
}

export function queryStatusBadge(status: QueryStatus): BadgeMeta {
  switch (status) {
    case "success":
      return { label: "success", tone: "success" };
    case "error":
      return { label: "error", tone: "error" };
    default:
      return { label: "pending", tone: "neutral" };
  }
}

export function queryFetchBadge(status: QueryFetchStatus): BadgeMeta {
  switch (status) {
    case "fetching":
      return { label: "fetching", tone: "info" };
    case "paused":
      return { label: "paused", tone: "warning" };
    default:
      return { label: "idle", tone: "neutral" };
  }
}

export function mutationStatusBadge(status: QueryMutationStatus): BadgeMeta {
  switch (status) {
    case "success":
      return { label: "success", tone: "success" };
    case "error":
      return { label: "error", tone: "error" };
    case "pending":
      return { label: "pending", tone: "info" };
    default:
      return { label: "idle", tone: "neutral" };
  }
}

export function formatQueryMillis(value: number | undefined): string {
  if (value === undefined) {
    return "Not reported";
  }
  return `${value.toLocaleString()} ms`;
}
