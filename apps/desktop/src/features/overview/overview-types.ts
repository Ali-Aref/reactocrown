import type { LogRow, LogSessionSummary } from "@/features/logs/log-types";
import type { NetworkRow } from "@/features/network/network-types";

export interface OverviewLogLevels {
  trace: number;
  debug: number;
  info: number;
  warning: number;
  error: number;
}

export interface HttpStatusCounts {
  success: number;
  redirect: number;
  clientError: number;
  serverError: number;
  failed: number;
  pending: number;
  cancelled: number;
  interrupted: number;
  unknown: number;
}

export interface ActivityBucket {
  startMs: number;
  endMs: number;
  logs: number;
  logErrors: number;
  network: number;
}

export interface SessionOverview {
  session: LogSessionSummary;
  generatedAtMs: number;
  logTotal: number;
  logLevels: OverviewLogLevels;
  networkTotal: number;
  networkFailed: number;
  networkPending: number;
  networkCancelled: number;
  networkInterrupted: number;
  networkAverageDurationMs: number | null;
  networkTransferredBytes: number;
  statusCounts: HttpStatusCounts;
  recentErrors: LogRow[];
  recentFailedRequests: NetworkRow[];
  activity: ActivityBucket[];
}
