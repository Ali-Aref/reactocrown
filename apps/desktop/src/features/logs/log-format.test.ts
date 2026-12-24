import { describe, expect, it } from "vitest";
import { DEMO_LOGS } from "@/features/demo/demo-data";
import {
  demoEntryToDetail,
  demoEntryToListItem,
  demoFacets,
  formatFullTimestampMs,
  formatTimestampMs,
  groupAdjacentLogs,
  rowToListItem,
} from "@/features/logs/log-format";
import type { LogListItem, LogRow } from "@/features/logs/log-types";

function listItem(id: number, overrides: Partial<LogListItem> = {}): LogListItem {
  return {
    eventId: `evt-${id}`,
    rowId: id,
    sessionId: "sess",
    timestampMs: 1_700_000_000_000 + id * 1000,
    receivedAtMs: 1_700_000_000_050 + id * 1000,
    level: "info",
    source: "test",
    message: `message ${id}`,
    messagePreview: `message ${id}`,
    previewTruncated: false,
    repeatKey: `repeat-${id}`,
    argsPresent: false,
    stackPresent: false,
    messageTruncated: false,
    argsTruncated: false,
    stackTruncated: false,
    seqLabel: `Seq #${id}`,
    ...overrides,
  };
}

describe("log formatting and grouping", () => {
  it("groups only adjacent rows with the same repeat key and keeps the latest representative", () => {
    const rows = [
      listItem(1, { repeatKey: "a" }),
      listItem(2, { repeatKey: "a" }),
      listItem(3, { repeatKey: "b" }),
      listItem(4, { repeatKey: "a" }),
      listItem(5, { repeatKey: "a" }),
      listItem(6, { repeatKey: "a" }),
    ];
    const groups = groupAdjacentLogs(rows);
    expect(groups.map((group) => group.count)).toEqual([2, 1, 3]);
    expect(groups[0]?.row.eventId).toBe("evt-2");
    expect(groups[0]?.firstTimestampMs).toBe(rows[0]?.timestampMs);
    expect(groups[2]?.row.eventId).toBe("evt-6");
  });

  it("formats clock, date-time, elapsed and full timestamps deterministically", () => {
    const base = Date.UTC(2026, 11, 18, 9, 41, 12, 482);
    expect(formatTimestampMs(0, "clock")).toBe("—");
    expect(formatTimestampMs(base, "clock")).toMatch(/^\d{2}:\d{2}:\d{2}\.482$/);
    expect(formatTimestampMs(base, "datetime")).toMatch(/^2026-12-\d{2} \d{2}:\d{2}:\d{2}\.482$/);
    expect(formatTimestampMs(base + 1500, "elapsed", base)).toBe("+1.500s");
    expect(formatTimestampMs(base - 250, "elapsed", base)).toBe("-0.250s");
    expect(formatFullTimestampMs(base)).toMatch(/\+|-\d{2}:\d{2}$/);
  });

  it("normalizes stored rows and clearly labeled demo fixture rows", () => {
    const row: LogRow = {
      id: 42,
      eventId: "evt-42",
      sessionId: "sess-1",
      timestampMs: 1_700_000_000_000,
      receivedAtMs: 1_700_000_000_020,
      level: "warning",
      source: "api/client",
      messagePreview: "preview",
      previewTruncated: true,
      repeatKey: "abc",
      argsPresent: true,
      stackPresent: false,
      messageTruncated: false,
      argsTruncated: true,
      stackTruncated: false,
    };
    const item = rowToListItem(row);
    expect(item.seqLabel).toBe("Seq #42");
    expect(item.messagePreview).toBe("preview");
    expect(item.previewTruncated).toBe(true);
    expect(item.argsPresent).toBe(true);

    const demo = demoEntryToListItem(DEMO_LOGS[7]!, 7);
    expect(demo.sessionId).toBe("demo-fixture");
    expect(demo.message).toBe("POST /v1/orders/preview failed with 500");
    expect(demo.stackPresent).toBe(true);
    const detail = demoEntryToDetail(DEMO_LOGS[7]!);
    expect(detail.message).toContain("POST /v1/orders/preview");
    expect(detail.stack).toContain("Demo order preview rejected");
    expect(detail.args).toMatchObject({ status: 500 });

    const facets = demoFacets(DEMO_LOGS);
    expect(facets.total).toBe(DEMO_LOGS.length);
    expect(facets.byLevel.error).toBe(2);
    expect(facets.byLevel.warning).toBe(2);
    expect(facets.sources).toContain("api/client");
  });
});
