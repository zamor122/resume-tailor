import { describe, it, expect } from "vitest";
import { extractIPAddress } from "@/app/utils/clientIp";

// Minimal structural stand-in for NextRequest (the helper only reads headers).
const req = (headers: Record<string, string>) => ({
  headers: { get: (n: string) => headers[n.toLowerCase()] ?? null },
});

describe("extractIPAddress — trust order", () => {
  it("ignores cf-connecting-ip without a matching origin secret (ART-062: spoofable direct-to-origin)", () => {
    delete process.env.CLOUDFLARE_ORIGIN_SECRET;
    expect(
      extractIPAddress(req({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "1.2.3.4" }))
    ).toBe("unknown");
    expect(
      extractIPAddress(
        req({
          "cf-connecting-ip": "203.0.113.7",
          "x-vercel-forwarded-for": "198.51.100.5",
        })
      )
    ).toBe("198.51.100.5");
  });

  it("trusts cf-connecting-ip only when CLOUDFLARE_ORIGIN_SECRET matches", () => {
    process.env.CLOUDFLARE_ORIGIN_SECRET = "origin-secret-value";
    try {
      expect(
        extractIPAddress(
          req({
            "cf-connecting-ip": "203.0.113.7",
            "x-cf-origin-secret": "origin-secret-value",
            "x-vercel-forwarded-for": "198.51.100.5",
          })
        )
      ).toBe("203.0.113.7");
      expect(
        extractIPAddress(
          req({
            "cf-connecting-ip": "203.0.113.7",
            "x-cf-origin-secret": "wrong",
            "x-vercel-forwarded-for": "198.51.100.5",
          })
        )
      ).toBe("198.51.100.5");
    } finally {
      delete process.env.CLOUDFLARE_ORIGIN_SECRET;
    }
  });

  it("prefers x-real-ip over x-forwarded-for", () => {
    expect(
      extractIPAddress(req({ "x-real-ip": "198.51.100.5", "x-forwarded-for": "1.2.3.4" }))
    ).toBe("198.51.100.5");
  });

  it("ignores spoofed x-forwarded-for headers completely (ART-062)", () => {
    expect(extractIPAddress(req({ "x-forwarded-for": "1.2.3.4, 198.51.100.9" }))).toBe(
      "unknown"
    );
    expect(extractIPAddress(req({ "x-forwarded-for": "203.0.113.77" }))).toBe(
      "unknown"
    );
  });

  it("returns 'unknown' when no IP header is present", () => {
    expect(extractIPAddress(req({}))).toBe("unknown");
  });
});
