import { describe, expect, it } from "vitest";
import {
  createMmkvStorageExtension,
  createMmkvStorageProvider,
  type MmkvStorageLike,
} from "../src/index";

class FakeMmkv implements MmkvStorageLike {
  readonly values = new Map<string, string | number | boolean | ArrayBuffer>();
  getAllKeys(): string[] {
    return Array.from(this.values.keys());
  }
  contains(key: string): boolean {
    return this.values.has(key);
  }
  getString(key: string): string | undefined {
    const value = this.values.get(key);
    return typeof value === "string" ? value : undefined;
  }
  getNumber(key: string): number | undefined {
    const value = this.values.get(key);
    return typeof value === "number" ? value : undefined;
  }
  getBoolean(key: string): boolean | undefined {
    const value = this.values.get(key);
    return typeof value === "boolean" ? value : undefined;
  }
  getBuffer(key: string): ArrayBuffer | undefined {
    const value = this.values.get(key);
    return value instanceof ArrayBuffer ? value : undefined;
  }
  set(key: string, value: string | number | boolean | ArrayBuffer): void {
    this.values.set(key, value);
  }
  remove(key: string): void {
    this.values.delete(key);
  }
  clearAll(): void {
    this.values.clear();
  }
}

describe("@reactocrown/mmkv", () => {
  it("reads typed values lazily and preserves types on writes", async () => {
    const mmkv = new FakeMmkv();
    mmkv.set("title", "Synthetic note");
    mmkv.set("retries", 3);
    mmkv.set("dark", true);
    mmkv.set("binary", new Uint8Array([1, 2, 3, 4]).buffer);
    const provider = createMmkvStorageProvider({
      providerId: "mmkv-a",
      name: "Test MMKV",
      instance: mmkv,
    });
    expect(provider.readableTypes).toEqual(["string", "number", "boolean", "buffer"]);
    expect(provider.writableTypes).toEqual(["string", "number", "boolean"]);
    expect(await provider.listKeys()).toEqual(["title", "retries", "dark", "binary"]);
    expect(await provider.readEntry("title", { maxBytes: 1024 })).toEqual({
      type: "string",
      value: "Synthetic note",
      sizeBytes: 14,
      truncated: false,
    });
    expect(await provider.readEntry("retries", { maxBytes: 1024 })).toMatchObject({
      type: "number",
      value: 3,
    });
    expect(await provider.readEntry("dark", { maxBytes: 1024 })).toMatchObject({
      type: "boolean",
      value: true,
    });
    expect(await provider.readEntry("binary", { maxBytes: 1024 })).toEqual({
      type: "buffer",
      value: "AQIDBA==",
      sizeBytes: 4,
      truncated: false,
    });
    expect(await provider.readEntry("missing", { maxBytes: 1024 })).toBeNull();
    expect(await provider.readEntry("title", { maxBytes: 4 })).toEqual({
      type: "string",
      value: "Synt",
      sizeBytes: 14,
      truncated: true,
    });

    await provider.writeEntry?.("title", "string", "Updated");
    await provider.writeEntry?.("retries", "number", 7);
    await provider.writeEntry?.("dark", "boolean", false);
    expect(mmkv.values.get("title")).toBe("Updated");
    expect(mmkv.values.get("retries")).toBe(7);
    expect(typeof mmkv.values.get("retries")).toBe("number");
    expect(mmkv.values.get("dark")).toBe(false);
    expect(typeof mmkv.values.get("dark")).toBe("boolean");
    expect(() => provider.writeEntry?.("title", "number", "not-a-number")).toThrow(
      /can only store/,
    );
    await provider.deleteEntry?.("retries");
    expect(mmkv.values.has("retries")).toBe(false);
    await provider.clearEntries?.();
    expect(mmkv.values.size).toBe(0);
  });

  it("rejects non-MMKV instances and exposes an extension factory", () => {
    expect(() =>
      createMmkvStorageProvider({
        providerId: "bad",
        instance: {} as MmkvStorageLike,
      }),
    ).toThrow(/actual MMKV instance/);
    const mmkv = new FakeMmkv();
    const extension = createMmkvStorageExtension({
      provider: { providerId: "mmkv-ext", name: "MMKV Ext", instance: mmkv },
    });
    expect(extension.name).toBe("mmkv-storage");
    expect(extension.capabilities).toEqual(["storage"]);
    expect(extension.actions).toEqual(["storage.list", "storage.get", "storage.mutate"]);
  });
});
