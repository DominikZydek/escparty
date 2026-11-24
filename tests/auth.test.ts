import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeRoomCode,
  signHostToken,
  verifyHostToken,
} from "../lib/auth-crypto.ts";

describe("auth-crypto", () => {
  it("normalizes room codes by trimming and uppercasing", () => {
    assert.equal(normalizeRoomCode(" ab12 "), "AB12");
    assert.equal(normalizeRoomCode("xy9z"), "XY9Z");
    assert.equal(normalizeRoomCode("ABCD"), "ABCD");
  });

  it("signs and verifies valid host tokens regardless of room code case", () => {
    const token = signHostToken("ab12", "123456");
    assert.equal(verifyHostToken(token, "AB12", "123456"), true);
    assert.equal(verifyHostToken(token, " ab12 ", "123456"), true);
  });

  it("rejects raw room code, wrong PIN, wrong room code, or tampered tokens", () => {
    const token = signHostToken("AB12", "123456");

    // Plain room code cookie (legacy insecure format) MUST be rejected
    assert.equal(verifyHostToken("AB12", "AB12", "123456"), false);
    assert.equal(verifyHostToken(undefined, "AB12", "123456"), false);
    assert.equal(verifyHostToken("", "AB12", "123456"), false);

    // Wrong PIN or room
    assert.equal(verifyHostToken(token, "AB12", "654321"), false);
    assert.equal(verifyHostToken(token, "ZZZZ", "123456"), false);

    // Tampered signature
    const tampered = token.slice(0, -1) + (token.endsWith("a") ? "b" : "a");
    assert.equal(verifyHostToken(tampered, "AB12", "123456"), false);
  });
});
