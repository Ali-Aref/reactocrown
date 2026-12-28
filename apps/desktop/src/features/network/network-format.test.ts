import { describe, expect, it } from "vitest";
import { buildCurl } from "@/features/network/network-format";
import type { NetworkDetail } from "@/features/network/network-types";

function detail(requestHeaders: Record<string, string>): NetworkDetail {
  return {
    id: 1,
    sessionId: "sess",
    requestId: "req",
    transport: "fetch",
    method: "POST",
    url: "https://api.example.test/v1/orders?token=live-query-token",
    state: "success",
    statusCode: 200,
    statusText: "OK",
    durationMs: 25,
    startedAtMs: 1_700_000_000_000,
    completedAtMs: 1_700_000_000_025,
    requestSizeBytes: 42,
    responseSizeBytes: 80,
    errorMessage: null,
    hasRequestBody: false,
    hasResponseBody: false,
    requestBodyTruncated: false,
    responseBodyTruncated: false,
    requestBodyOmitted: null,
    responseBodyOmitted: null,
    hasTiming: false,
    requestHeaders,
    responseHeaders: null,
    requestBody: null,
    responseBody: null,
    timing: null,
  };
}

describe("buildCurl", () => {
  it("includes captured authentication and cookie headers", () => {
    const curl = buildCurl(
      detail({
        Authorization: "Bearer live-token",
        Cookie: "session=live-cookie",
        "X-Api-Key": "live-api-key",
        Accept: "application/json",
      }),
    );

    expect(curl).toContain("-H 'Authorization: Bearer live-token'");
    expect(curl).toContain("-H 'Cookie: session=live-cookie'");
    expect(curl).toContain("-H 'X-Api-Key: live-api-key'");
    expect(curl).toContain("-H 'Accept: application/json'");
    expect(curl).toContain("?token=live-query-token");
  });

  it("includes every captured request header without filtering", () => {
    const curl = buildCurl(
      detail({
        authorization: "Bearer synthetic-token",
        cookie: "session=synthetic-cookie",
        accept: "application/json",
      }),
    );

    expect(curl).toContain("-H 'authorization: Bearer synthetic-token'");
    expect(curl).toContain("-H 'cookie: session=synthetic-cookie'");
    expect(curl).toContain("-H 'accept: application/json'");
  });
});
