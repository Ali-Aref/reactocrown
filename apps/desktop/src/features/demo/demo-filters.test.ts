import { describe, expect, it } from "vitest";
import { DEMO_LOGS, DEMO_REQUESTS, DEMO_SESSION } from "@/features/demo/demo-data";
import {
  countDemoLogsByLevel,
  filterDemoLogs,
  filterDemoRequests,
  getDemoLogSources,
  getDemoNetworkSummary,
} from "@/features/demo/demo-filters";

describe("demo fixtures", () => {
  it("is explicitly fictional and decoupled from live capture", () => {
    expect(DEMO_SESSION.fixture).toBe(true);
    expect(DEMO_SESSION.connectionLabel).toBe("Not connected");
    expect(DEMO_LOGS).toHaveLength(14);
    expect(DEMO_REQUESTS).toHaveLength(10);
    expect(DEMO_LOGS.every((entry) => entry.id.startsWith("demo-log-"))).toBe(true);
    expect(DEMO_REQUESTS.every((request) => request.url.includes("demo.invalid"))).toBe(true);
    expect(JSON.stringify({ DEMO_LOGS, DEMO_REQUESTS })).not.toMatch(/reactotron/i);
  });

  it("covers every log level and request state", () => {
    const counts = countDemoLogsByLevel(DEMO_LOGS);
    expect(counts).toEqual({ error: 2, warning: 2, info: 5, debug: 3, trace: 2 });
    const states = new Set(DEMO_REQUESTS.map((request) => request.state));
    expect(states).toEqual(new Set(["success", "pending", "failed", "cancelled"]));
    expect(new Set(DEMO_REQUESTS.map((request) => request.method))).toEqual(
      new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]),
    );
  });

  it("derives request summary totals from fixtures", () => {
    expect(getDemoNetworkSummary(DEMO_REQUESTS)).toEqual({
      total: 10,
      failed: 3,
      pending: 1,
      averageDurationMs: 183,
      transferredBytes: 30_380,
    });
    expect(getDemoNetworkSummary([])).toEqual({
      total: 0,
      failed: 0,
      pending: 0,
      averageDurationMs: null,
      transferredBytes: 0,
    });
  });

  it("lists log sources in stable sorted order", () => {
    const sources = getDemoLogSources(DEMO_LOGS);
    expect(sources).toEqual([...sources].sort((a, b) => a.localeCompare(b)));
    expect(sources).toContain("api/client");
    expect(sources).toContain("boundary/DemoErrorBoundary");
  });

  it("filters logs by search, level and source", () => {
    expect(filterDemoLogs(DEMO_LOGS, { search: "", level: "all", source: "all" })).toHaveLength(14);
    expect(
      filterDemoLogs(DEMO_LOGS, { search: "between 1 and 9", level: "all", source: "all" }),
    ).toHaveLength(1);
    expect(filterDemoLogs(DEMO_LOGS, { search: "", level: "error", source: "all" })).toHaveLength(
      2,
    );
    expect(
      filterDemoLogs(DEMO_LOGS, { search: "", level: "all", source: "api/client" }),
    ).toHaveLength(3);
    expect(
      filterDemoLogs(DEMO_LOGS, {
        search: "fixture",
        level: "warning",
        source: "sync/queue",
      }),
    ).toHaveLength(1);
    expect(
      filterDemoLogs(DEMO_LOGS, { search: "no-such-log", level: "all", source: "all" }),
    ).toHaveLength(0);
  });

  it("filters requests by URL search, method, status group and type", () => {
    expect(
      filterDemoRequests(DEMO_REQUESTS, {
        search: "",
        method: "all",
        statusGroup: "all",
        type: "all",
      }),
    ).toHaveLength(10);
    expect(
      filterDemoRequests(DEMO_REQUESTS, {
        search: "catalog",
        method: "all",
        statusGroup: "all",
        type: "all",
      }),
    ).toHaveLength(1);
    expect(
      filterDemoRequests(DEMO_REQUESTS, {
        search: "",
        method: "POST",
        statusGroup: "all",
        type: "all",
      }).map((request) => request.id),
    ).toEqual(["demo-req-003", "demo-req-006"]);
    expect(
      filterDemoRequests(DEMO_REQUESTS, {
        search: "",
        method: "all",
        statusGroup: "failed",
        type: "all",
      }).map((request) => request.id),
    ).toEqual(["demo-req-005", "demo-req-006", "demo-req-009"]);
    expect(
      filterDemoRequests(DEMO_REQUESTS, {
        search: "",
        method: "all",
        statusGroup: "4xx",
        type: "all",
      }).map((request) => request.id),
    ).toEqual(["demo-req-005"]);
    expect(
      filterDemoRequests(DEMO_REQUESTS, {
        search: "",
        method: "all",
        statusGroup: "pending",
        type: "all",
      }).map((request) => request.id),
    ).toEqual(["demo-req-010"]);
    expect(
      filterDemoRequests(DEMO_REQUESTS, {
        search: "",
        method: "all",
        statusGroup: "all",
        type: "xhr",
      }).map((request) => request.id),
    ).toEqual(["demo-req-007"]);
  });
});
