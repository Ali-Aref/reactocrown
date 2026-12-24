import { describe, expect, it } from "vitest";
import {
  createAsyncStorageExtension,
  createAsyncStorageProvider,
  type AsyncStorageLike,
} from "../src/index";

class FakeAsyncStorage implements AsyncStorageLike {
  readonly values = new Map<string, string>();
  async getAllKeys(): Promise<readonly string[]> {
    return Array.from(this.values.keys());
  }
  async getItem(key: string): Promise<string | null> {
    return this.values.get(key) ?? null;
  }
  async setItem(key: string, value: string): Promise<void> {
    this.values.set(key, value);
  }
  async removeItem(key: string): Promise<void> {
    this.values.delete(key);
  }
  async clear(): Promise<void> {
    this.values.clear();
  }
}

describe("@reactocrown/async-storage", () => {
  it("lists string keys and reads/writes/removes/clears with bounds", async () => {
    const storage = new FakeAsyncStorage();
    storage.values.set("profile", JSON.stringify({ name: "Synthetic", synthetic: true }));
    storage.values.set("long", "a".repeat(2048));
    const provider = createAsyncStorageProvider({
      providerId: "async-a",
      name: "Test AsyncStorage",
      storage,
    });
    expect(provider.readableTypes).toEqual(["string"]);
    expect(provider.writableTypes).toEqual(["string"]);
    expect(await provider.listKeys()).toEqual(["profile", "long"]);
    expect(await provider.readEntry("profile", { maxBytes: 1024 })).toMatchObject({
      type: "string",
      value: JSON.stringify({ name: "Synthetic", synthetic: true }),
      truncated: false,
    });
    const bounded = await provider.readEntry("long", { maxBytes: 10 });
    expect(bounded).toMatchObject({
      type: "string",
      value: "aaaaaaaaaa",
      sizeBytes: 2048,
      truncated: true,
    });
    expect(await provider.readEntry("missing", { maxBytes: 1024 })).toBeNull();

    await provider.writeEntry?.("profile", "string", "updated");
    expect(storage.values.get("profile")).toBe("updated");
    await expect(provider.writeEntry?.("profile", "number", 2)).rejects.toThrow(
      /only store string/,
    );
    await provider.deleteEntry?.("profile");
    expect(storage.values.has("profile")).toBe(false);
    await provider.clearEntries?.();
    expect(storage.values.size).toBe(0);
  });

  it("rejects invalid storage objects and exposes an extension factory", () => {
    expect(() =>
      createAsyncStorageProvider({
        providerId: "bad",
        storage: {} as AsyncStorageLike,
      }),
    ).toThrow(/actual AsyncStorage/);
    const extension = createAsyncStorageExtension({
      provider: {
        providerId: "async-ext",
        name: "Async Ext",
        storage: new FakeAsyncStorage(),
      },
    });
    expect(extension.name).toBe("async-storage");
    expect(extension.capabilities).toEqual(["storage"]);
    expect(extension.actions).toEqual(["storage.list", "storage.get", "storage.mutate"]);
  });
});
