import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  MAX_FRAME_BYTES,
  ProtocolValidationError,
  parseClientMessage,
  parseServerMessage,
  serializeClientMessage,
} from "../src/index";

const fixturesRoot = fileURLToPath(new URL("../../../schemas/fixtures", import.meta.url));

function fixtureFiles(kind: "client" | "server", validity: "valid" | "invalid"): string[] {
  const directory = join(fixturesRoot, kind, validity);
  return readdirSync(directory)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => join(directory, name));
}

describe("@reactocrown/protocol shared fixtures", () => {
  it("parses every valid client fixture and round-trips it", () => {
    const files = fixtureFiles("client", "valid");
    expect(files.length).toBeGreaterThanOrEqual(5);
    for (const file of files) {
      const raw = readFileSync(file, "utf8");
      const message = parseClientMessage(raw);
      const serialized = serializeClientMessage(message);
      expect(parseClientMessage(serialized)).toEqual(message);
    }
  });

  it("rejects every invalid client fixture", () => {
    const files = fixtureFiles("client", "invalid");
    expect(files.length).toBeGreaterThanOrEqual(10);
    for (const file of files) {
      expect(() => parseClientMessage(readFileSync(file, "utf8")), file).toThrow(
        ProtocolValidationError,
      );
    }
  });

  it("parses every valid server fixture and round-trips it", () => {
    const files = fixtureFiles("server", "valid");
    expect(files.length).toBeGreaterThanOrEqual(6);
    for (const file of files) {
      const message = parseServerMessage(readFileSync(file, "utf8"));
      expect(parseServerMessage(JSON.stringify(message))).toEqual(message);
    }
  });

  it("rejects every invalid server fixture", () => {
    const files = fixtureFiles("server", "invalid");
    expect(files.length).toBeGreaterThanOrEqual(8);
    for (const file of files) {
      expect(() => parseServerMessage(readFileSync(file, "utf8")), file).toThrow(
        ProtocolValidationError,
      );
    }
  });

  it("uses the documented error codes", () => {
    const versionMismatch =
      '{"v":1,"type":"control.hello","id":"h1","timestamp":1,"payload":{"protocolVersion":2,"client":{"name":"a","version":"1"},"capabilities":[],"pairingToken":"t"}}';
    try {
      parseClientMessage(versionMismatch);
      throw new Error("expected protocol error");
    } catch (error) {
      expect(error).toBeInstanceOf(ProtocolValidationError);
      expect((error as ProtocolValidationError).code).toBe("unsupported_protocol");
    }

    const oversized = `${'{"v":1,"type":"control.ping","id":"p1","timestamp":1,"payload":{"nonce":"'}${"a".repeat(MAX_FRAME_BYTES)}"}}`;
    try {
      parseClientMessage(oversized);
      throw new Error("expected frame size error");
    } catch (error) {
      expect((error as ProtocolValidationError).code).toBe("frame_too_large");
    }
  });
});
