import { describe, it, expect, beforeAll } from "vitest";
import { mintGuestPassToken, verifyGuestPassToken } from "@/app/lib/guestPass";

beforeAll(() => {
  process.env.GUEST_PASS_SECRET = "test-secret-at-least-16-chars";
});

const payload = {
  userId: "user-123",
  tier: "2D",
  expiresAt: Math.floor(Date.now() / 1000) + 7 * 86400,
  stripeSessionId: "cs_test_123",
};

describe("guest pass cookie", () => {
  it("round-trips a signed payload", () => {
    const token = mintGuestPassToken(payload);
    expect(token).toBeTruthy();
    expect(verifyGuestPassToken(token)).toEqual(payload);
  });
  it("rejects tampered payload", () => {
    const token = mintGuestPassToken(payload)!;
    const [body, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ ...payload, userId: "victim" })).toString("base64url");
    expect(verifyGuestPassToken(`${forged}.${sig}`)).toBeNull();
    expect(verifyGuestPassToken(`${body}.invalid`)).toBeNull();
  });
  it("rejects expired pass", () => {
    const token = mintGuestPassToken({ ...payload, expiresAt: Math.floor(Date.now() / 1000) - 10 });
    expect(verifyGuestPassToken(token)).toBeNull();
  });
  it("rejects garbage", () => {
    expect(verifyGuestPassToken(null)).toBeNull();
    expect(verifyGuestPassToken("")).toBeNull();
    expect(verifyGuestPassToken("abc")).toBeNull();
  });
});
