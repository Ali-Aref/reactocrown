import { describe, expect, it } from "vitest";
import { formatBytes, formatDuration, formatFullTimestamp } from "@/lib/format";

describe("formatting helpers", () => {
  it("formats byte sizes for empty, small, kilobyte and megabyte ranges", () => {
    expect(formatBytes(null)).toBe("—");
    expect(formatBytes(Number.NaN)).toBe("—");
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(540)).toBe("540 B");
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(30_380)).toBe("29.7 KB");
    expect(formatBytes(1024 * 1024)).toBe("1.00 MB");
  });

  it("formats request durations in milliseconds and seconds", () => {
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(41)).toBe("41 ms");
    expect(formatDuration(1000)).toBe("1.00 s");
    expect(formatDuration(2010)).toBe("2.01 s");
  });

  it("formats full timestamps with millisecond precision", () => {
    const iso = "2026-12-18T09:41:13.102Z";
    const formatted = formatFullTimestamp(iso);
    expect(formatted).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}$/);
    expect(formatFullTimestamp("not-a-date")).toBe("not-a-date");
  });
});
