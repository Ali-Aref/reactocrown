import { describe, expect, it } from "vitest";
import {
  collectSearchVisiblePaths,
  formatStatePath,
  isStatePathAllowed,
  latestChangeForPath,
  parseStateEditInput,
  parseStatePath,
  readStateValueAtPath,
  recentChangedPaths,
  stateEditAllowedForValue,
  stateValueType,
} from "@/features/state/state-path";
import type { StateChangeRecord } from "@/features/state/state-types";

describe("state path utilities", () => {
  it("mirrors the SDK escaped dot-path format", () => {
    const segments = ["profile", "display.name", "star*key", "back\\slash"];
    const path = formatStatePath(segments);
    expect(path).toBe("profile.display\\.name.star\\*key.back\\\\slash");
    expect(parseStatePath(path!)).toEqual(segments);
    expect(parseStatePath("")).toEqual([]);
    expect(parseStatePath("a..b")).toBeNull();
    expect(parseStatePath(".a")).toBeNull();
    expect(parseStatePath("a.")).toBeNull();
    expect(parseStatePath("a\\")).toBeNull();
    expect(formatStatePath(["a", ""])).toBeNull();
  });

  it("checks allowlist wildcards and path values", () => {
    expect(isStatePathAllowed("profile.displayName", ["profile.displayName"])).toBe(true);
    expect(isStatePathAllowed("items.0.quantity", ["items.*.quantity"])).toBe(true);
    expect(isStatePathAllowed("items.0.quantity", ["items.1.quantity"])).toBe(false);
    expect(isStatePathAllowed("", ["*"])).toBe(false);
    const root = { profile: { displayName: "Demo" }, items: [1, 2] };
    expect(readStateValueAtPath(root, "profile.displayName")).toEqual({
      found: true,
      value: "Demo",
    });
    expect(readStateValueAtPath(root, "items.1")).toEqual({ found: true, value: 2 });
    expect(readStateValueAtPath(root, "profile.missing").found).toBe(false);
    expect(readStateValueAtPath(root, "items.9").found).toBe(false);
    expect(readStateValueAtPath(root, "profile.displayName.deep").found).toBe(false);
  });

  it("parses scalar edits strictly by type", () => {
    expect(parseStateEditInput("old", "new")).toEqual({ ok: true, value: "new" });
    expect(parseStateEditInput("old", "x".repeat(1025)).ok).toBe(false);
    expect(parseStateEditInput(1, "42.5")).toEqual({ ok: true, value: 42.5 });
    expect(parseStateEditInput(1, "").ok).toBe(false);
    expect(parseStateEditInput(1, "not-a-number").ok).toBe(false);
    expect(parseStateEditInput(1, "Infinity").ok).toBe(false);
    expect(parseStateEditInput(true, "false")).toEqual({ ok: true, value: false });
    expect(parseStateEditInput(true, "yes").ok).toBe(false);
    expect(parseStateEditInput(null, "new").ok).toBe(false);
    expect(parseStateEditInput({ a: 1 }, "new").ok).toBe(false);
    expect(stateEditAllowedForValue("text")).toBe(true);
    expect(stateEditAllowedForValue(0)).toBe(true);
    expect(stateEditAllowedForValue(false)).toBe(true);
    expect(stateEditAllowedForValue(null)).toBe(false);
    expect(stateEditAllowedForValue({})).toBe(false);
  });

  it("computes search visibility, recent changed paths and latest captured diffs", () => {
    const snapshot = {
      profile: { displayName: "Demo", nested: { theme: "dark" } },
      checkout: { step: "cart" },
    };
    const visible = collectSearchVisiblePaths(snapshot, "theme");
    expect(visible?.has("profile.nested.theme")).toBe(true);
    expect(visible?.has("profile.nested")).toBe(true);
    expect(visible?.has("checkout.step")).toBe(false);
    expect(collectSearchVisiblePaths(snapshot, "   ")).toBeNull();

    const changes: StateChangeRecord[] = [
      {
        revision: 2,
        path: "profile.displayName",
        kind: "set",
        previous: "Old",
        current: "Demo",
        timestampMs: 1000,
        receivedAtMs: 1005,
      },
      {
        revision: 2,
        path: "checkout.coupon",
        kind: "delete",
        previous: "DEMO",
        timestampMs: 1010,
        receivedAtMs: 1015,
      },
    ];
    expect(recentChangedPaths(changes)).toEqual(
      new Set(["profile.displayName", "checkout.coupon"]),
    );
    expect(latestChangeForPath(changes, "checkout.coupon")?.previous).toBe("DEMO");
    expect(latestChangeForPath(changes, "missing")).toBeNull();
    expect(stateValueType(null)).toBe("null");
    expect(stateValueType([])).toBe("array");
    expect(stateValueType("x")).toBe("string");
  });
});
