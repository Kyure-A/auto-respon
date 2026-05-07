import { describe, expect, it } from "vitest";
import { decryptJson, encryptJson } from "./crypto.js";

describe("session crypto", () => {
  it("round-trips JSON values", () => {
    const session = {
      cookies: [{ name: "SESSION", value: "secret", domain: "example.com", path: "/" }],
      displayName: "Example User"
    };
    const encrypted = encryptJson(session, "test-secret");
    expect(encrypted).not.toContain("SESSION");
    expect(decryptJson(encrypted, "test-secret")).toEqual(session);
  });
});
