import { describe, expect, it } from "vitest";
import { create } from "zustand";
import {
  computeStateChanges,
  formatStatePath,
  isStatePathAllowed,
  isSensitivePath,
  maskSensitivePaths,
  parseStatePath,
  pathMatchesPattern,
  readValueAtSegments,
  setRawValueAtSegments,
} from "../src/index";

describe("@reactocrown/zustand path utilities", () => {
  it("round-trips escaped path segments and rejects invalid paths", () => {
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
    expect(formatStatePath(["a", "bad\nkey"])).toBeNull();
  });

  it("matches exact and single-segment wildcard allowlists", () => {
    expect(isStatePathAllowed("profile.displayName", ["profile.displayName"])).toBe(true);
    expect(isStatePathAllowed("items.0.quantity", ["items.*.quantity"])).toBe(true);
    expect(isStatePathAllowed("items.0.quantity", ["items.1.quantity"])).toBe(false);
    expect(isStatePathAllowed("items.10.quantity", ["items.*.quantity"])).toBe(true);
    expect(isStatePathAllowed("items.0.quantity.extra", ["items.*.quantity"])).toBe(false);
    expect(isStatePathAllowed("", ["*"])).toBe(false);
    expect(pathMatchesPattern(["a", "b"], ["a", "*"])).toBe(true);
    expect(isSensitivePath("auth.token", ["auth.*"])).toBe(true);
  });

  it("masks values at sensitive paths without mutating the input", () => {
    const input = {
      apiToken: "raw-token",
      nested: { secret: "nested-secret", visible: "ok" },
      items: [{ password: "first" }, { password: "second" }],
    };
    const masked = maskSensitivePaths(input, [
      ["apiToken"],
      ["nested", "*"],
      ["items", "*", "password"],
    ]);
    expect(masked).toEqual({
      apiToken: "[redacted]",
      nested: { secret: "[redacted]", visible: "[redacted]" },
      items: [{ password: "[redacted]" }, { password: "[redacted]" }],
    });
    expect(input.apiToken).toBe("raw-token");
    expect(input.nested.secret).toBe("nested-secret");
  });

  it("computes bounded nested set/delete/add diffs", () => {
    const previous = {
      step: "cart",
      items: [{ quantity: 1, sku: "a" }],
      coupon: "DEMO",
      flags: { old: true },
    };
    const next = {
      step: "payment",
      items: [{ quantity: 2, sku: "a" }],
      flags: { old: true, fresh: false },
    };
    const changes = computeStateChanges(previous, next);
    expect(changes).toEqual(
      expect.arrayContaining([
        { path: "step", kind: "set", previous: "cart", value: "payment" },
        {
          path: "items.0.quantity",
          kind: "set",
          previous: 1,
          value: 2,
        },
        { path: "coupon", kind: "delete", previous: "DEMO" },
        { path: "flags.fresh", kind: "set", value: false },
      ]),
    );
    expect(changes).toHaveLength(4);
    expect(computeStateChanges(previous, previous)).toEqual([]);
  });

  it("returns null when a diff exceeds bounds or changes root shape", () => {
    const previous = { a: 1, b: 2, c: 3 };
    const next = { a: 10, b: 20, c: 30 };
    expect(computeStateChanges(previous, next, { maxChanges: 2 })).toBeNull();
    expect(computeStateChanges(previous, "root-scalar")).toBeNull();
    expect(computeStateChanges({ items: [1, 2] }, { items: [1, 2, 3] })).toEqual([
      { path: "items", kind: "set", previous: [1, 2], value: [1, 2, 3] },
    ]);
  });

  it("reads and immutably updates raw store state preserving sibling functions", () => {
    const action = () => "kept";
    const rawState = {
      profile: { displayName: "Old", nested: { theme: "dark" } },
      action,
    };
    expect(readValueAtSegments(rawState, ["profile", "displayName"])).toEqual({
      found: true,
      value: "Old",
    });
    expect(readValueAtSegments(rawState, ["profile", "missing"]).found).toBe(false);
    expect(readValueAtSegments(rawState, ["profile", "displayName", "deep"]).found).toBe(false);

    const updated = setRawValueAtSegments(
      rawState,
      ["profile", "displayName"],
      "New",
    ) as typeof rawState;
    expect(updated).not.toBe(rawState);
    expect(updated.profile).not.toBe(rawState.profile);
    expect(updated.profile.displayName).toBe("New");
    expect(updated.profile.nested).toBe(rawState.profile.nested);
    expect(updated.action).toBe(action);
    expect(rawState.profile.displayName).toBe("Old");
    expect(setRawValueAtSegments(rawState, ["profile", "missing"], "x")).toBeNull();
    expect(setRawValueAtSegments(rawState, ["profile", "displayName", "x"], "x")).toBeNull();
    expect(setRawValueAtSegments({ list: [1, 2] }, ["list", "0"], 9)).toEqual({
      list: [9, 2],
    });
  });

  it("works with a real zustand create() store", () => {
    const useStore = create<{ count: number; nested: { name: string }; inc: () => void }>()(
      (set) => ({
        count: 0,
        nested: { name: "demo" },
        inc: () => set((state) => ({ count: state.count + 1 })),
      }),
    );
    const state = useStore.getState();
    expect(state.nested.name).toBe("demo");
    expect(readValueAtSegments(state, ["count"]).value).toBe(0);
  });
});
