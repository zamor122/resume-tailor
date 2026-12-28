/**
 * ART-035/062: guest = 1 lifetime preview per hashed platform IP.
 * Real clientIp + real IP hashing; only Supabase storage is mocked.
 * Spoofed cf-connecting-ip / x-forwarded-for must not change the bucket.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { NextRequest } from "next/server";

const mockSingle = vi.fn();
const mockUpsert = vi.fn();

vi.mock("@/app/lib/supabase/server", () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({ eq: () => ({ single: mockSingle }) }),
      upsert: mockUpsert,
    }),
  },
}));

import {
  checkAnonymousTailorAllowed,
  recordAnonymousTailorUsage,
} from "@/app/utils/anonymousTailorAllowance";

const reqWith = (headers: Record<string, string>) =>
  ({
    headers: { get: (n: string) => headers[n.toLowerCase()] ?? null },
  }) as unknown as NextRequest;

const savedSecret = process.env.CLOUDFLARE_ORIGIN_SECRET;

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.CLOUDFLARE_ORIGIN_SECRET;
  mockSingle.mockResolvedValue({
    data: null,
    error: { code: "PGRST116", message: "no rows" },
  });
  mockUpsert.mockResolvedValue({ error: null });
});

afterEach(() => {
  if (savedSecret === undefined) delete process.env.CLOUDFLARE_ORIGIN_SECRET;
  else process.env.CLOUDFLARE_ORIGIN_SECRET = savedSecret;
});

describe("ART-035/062: anonymous preview allowance keyed by hashed platform IP", () => {
  it("first preview allowed; once recorded, same IP blocked permanently", async () => {
    const req = reqWith({ "x-vercel-forwarded-for": "203.0.113.71" });
    const first = await checkAnonymousTailorAllowed(req);
    expect(first.allowed).toBe(true);
    expect(first.hashedIP).not.toContain("203.0.113.71");

    await recordAnonymousTailorUsage(first.hashedIP);
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ hashed_ip: first.hashedIP }),
      expect.anything()
    );

    mockSingle.mockResolvedValue({
      data: { last_used_at: new Date().toISOString() },
      error: null,
    });
    const second = await checkAnonymousTailorAllowed(req);
    expect(second.allowed).toBe(false);
    expect(second.hashedIP).toBe(first.hashedIP);
  });

  it("spoofed cf-connecting-ip / x-forwarded-for do not reset the bucket", async () => {
    const base = await checkAnonymousTailorAllowed(
      reqWith({ "x-vercel-forwarded-for": "203.0.113.72" })
    );
    const spoofed = await checkAnonymousTailorAllowed(
      reqWith({
        "x-vercel-forwarded-for": "203.0.113.72",
        "cf-connecting-ip": "198.51.100.200",
        "x-forwarded-for": "192.0.2.55",
      })
    );
    expect(spoofed.hashedIP).toBe(base.hashedIP);
  });

  it("different platform IP gets its own bucket; IPv6 rotation within /48 does not", async () => {
    const a = await checkAnonymousTailorAllowed(
      reqWith({ "x-vercel-forwarded-for": "203.0.113.73" })
    );
    const b = await checkAnonymousTailorAllowed(
      reqWith({ "x-vercel-forwarded-for": "203.0.113.74" })
    );
    expect(b.hashedIP).not.toBe(a.hashedIP);

    const v6a = await checkAnonymousTailorAllowed(
      reqWith({ "x-vercel-forwarded-for": "2607:fb90:4a12:0001::10" })
    );
    const v6b = await checkAnonymousTailorAllowed(
      reqWith({ "x-vercel-forwarded-for": "2607:fb90:4a12:9999::42" })
    );
    expect(v6b.hashedIP).toBe(v6a.hashedIP);
  });

  it("no platform IP header → fail closed (unknown bucket never allowed)", async () => {
    const res = await checkAnonymousTailorAllowed(
      reqWith({ "x-forwarded-for": "192.0.2.1", "cf-connecting-ip": "198.51.100.1" })
    );
    expect(res.allowed).toBe(false);
    expect(res.hashedIP).toBe("unknown");
  });

  it("storage error (non-PGRST116) fails closed", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockSingle.mockResolvedValue({
      data: null,
      error: { code: "PGRST205", message: "table missing" },
    });
    const res = await checkAnonymousTailorAllowed(
      reqWith({ "x-vercel-forwarded-for": "203.0.113.75" })
    );
    expect(res.allowed).toBe(false);
    errSpy.mockRestore();
  });
});
