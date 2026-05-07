import { describe, expect, it } from "vitest";
import { parseAttendCode } from "./validation.js";

describe("parseAttendCode", () => {
  it("accepts exactly nine digits", () => {
    expect(parseAttendCode("123456789")).toBe("123456789");
    expect(parseAttendCode(" 123456789 ")).toBe("123456789");
  });

  it("rejects non-attendance-code messages", () => {
    expect(parseAttendCode("12345678")).toBeNull();
    expect(parseAttendCode("1234567890")).toBeNull();
    expect(parseAttendCode("123456789 hello")).toBeNull();
    expect(parseAttendCode("abcdefghi")).toBeNull();
  });
});
